use image::RgbaImage;
use std::{ffi::c_void, os::windows::ffi::OsStrExt, path::Path, ptr::null_mut};
use windows::{
    core::{s, w, Interface, GUID, HRESULT, PCSTR, PCWSTR},
    Win32::{
        Foundation::{FreeLibrary, HMODULE},
        Media::MediaFoundation::{
            IMFMediaBuffer, IMFMediaType, IMFSample, IMFSinkWriter, MFMediaType_Video,
            MFNominalRange_16_235, MFVideoFormat_H264, MFVideoFormat_NV12,
            MFVideoInterlace_Progressive, MFVideoPrimaries_BT709, MFVideoTransFunc_709,
            MFVideoTransferMatrix_BT709, MFSTARTUP_FULL, MF_MT_AVG_BITRATE, MF_MT_DEFAULT_STRIDE,
            MF_MT_FRAME_RATE, MF_MT_FRAME_SIZE, MF_MT_INTERLACE_MODE, MF_MT_MAJOR_TYPE,
            MF_MT_PIXEL_ASPECT_RATIO, MF_MT_SUBTYPE, MF_MT_TRANSFER_FUNCTION,
            MF_MT_VIDEO_NOMINAL_RANGE, MF_MT_VIDEO_PRIMARIES, MF_MT_YUV_MATRIX, MF_VERSION,
        },
        System::{
            Com::{CoInitializeEx, CoUninitialize, COINIT_MULTITHREADED},
            LibraryLoader::{GetProcAddress, LoadLibraryExW, LOAD_LIBRARY_SEARCH_SYSTEM32},
        },
    },
};

type CreateMediaType = unsafe extern "system" fn(*mut *mut c_void) -> HRESULT;
type CreateSample = unsafe extern "system" fn(*mut *mut c_void) -> HRESULT;
type CreateBuffer = unsafe extern "system" fn(u32, *mut *mut c_void) -> HRESULT;
type CreateSinkWriter =
    unsafe extern "system" fn(PCWSTR, *mut c_void, *mut c_void, *mut *mut c_void) -> HRESULT;
type Startup = unsafe extern "system" fn(u32, u32) -> HRESULT;
type Shutdown = unsafe extern "system" fn() -> HRESULT;

struct Library(HMODULE);

impl Library {
    fn load(name: PCWSTR) -> Result<Self, String> {
        // Resolve only the system copy. Windows N can run Nexus without the
        // optional Media Feature Pack until a user requests this export.
        unsafe { LoadLibraryExW(name, None, LOAD_LIBRARY_SEARCH_SYSTEM32) }
            .map(Self)
            .map_err(|error| format!("Windows 媒体功能不可用，请检查媒体功能包：{error}"))
    }

    unsafe fn symbol<T: Copy>(&self, name: PCSTR) -> Result<T, String> {
        let address = unsafe { GetProcAddress(self.0, name) }.ok_or("Windows 媒体功能不完整")?;
        // Each caller specifies the exact ABI of the named Windows function.
        Ok(unsafe { std::mem::transmute_copy(&address) })
    }
}

impl Drop for Library {
    fn drop(&mut self) {
        let _ = unsafe { FreeLibrary(self.0) };
    }
}

struct Com;

impl Com {
    fn initialize() -> Result<Self, String> {
        unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }
            .ok()
            .map(|()| Self)
            .map_err(media_error)
    }
}

impl Drop for Com {
    fn drop(&mut self) {
        unsafe { CoUninitialize() };
    }
}

struct MediaFoundation {
    create_media_type: CreateMediaType,
    create_buffer: CreateBuffer,
    create_sample: CreateSample,
    create_writer: CreateSinkWriter,
    shutdown: Shutdown,
    _reader_writer: Library,
    _platform: Library,
    _com: Com,
}

impl MediaFoundation {
    fn start() -> Result<Self, String> {
        let com = Com::initialize()?;
        let platform = Library::load(w!("mfplat.dll"))?;
        let reader_writer = Library::load(w!("mfreadwrite.dll"))?;
        unsafe {
            let create_media_type = platform.symbol(s!("MFCreateMediaType"))?;
            let create_buffer = platform.symbol(s!("MFCreateMemoryBuffer"))?;
            let create_sample = platform.symbol(s!("MFCreateSample"))?;
            let create_writer = reader_writer.symbol(s!("MFCreateSinkWriterFromURL"))?;
            let shutdown = platform.symbol(s!("MFShutdown"))?;
            let startup: Startup = platform.symbol(s!("MFStartup"))?;
            startup(MF_VERSION, MFSTARTUP_FULL)
                .ok()
                .map_err(media_error)?;
            Ok(Self {
                create_media_type,
                create_buffer,
                create_sample,
                create_writer,
                shutdown,
                _reader_writer: reader_writer,
                _platform: platform,
                _com: com,
            })
        }
    }
}

impl Drop for MediaFoundation {
    fn drop(&mut self) {
        let _ = unsafe { (self.shutdown)() };
    }
}

pub(super) struct Encoder {
    writer: IMFSinkWriter,
    foundation: MediaFoundation,
    stream: u32,
    fps: u32,
}

fn media_error(error: windows::core::Error) -> String {
    format!("Windows H.264 编码失败：{error}")
}

fn create_interface<T: Interface>(
    create: impl FnOnce(*mut *mut c_void) -> HRESULT,
) -> windows::core::Result<T> {
    let mut pointer = null_mut();
    create(&mut pointer).ok()?;
    // A successful creation function transfers one COM reference.
    if pointer.is_null() {
        return Err(windows::core::Error::from_hresult(
            windows::Win32::Foundation::E_POINTER,
        ));
    }
    Ok(unsafe { T::from_raw(pointer) })
}

