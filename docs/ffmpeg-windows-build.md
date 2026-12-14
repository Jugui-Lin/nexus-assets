# Windows 视频片段导出组件

Windows 发布脚本从固定版本的 FFmpeg 源码构建 Windows x64 组件。脚本校验源码签名、源码与工具链的 SHA-256，并在安装包中放入独立的 FFmpeg 程序、共享 DLL、许可证和来源说明。

AV1 视频使用 dav1d 1.5.5 软件解码。构建脚本校验 MSYS2 UCRT64 的 dav1d 和 pkgconf 包，将 `libdav1d-7.dll` 与 FFmpeg 一同分发，并把 dav1d 许可和专利声明写入 `NOTICE.txt`。验收时用 AV1 原片分别导出 H.264 MP4 和 GIF，确认两种格式都能从非零入点开始解码。

Nexus 通过子进程调用 FFmpeg。组件使用 Windows Media Foundation 编码 H.264，使用 FFmpeg 的 AAC 和 GIF 编码器。FFmpeg 源码按 LGPL 2.1 或后续版本提供。普通调试构建仍可使用 `NEXUS_FFMPEG_PATH` 或本机的兼容 FFmpeg。 [FFmpeg 许可](https://www.ffmpeg.org/legal.html) · [Media Foundation 编码器](https://www.ffmpeg.org/ffmpeg-codecs.html#MediaFoundation)

`scripts/publish-windows-release.ps1` 在生成 Windows 安装包前调用 `scripts/prepare-ffmpeg.ps1`。第一次需要下载并编译组件，后续构建可复用同一个 `-FfmpegCacheDirectory`。`-PrepareOnly` 仅生成更新配置。正式发布同时上传 `nexus-ffmpeg-8.1.4-windows-x64-source.zip`，其中包括与安装包对应的上游源码、签名、许可证和构建说明。 [FFmpeg 官方源码](https://www.ffmpeg.org/download.html)
