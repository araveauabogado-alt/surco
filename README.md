# Surco

Reproductor y organizador de música local para Windows, hecho con Electron + React.
Lee tus carpetas de música, te deja editar metadatos de muchas pistas a la vez y
reorganiza los archivos según un patrón, con vista previa y deshacer.

## Qué hace

- **Biblioteca**: vigila una o varias carpetas y detecta en vivo archivos nuevos, movidos o borrados. La primera lectura procesa todo; las siguientes solo lo que cambió.
- **Álbumes y artistas**: cuadrícula con carátulas (incrustadas o `cover.jpg` / `folder.jpg`), orden por recientes, A–Z, artista o año, y filtro Hi-Res.
- **Reproducción sin silencios (gapless)**: ffmpeg decodifica en el proceso principal y un AudioWorklet reproduce desde una cola continua; la pista siguiente se prepara antes de que termine la actual y se descarta el relleno de los codificadores MP3/AAC. Cola, aleatorio, repetir, búsqueda en la pista, volumen, ReplayGain (por pista o álbum) y teclas multimedia de Windows.
  FLAC, MP3, AAC, OGG/Opus y WAV se reproducen directo. ALAC, WMA, APE y WavPack se convierten a FLAC al vuelo con ffmpeg (se instala solo con `npm install`; si falla, se usa el ffmpeg del sistema).
- **Edición masiva**: selecciona con clic, Ctrl+clic o Mayús+clic. Los campos con valores distintos muestran “(varios valores)” y solo se escribe lo que cambias. Incluye numerar pistas, título desde el nombre de archivo, capitalizar y poner o quitar carátula.
- **Organizar archivos**: dos modos.
  - *Carpetas «Artista del álbum - Álbum»* (predeterminado): las carpetas que ya cumplen ese formato no se tocan (se ignoran mayúsculas, tildes y agregados como «(2019)» o «[FLAC]»); las que no, se renombran en su mismo lugar con todo su contenido (escaneos, carátulas, CD1/CD2). Los archivos sueltos o mezclados se agrupan en una carpeta nueva. Opcionalmente renombra los archivos como «01 Título».
  - *Patrón personalizado*: por ejemplo `{artista_album}/{año} - {album}/{n} {titulo}`.

  En ambos hay vista previa, nombres válidos en Windows y **deshacer** desde el historial.
- **Compilaciones**: los álbumes que mezclan artistas en una misma carpeta se agrupan como «Varios artistas» aunque no tengan la etiqueta; un filtro en Edición masiva los lista y los corrige de una vez (escribe «Artista del álbum» y la marca de compilación).
- **Reproductor mini**: ventana pequeña con vista tarjeta o barra, fondo teñido con el color de la carátula y opción de fijarla encima de todo. Atajos globales: Ctrl+Alt+M alterna mini/completo, Ctrl+Alt+T fija encima.
- **Bandeja del sistema**: clic en el ícono abre un panel con play/pausa y avance; clic derecho, un menú con los controles. Opción de seguir en la bandeja al cerrar la ventana.
- **Duplicados**: por huella acústica (encuentra la misma grabación aunque cambie el formato, el nombre o las etiquetas), por etiquetas o por archivo idéntico. Propone conservar la mejor calidad y envía el resto a la papelera de Windows; las reproducciones se suman a la copia que queda.
- **Página de artista**: más escuchadas, discografía y salud de metadatos, con unificación de variantes del nombre (p. ej. «LOS FAROS DEL SUR» → «Los Faros del Sur»).
- **Ecualizador de 10 bandas** (32 Hz – 16 kHz) con preamplificador, presets y presets propios. Apagado, el audio sale sin procesar.
- **Completar datos**: busca en MusicBrainz y Cover Art Archive los datos que faltan (año, género, artista del álbum, números de pista, carátula), deduce lo posible de carpetas y nombres de archivo, y muestra cada cambio con su origen y un puntaje de coincidencia. Nada se escribe sin aprobación y todo se puede deshacer.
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

En `%APPDATA%\Surco`: `settings.json`, `library.json` (caché de la biblioteca), `plays.json` (reproducciones), `covers/` (carátulas extraídas), `fingerprints/` (huellas acústicas) y `undo/` (registro de cada organización, para deshacer).
Surco nunca modifica el audio: solo las etiquetas cuando editas, y la ubicación de los archivos cuando organizas.

## Estructura

```
electron/   proceso principal: biblioteca, etiquetas, organización, conversión, IPC
src/        interfaz React (vistas, reproductor, temas)
tests/      pruebas del motor con audios generados
```
