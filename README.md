# Surco

Reproductor y organizador de música local para Windows, hecho con Electron + React.
Lee tus carpetas de música, te deja editar metadatos de muchas pistas a la vez y
reorganiza los archivos según un patrón, con vista previa y deshacer.

## Qué hace

- **Biblioteca**: vigila una o varias carpetas y detecta en vivo archivos nuevos, movidos o borrados. La primera lectura procesa todo; las siguientes solo lo que cambió.
- **Álbumes y artistas**: cuadrícula con carátulas (incrustadas o `cover.jpg` / `folder.jpg`), orden por recientes, A–Z, artista o año, y filtro Hi-Res.
- **Reproducción**: cola, aleatorio, repetir, búsqueda en la pista, volumen, ReplayGain (por pista o álbum) y teclas multimedia de Windows.
  FLAC, MP3, AAC, OGG/Opus y WAV se reproducen directo. ALAC, WMA, APE y WavPack se convierten a FLAC al vuelo con ffmpeg (se instala solo con `npm install`; si falla, se usa el ffmpeg del sistema).
- **Edición masiva**: selecciona con clic, Ctrl+clic o Mayús+clic. Los campos con valores distintos muestran “(varios valores)” y solo se escribe lo que cambias. Incluye numerar pistas, título desde el nombre de archivo, capitalizar y poner o quitar carátula.
- **Organizar archivos**: patrón como `{artista_album}/{año} - {album}/{n} {titulo}`, vista previa de cada ruta, nombres válidos en Windows, traslado de carátulas/.cue/.log junto al álbum, limpieza de carpetas vacías y **deshacer** desde el historial.
- **Temas**: Oscuro, Marino, Claro y **Color de Windows**, que sigue el color de énfasis del sistema y cambia en vivo.

## Requisitos

- Windows 10 u 11
- [Node.js 22 LTS](https://nodejs.org) o superior

## Usar

```bash
npm install
npm start          # compila la interfaz y abre la app
```

Para desarrollar con recarga en caliente: `npm run dev`.

## Acceso directo en el escritorio

Para abrir Surco con doble clic, sin ventana de consola:

```bash
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\crear-acceso-directo.ps1
```

## Crear el instalador

```bash
npm run dist
```

Deja `Surco Setup x.y.z.exe` en la carpeta `release/`. Ejecútalo en Windows.

## Pruebas

```bash
npm test
```

Genera audios de prueba con ffmpeg (debe estar en el PATH) y comprueba lectura, escritura de etiquetas, organización y deshacer.

## Dónde guarda sus datos

En `%APPDATA%\Surco`: `settings.json`, `library.json` (caché de la biblioteca), `covers/` (carátulas extraídas) y `undo/` (registro de cada organización, para deshacer).
Surco nunca modifica el audio: solo las etiquetas cuando editas, y la ubicación de los archivos cuando organizas.

## Estructura

```
electron/   proceso principal: biblioteca, etiquetas, organización, conversión, IPC
src/        interfaz React (vistas, reproductor, temas)
tests/      pruebas del motor con audios generados
```
