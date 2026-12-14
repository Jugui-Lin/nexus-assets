[CmdletBinding()]
param(
    [Parameter(Mandatory)] [string] $OutputDirectory,
    [string] $CacheDirectory = (Join-Path $env:LOCALAPPDATA 'NexusBuild/ffmpeg'),
    [string] $GitHubCli = 'gh',
    [string] $SourceUrl
)

$ErrorActionPreference = 'Stop'
$version = '8.1.4'
$msysTag = '2026-11-20'
$llvmTag = '20261202'
$sourceName = "ffmpeg-$version.tar.xz"
$sourceHash = '8155bdaf6640bfcec206d543a152832d1737a225eb64edf7d9e4f912f0f04bac'
$keyFingerprint = 'FCF986EA15E6E293A5644F10B4322F04D67658D8'
$libraryFiles = @('avcodec-62.dll', 'avfilter-11.dll', 'avformat-62.dll', 'avutil-60.dll', 'swresample-6.dll', 'swscale-9.dll')
$assetName = "nexus-ffmpeg-$version-windows-x64-source.zip"
$windowsTar = Join-Path $env:SystemRoot 'System32/tar.exe'

$cache = [IO.Path]::GetFullPath($CacheDirectory)
$output = [IO.Path]::GetFullPath($OutputDirectory)
[void][IO.Directory]::CreateDirectory($cache)
[void][IO.Directory]::CreateDirectory($output)

