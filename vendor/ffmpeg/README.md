# ffmpeg de Surco (solo audio)

`win32-x64/ffmpeg.exe`: FFmpeg **n7.1** compilado con `scripts/ffmpeg/build.sh` (mingw-w64, estático, ~2,5 MB).
Solo incluye lo que Surco usa: decodificadores y demuxers de audio, el codificador FLAC (para convertir ALAC, WMA, APE, WavPack y TTA), salida PCM f32le, swresample y los protocolos `file` y `pipe`. Sin video, red ni dispositivos.

Licencia: LGPL v2.1 o posterior (sin componentes GPL ni non-free). Fuente: https://github.com/FFmpeg/FFmpeg/tree/n7.1 — se reconstruye con:

    git clone --depth 1 --branch n7.1 https://github.com/FFmpeg/FFmpeg.git ffmpeg-src
    scripts/ffmpeg/build.sh ffmpeg-src vendor/ffmpeg/win32-x64/ffmpeg.exe win64
