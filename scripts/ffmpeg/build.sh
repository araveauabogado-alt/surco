#!/usr/bin/env bash
# Compila un ffmpeg mínimo, solo de audio (LGPL), para Surco.
# Uso: build.sh <carpeta-fuente-ffmpeg-n7.1> <salida> [win64|linux]
# Windows: requiere gcc-mingw-w64-x86-64-win32 y nasm.
set -euo pipefail
SRC=$(realpath "$1"); OUT=$(realpath -m "$2"); TARGET=${3:-win64}
BUILD=$(mktemp -d)
cd "$BUILD"
DEC="mp3,mp3float,mp2,mp2float,mp1,flac,alac,aac,aac_fixed,aac_latm,vorbis,opus,wavpack,ape,tta,wmav1,wmav2,wmapro,wmalossless,dsd_lsbf,dsd_msbf,dsd_lsbf_planar,dsd_msbf_planar,pcm_s8,pcm_u8,pcm_s16le,pcm_s16be,pcm_s24le,pcm_s24be,pcm_s32le,pcm_s32be,pcm_f32le,pcm_f32be,pcm_f64le,pcm_f64be,pcm_alaw,pcm_mulaw,pcm_s16le_planar,pcm_s24daud,adpcm_ms,adpcm_ima_wav,ac3,eac3,truehd,mlp,dca"
DEMUX="mp3,flac,ogg,mov,wav,w64,aiff,ape,wv,tta,asf,dsf,iff,aac,ac3,eac3,truehd,mlp,dts,caf,matroska,mpc,mpc8"
EXTRA=()
if [ "$TARGET" = win64 ]; then
  EXTRA=(--arch=x86_64 --target-os=mingw32 --cross-prefix=x86_64-w64-mingw32- --extra-ldflags=-static)
fi
"$SRC/configure" --prefix="$BUILD/inst" "${EXTRA[@]}" \
  --disable-everything --disable-autodetect --disable-network --disable-doc --disable-debug \
  --disable-ffplay --disable-ffprobe --disable-avdevice --disable-swscale --disable-postproc \
  --enable-static --disable-shared --enable-small \
  --enable-decoder="$DEC,mpc7,mpc8" \
  --enable-demuxer="$DEMUX" \
  --enable-parser=mpegaudio,flac,aac,aac_latm,vorbis,opus,ac3,dca,mlp \
  --enable-encoder=flac,pcm_f32le --enable-muxer=flac,pcm_f32le \
  --enable-protocol=file,pipe \
  --enable-filter=aresample,aformat,anull,atrim,format,null \
  --enable-swresample >/dev/null
BIN=ffmpeg; [ "$TARGET" = win64 ] && BIN=ffmpeg.exe
make -j"$(nproc)" "$BIN" >/dev/null
mkdir -p "$(dirname "$OUT")"
if [ "$TARGET" = win64 ]; then cp ffmpeg.exe "$OUT"; x86_64-w64-mingw32-strip "$OUT"; else cp ffmpeg "$OUT"; strip "$OUT"; fi
rm -rf "$BUILD"
ls -l "$OUT"