function Assert-Checksum([string] $Path, [string] $Sha256) {
    if (!(Test-Path -LiteralPath $Path -PathType Leaf) -or
        ((Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -ine $Sha256)) {
        throw "SHA-256 did not match for $(Split-Path -Leaf $Path)."
    }
}

function Get-PinnedFile([string] $Name, [string] $Url, [string] $Sha256, [string] $Project, [string] $Tag) {
    $file = Join-Path $cache $Name
    if (!(Test-Path -LiteralPath $file -PathType Leaf)) {
        Write-Host "Downloading $Name"
        $gh = if ($Project) { Get-Command $GitHubCli -ErrorAction SilentlyContinue } else { $null }
        if ($gh) {
            & $gh.Source release download $Tag --repo $Project --pattern $Name --dir $cache | Out-Host
            if ($LASTEXITCODE -ne 0) { throw "Could not download $Name." }
        } else {
            $partial = "$file.download"
            & curl.exe --fail --location --silent --show-error --retry 3 --max-time 180 --output $partial $Url
            if ($LASTEXITCODE -ne 0) { throw "Could not download $Name." }
            Assert-Checksum $partial $Sha256
            Move-Item -LiteralPath $partial -Destination $file
        }
    }
    Assert-Checksum $file $Sha256
    $file
}

function Expand-PinnedArchive([string] $Archive, [string] $Destination, [string[]] $Members = @()) {
    & $windowsTar -xf $Archive -C $Destination @Members | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Could not extract $(Split-Path -Leaf $Archive)." }
}

$lock = [IO.File]::Open((Join-Path $cache 'build.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
$previousPath = $env:PATH
$previousBuildSource = $env:NEXUS_FFMPEG_SOURCE
$previousBuildLog = $env:NEXUS_FFMPEG_BUILD_LOG
try {
    $sourceArchive = Get-PinnedFile $sourceName "https://ffmpeg.org/releases/$sourceName" $sourceHash
    $signature = Get-PinnedFile "$sourceName.asc" "https://ffmpeg.org/releases/$sourceName.asc" 'd794de75a9c52410b1c4bcebcD71ce1605e1745abcd210c3ffeb346f4ddce819'
    $publicKey = Get-PinnedFile 'ffmpeg-devel.asc' 'https://ffmpeg.org/ffmpeg-devel.asc' '397b3becedcd5a98769967ff1ff8501ddc89f8368b8f766e4701377d7dbaabe5'
    $msysName = 'msys2-base-x86_64-20261120.tar.xz'
    $msysArchive = Get-PinnedFile $msysName "https://github.com/msys2/msys2-installer/releases/download/$msysTag/$msysName" 'bd267f65e3656706d5e3b27d4f7d6c498e8ee3a54fcc3be200b7079bfc01f74a' 'msys2/msys2-installer' $msysTag
    $llvmName = "llvm-mingw-$llvmTag-ucrt-x86_64.zip"
    $llvmArchive = Get-PinnedFile $llvmName "https://github.com/mstorsjo/llvm-mingw/releases/download/$llvmTag/$llvmName" '89853ceeae5863c9e69b13576d0da910b586aff5b250a3a4c2951cd71b497158' 'mstorsjo/llvm-mingw' $llvmTag
    $makeName = 'make-4.4.1-3-x86_64.pkg.tar.zst'
    $makeArchive = Get-PinnedFile $makeName "https://repo.msys2.org/msys/x86_64/$makeName" 'af0bdba17f06fe037f0194069adaa31a8fe45f1a11381501896aea1fae37bd5d'
    $diffName = 'diffutils-3.12-1-x86_64.pkg.tar.zst'
    $diffArchive = Get-PinnedFile $diffName "https://repo.msys2.org/msys/x86_64/$diffName" '7902c8ce3d4dd69a0f5e98dc9d5c83c17b23314ba486169db57ef6e2835ce3b6'

    $msys = Join-Path $cache 'msys64'
    $llvm = Join-Path $cache "llvm-mingw-$llvmTag-ucrt-x86_64"
    $bash = Join-Path $msys 'usr/bin/bash.exe'
    $make = Join-Path $msys 'usr/bin/make.exe'
    $clang = Join-Path $llvm 'bin/clang.exe'
    if (!(Test-Path -LiteralPath $bash -PathType Leaf)) { Expand-PinnedArchive $msysArchive $cache }
    if (!(Test-Path -LiteralPath $clang -PathType Leaf)) { Expand-PinnedArchive $llvmArchive $cache }
    if (!(Test-Path -LiteralPath $make -PathType Leaf)) { Expand-PinnedArchive $makeArchive $msys @('usr/bin/make.exe') }
    if (!(Test-Path -LiteralPath (Join-Path $msys 'usr/bin/cmp.exe') -PathType Leaf)) {
        Expand-PinnedArchive $diffArchive $msys @('usr/bin/cmp.exe')
    }
    $davName = 'mingw-w64-ucrt-x86_64-dav1d-1.5.5-1-any.pkg.tar.zst'
    $pkgName = 'mingw-w64-ucrt-x86_64-pkgconf-1~3.0.11-2-any.pkg.tar.zst'
    $packages = 'https://repo.msys2.org/mingw/ucrt64'
    $davArchive = Get-PinnedFile $davName "$packages/$davName" '9c52b6d0beb6f1b82107be11d7f98be5b8132b00c787949eba59d5cddc415b84'
    $pkgArchive = Get-PinnedFile $pkgName "$packages/$pkgName" '68c157c7c19f9015b6b0b65cfef16046da6dd628aea816e2cdfe385b710263ad'
    $deps = Join-Path $cache 'dav1d-1.5.5'
    [void][IO.Directory]::CreateDirectory($deps)
    Expand-PinnedArchive $davArchive $deps @('ucrt64/include/dav1d', 'ucrt64/lib/libdav1d.dll.a', 'ucrt64/lib/pkgconfig/dav1d.pc', 'ucrt64/bin/libdav1d-7.dll', 'ucrt64/share/licenses/dav1d')
    Expand-PinnedArchive $pkgArchive $deps @('ucrt64/bin/pkg-config.exe', 'ucrt64/bin/libpkgconf-8.dll')
    $decoderRoot = Join-Path $deps 'ucrt64'
    $env:PATH = "$(Join-Path $llvm 'bin');$(Join-Path $msys 'usr/bin');$(Join-Path $decoderRoot 'bin');$previousPath"

    $keyHome = Join-Path $cache 'ffmpeg-pgp'
    [void][IO.Directory]::CreateDirectory($keyHome)
    $gpg = Join-Path $msys 'usr/bin/gpgv.exe'
    $cygpath = Join-Path $msys 'usr/bin/cygpath.exe'
    $keyring = Join-Path $keyHome 'ffmpeg-release-keys.gpg'
    $armoredKey = [IO.File]::ReadAllText($publicKey)
    $keyBlock = [regex]::Match($armoredKey, '(?ms)BEGIN PGP PUBLIC KEY BLOCK-----\r?\n(?:[^\r\n]+\r?\n)*\r?\n([\w+/=\r\n]+?)^=[\w+/]+\r?$')
    if (!$keyBlock.Success) { throw 'The pinned FFmpeg public key is not valid OpenPGP armor.' }
    [IO.File]::WriteAllBytes($keyring, [Convert]::FromBase64String($keyBlock.Groups[1].Value))
    $pgpHome = & $cygpath -u $keyHome
    $pgpKeyring = & $cygpath -u $keyring
    $pgpSignature = & $cygpath -u $signature
    $pgpSource = & $cygpath -u $sourceArchive
    $signatureStatus = & $gpg --homedir $pgpHome --keyring $pgpKeyring --status-fd 1 $pgpSignature $pgpSource
    if ($LASTEXITCODE -ne 0 -or !($signatureStatus -match "^\[GNUPG:\] VALIDSIG .*$( [regex]::Escape($keyFingerprint) )$")) {
        throw 'FFmpeg source did not verify with the upstream release signing key.'
    }

    $recipeHash = (Get-FileHash -LiteralPath $PSCommandPath -Algorithm SHA256).Hash.ToLowerInvariant()
    $build = Join-Path $cache "build-ffmpeg-$version-llvm-$llvmTag"
    [void][IO.Directory]::CreateDirectory($build)
    $source = Join-Path $build "ffmpeg-$version"
    if (!(Test-Path -LiteralPath (Join-Path $source 'configure') -PathType Leaf)) {
        Expand-PinnedArchive $sourceArchive $build
    }
    $env:NEXUS_FFMPEG_SOURCE = $source
    $env:NEXUS_FFMPEG_BUILD_LOG = Join-Path $build 'build.log'
    $buildCommand = @'
set -eu
cd "$(cygpath -u "$NEXUS_FFMPEG_SOURCE")"
mkdir -p .nexus-tmp
export TMPDIR="$PWD/.nexus-tmp"
export PKG_CONFIG_LIBDIR="$(cygpath -m "$(dirname "$(command -v pkg-config.exe)")/../lib/pkgconfig")"
./configure \
  --pkg-config=pkg-config.exe --enable-libdav1d \
  --arch=x86_64 --target-os=mingw32 --enable-cross-compile \
  --cross-prefix=x86_64-w64-mingw32- \
  --cc=x86_64-w64-mingw32-clang --cxx=x86_64-w64-mingw32-clang++ \
  --ar=llvm-ar --nm=llvm-nm --ranlib=llvm-ranlib --strip=llvm-strip \
  --disable-autodetect --disable-doc --disable-debug --disable-x86asm \
  --disable-static --enable-shared --disable-avdevice --disable-network \
  --disable-ffplay --disable-ffprobe --enable-mediafoundation --enable-d3d11va \
  --disable-filter=gfxcapture \
  --disable-encoders --enable-encoder=h264_mf,aac,gif,rawvideo \
  --disable-demuxers --enable-demuxer=mov,matroska,avi,asf,flv,mpegps,mpegts,mpegvideo,rawvideo \
  --disable-muxers --enable-muxer=mp4,gif,rawvideo
make -j8
'@
    $built = Join-Path $source 'ffmpeg.exe'
    $completed = Join-Path $build 'completed'
    if (!(Test-Path -LiteralPath $completed -PathType Leaf) -or [IO.File]::ReadAllText($completed) -cne $recipeHash) {
        Write-Host "Building FFmpeg $version from verified upstream source"
        & $bash --noprofile --norc -c $buildCommand 2>&1 | Out-File -LiteralPath $env:NEXUS_FFMPEG_BUILD_LOG
        if ($LASTEXITCODE -ne 0) {
            Get-Content -LiteralPath $env:NEXUS_FFMPEG_BUILD_LOG -Tail 35 | Out-Host
            throw 'The pinned FFmpeg build failed.'
        }
        if (!(Test-Path -LiteralPath $built -PathType Leaf)) { throw 'The FFmpeg build did not produce an executable.' }
        [IO.File]::WriteAllText($completed, $recipeHash)
    }

    $component = Join-Path $output 'ffmpeg'
    [void][IO.Directory]::CreateDirectory($component)
    $componentFiles = @('ffmpeg.exe', 'COPYING.LGPLv2.1', 'NOTICE.txt', 'libdav1d-7.dll') + $libraryFiles
    foreach ($entry in (Get-ChildItem -LiteralPath $component -Force)) {
        if ($entry.PSIsContainer -or $entry.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint) -or
            $entry.Name -notin $componentFiles) {
            throw "The FFmpeg component output contains an unexpected item: $($entry.Name). Use an empty output directory."
        }
    }
    foreach ($file in $libraryFiles) {
        $libraryMatches = @(Get-ChildItem -LiteralPath $source -Filter $file -File -Recurse)
        if ($libraryMatches.Count -ne 1) { throw "Could not uniquely identify the built $file." }
        Copy-Item -LiteralPath $libraryMatches[0].FullName -Destination $component -Force
    }
    Copy-Item -LiteralPath $built -Destination $component -Force
    Copy-Item -LiteralPath (Join-Path $decoderRoot 'bin/libdav1d-7.dll') -Destination $component -Force
    Copy-Item -LiteralPath (Join-Path $source 'COPYING.LGPLv2.1') -Destination (Join-Path $component 'COPYING.LGPLv2.1') -Force

    $executable = Join-Path $component 'ffmpeg.exe'
    $buildPath = $env:PATH
    Push-Location -LiteralPath $component
    try {
        $env:PATH = "$($env:SystemRoot)\System32;$($env:SystemRoot)"
        $encoders = & $executable -hide_banner -encoders
        if ($LASTEXITCODE -ne 0) { throw 'The bundled FFmpeg executable or one of its DLLs cannot start.' }
        $decoders = & $executable -hide_banner -decoders
        if ($LASTEXITCODE -ne 0 -or !($decoders -match '^\s*V\S*\s+libdav1d\s')) {
            throw 'Bundled FFmpeg is missing the AV1 software decoder.'
        }
        $buildInfo = & $executable -hide_banner -buildconf 2>&1
        if ($LASTEXITCODE -ne 0) { throw 'Could not read the bundled FFmpeg build configuration.' }
    } finally {
        Pop-Location
        $env:PATH = $buildPath
    }
    foreach ($encoder in @('h264_mf', 'aac', 'gif', 'rawvideo')) {
        if (!($encoders -match "^\s*[A-Z.]+\s+$encoder\s")) { throw "Bundled FFmpeg is missing $encoder." }
    }
    if ($buildInfo -match '--enable-(gpl|nonfree|version3|libx264)') {
        throw 'The bundled FFmpeg build configuration is not the expected LGPL build.'
    }

    $sourceBundle = Join-Path $output 'ffmpeg-source-materials'
    [void][IO.Directory]::CreateDirectory($sourceBundle)
    Copy-Item -LiteralPath $sourceArchive, $signature, $publicKey, $PSCommandPath, (Join-Path $source 'COPYING.LGPLv2.1') -Destination $sourceBundle -Force
    $compiler = & $clang --version
    $compiler + '' + $buildInfo | Set-Content -LiteralPath (Join-Path $sourceBundle 'BUILD-INFO.txt') -Encoding UTF8
    $archive = Join-Path $output $assetName
    $sourceMembers = @($sourceName, "$sourceName.asc", 'ffmpeg-devel.asc', 'prepare-ffmpeg.ps1', 'COPYING.LGPLv2.1', 'BUILD-INFO.txt')
    Copy-Item -LiteralPath $davArchive -Destination $sourceBundle -Force
    $sourceMembers += $davName
    & $windowsTar -a -cf $archive -C $sourceBundle @sourceMembers
    if ($LASTEXITCODE -ne 0) { throw 'Could not package the FFmpeg corresponding source.' }

    $sourceLocation = if ($SourceUrl) { $SourceUrl } else { $assetName }
    $notice = @(
        "Nexus Assets uses FFmpeg $version as a separate executable with shared libraries.",
        'FFmpeg is licensed under the GNU Lesser General Public License v2.1 or later.',
        'A copy of the license is included in COPYING.LGPLv2.1.',
        'This package uses Windows Media Foundation for H.264 encoding.',
        'https://ffmpeg.org/',
        "Corresponding source and build instructions: $sourceLocation",
        "Upstream source SHA-256: $sourceHash"
        'AV1 software decoding uses dav1d 1.5.5 (https://code.videolan.org/videolan/dav1d).'
        [IO.File]::ReadAllText((Join-Path $decoderRoot 'share/licenses/dav1d/COPYING'))
        [IO.File]::ReadAllText((Join-Path $decoderRoot 'share/licenses/dav1d/PATENTS'))
    )
    [IO.File]::WriteAllLines((Join-Path $component 'NOTICE.txt'), $notice)
    [pscustomobject]@{ Directory = $component; SourceArchive = $archive; SourceAssetName = $assetName }
} finally {
    [Environment]::SetEnvironmentVariable('PATH', $previousPath, 'Process')
    [Environment]::SetEnvironmentVariable('NEXUS_FFMPEG_SOURCE', $previousBuildSource, 'Process')
    [Environment]::SetEnvironmentVariable('NEXUS_FFMPEG_BUILD_LOG', $previousBuildLog, 'Process')
    $lock.Dispose()
}