impl Encoder {
    pub(super) fn new(path: &Path, width: u32, height: u32, fps: u32) -> Result<Self, String> {
        let foundation = MediaFoundation::start()?;
        let wide_path: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
        let (writer, stream) = (|| unsafe {
            let writer: IMFSinkWriter = create_interface(|result| {
                (foundation.create_writer)(
                    PCWSTR(wide_path.as_ptr()),
                    null_mut(),
                    null_mut(),
                    result,
                )
            })?;
            let create_type = |format: &GUID| -> windows::core::Result<IMFMediaType> {
                let media_type: IMFMediaType =
                    create_interface(|result| (foundation.create_media_type)(result))?;
                media_type.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?;
                media_type.SetGUID(&MF_MT_SUBTYPE, format)?;
                media_type
                    .SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32)?;
                media_type.SetUINT64(&MF_MT_FRAME_SIZE, packed(width, height))?;
                media_type.SetUINT64(&MF_MT_FRAME_RATE, packed(fps, 1))?;
                media_type.SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, packed(1, 1))?;
                media_type.SetUINT32(&MF_MT_VIDEO_NOMINAL_RANGE, MFNominalRange_16_235.0 as u32)?;
                media_type.SetUINT32(&MF_MT_VIDEO_PRIMARIES, MFVideoPrimaries_BT709.0 as u32)?;
                media_type.SetUINT32(&MF_MT_TRANSFER_FUNCTION, MFVideoTransFunc_709.0 as u32)?;
                media_type.SetUINT32(&MF_MT_YUV_MATRIX, MFVideoTransferMatrix_BT709.0 as u32)?;
                Ok(media_type)
            };
            let output = create_type(&MFVideoFormat_H264)?;
            let bitrate = (width * height * 6).clamp(500_000, 45_000_000);
            output.SetUINT32(&MF_MT_AVG_BITRATE, bitrate)?;
            let stream = writer.AddStream(&output)?;
            let input = create_type(&MFVideoFormat_NV12)?;
            input.SetUINT32(&MF_MT_DEFAULT_STRIDE, width)?;
            writer.SetInputMediaType(stream, &input, None)?;
            writer.BeginWriting()?;
            Ok::<_, windows::core::Error>((writer, stream))
        })()
        .map_err(media_error)?;
        Ok(Self {
            writer,
            foundation,
            stream,
            fps,
        })
    }

    pub(super) fn write(&mut self, image: &RgbaImage, index: usize) -> Result<(), String> {
        let buffer_size = image.width() * image.height() * 3 / 2;
        (|| unsafe {
            let buffer: IMFMediaBuffer =
                create_interface(|result| (self.foundation.create_buffer)(buffer_size, result))?;
            let mut pixels = null_mut();
            buffer.Lock(&mut pixels, None, None)?;
            if pixels.is_null() {
                let _ = buffer.Unlock();
                return Err(windows::core::Error::from_hresult(
                    windows::Win32::Foundation::E_POINTER,
                ));
            }
            to_nv12(
                image,
                std::slice::from_raw_parts_mut(pixels, buffer_size as usize),
            );
            buffer.Unlock()?;
            buffer.SetCurrentLength(buffer_size)?;

            let sample: IMFSample =
                create_interface(|result| (self.foundation.create_sample)(result))?;
            sample.AddBuffer(&buffer)?;
            let start = timestamp(index, self.fps);
            sample.SetSampleTime(start)?;
            sample.SetSampleDuration(timestamp(index + 1, self.fps) - start)?;
            self.writer.WriteSample(self.stream, &sample)
        })()
        .map_err(media_error)
    }

    pub(super) fn finish(self) -> Result<(), String> {
        unsafe { self.writer.Finalize() }.map_err(media_error)
    }
}

fn packed(first: u32, second: u32) -> u64 {
    u64::from(first) << 32 | u64::from(second)
}

fn timestamp(index: usize, fps: u32) -> i64 {
    index as i64 * 10_000_000 / i64::from(fps)
}

fn to_nv12(image: &RgbaImage, output: &mut [u8]) {
    let width = image.width() as usize;
    let (luminance, chroma) = output.split_at_mut(width * image.height() as usize);
    for (rows, (y_rows, uv_row)) in image.as_raw().chunks_exact(width * 8).zip(
        luminance
            .chunks_exact_mut(width * 2)
            .zip(chroma.chunks_exact_mut(width)),
    ) {
        let (top, bottom) = rows.split_at(width * 4);
        let (y_top, y_bottom) = y_rows.split_at_mut(width);
        for column in (0..width).step_by(2) {
            let offset = column * 4;
            let [a, b, c, d] = [
                rgb(&top[offset..]),
                rgb(&top[offset + 4..]),
                rgb(&bottom[offset..]),
                rgb(&bottom[offset + 4..]),
            ];
            y_top[column] = luma(a);
            y_top[column + 1] = luma(b);
            y_bottom[column] = luma(c);
            y_bottom[column + 1] = luma(d);
            let [r, g, b] = std::array::from_fn(|i| (a[i] + b[i] + c[i] + d[i] + 2) / 4);
            uv_row[column] = (((-26 * r - 87 * g + 112 * b + 128) >> 8) + 128) as u8;
            uv_row[column + 1] = (((112 * r - 102 * g - 10 * b + 128) >> 8) + 128) as u8;
        }
    }
}

fn rgb(pixel: &[u8]) -> [i32; 3] {
    [
        i32::from(pixel[0]),
        i32::from(pixel[1]),
        i32::from(pixel[2]),
    ]
}

fn luma([r, g, b]: [i32; 3]) -> u8 {
    (((47 * r + 157 * g + 16 * b + 128) >> 8) + 16) as u8
}
