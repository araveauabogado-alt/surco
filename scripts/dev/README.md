# Herramientas de desarrollo (Linux, sin pantalla)

- `demo_music.py`: crea una biblioteca de prueba en `/tmp/demo/Musica` (FLAC 24/96, FLAC, MP3, M4A) y `/tmp/demo/data/settings.json`. Requiere ffmpeg.
- `biglib.mjs`: genera una biblioteca grande sintética para medir rapidez.
- `shot.sh salida.png "js1|||js2" [main|mini|tray]`: abre Surco en xvfb con `SURCO_DATA_DIR=/tmp/demo/data`, ejecuta los pasos JS en la ventana principal (1,2 s entre pasos; `@@` inserta el ayudante `clk('Texto del botón')`) y guarda una captura de la ventana indicada. Ej.: `./shot.sh /tmp/a.png "surco.openMini()|||surco.miniLayout('bar')" mini`.
- Antes: `npx vite build`.
