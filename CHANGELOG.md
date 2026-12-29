# Cambios de Surco

## 0.17.3 — 2026-12-29
- **«Can’t Hold Us» corregido:** algunos MP3 traen los textos de la etiqueta moderna (ID3v2) con un pequeño defecto; Surco los descartaba y usaba la etiqueta antigua (ID3v1), que corta los textos a 30 caracteres y no guarda bien ’ ni el japonés. Ahora se leen de la etiqueta moderna. Al abrir se vuelve a leer toda la biblioteca una vez, en segundo plano; los archivos de música no se modifican.

## 0.17.2 — 2026-12-29
- **Caracteres rotos corregidos:** el apóstrofo de «Can’t Hold Us» y otros signos (comillas “ ”, rayas – —, puntos suspensivos …) se veían como un cuadro cuando la etiqueta venía en la codificación antigua de Windows. Ahora se muestran bien en título, artista, artista del álbum, álbum y género. Los archivos de música no se modifican.

## 0.17.1 — 2026-12-06
- **«Aleatorio» de las listas corregido:** la primera vez solo empezaba en una canción al azar y seguía la lista en orden. Ahora mezcla siempre toda la lista.
- **Botón Aleatorio de la barra:** al encenderlo mezcla lo que sigue en la cola (la canción actual no se corta); al apagarlo la cola vuelve al orden original de la lista o el álbum y sigue desde la canción actual. Antes solo valía para la próxima vez que se reprodujera algo.
- **Fundido en aleatorio:** dos canciones del mismo álbum que no van seguidas en el disco ahora se funden; solo la pista siguiente del disco sigue sin corte.

## 0.17.0 — 2026-12-06
- **Botón derecho del Explorador:** «Reproducir en Surco» y «Agregar a la cola de Surco» en archivos de audio, carpetas y listas .m3u8/.m3u (también con varios elementos seleccionados). Una carpeta suena completa, con sus subcarpetas, en orden de disco y pista; una lista, en su propio orden. «Agregar a la cola» no trae la ventana al frente. En Windows 11 está en «Mostrar más opciones». Se activa con Ajustes › Programa predeterminado (si ya estaba registrado, al abrir Surco) y se quita con «Quitar registro».
- **Sin ReplayGain:** se quitó la opción de Ajustes, la lectura de esas etiquetas y su fila en Análisis › Resumen. El volumen ya no cambia según la pista.

## 0.16.0 — 2026-12-06
- **Logo nuevo** (surco-icon 03, de Antonio): en la barra lateral, Acerca de, la pantalla de inicio, el ícono del programa y del acceso directo, la bandeja y los íconos de colores de cada formato de audio.
- **Textos revisados:** «Agregar» en vez de «Añadir» en toda la interfaz; la lista vacía ya no menciona Edición masiva (se quitó en la 0.11.0); la cola vacía explica dónde está «Al final de la cola»; Ajustes explica que para salir del todo es clic derecho en el ícono de la bandeja › «Salir».

## 0.15.1 — 2026-12-06
- **Crossfade más largo:** las canciones ahora siempre se cruzan entre **3 y 8 s** (antes de 1 a 5 s). Termina de golpe → 3 s; trae su propio fade-out → lo sigue, hasta 8 s; la siguiente entra fuerte → 4 s como máximo.
- **«Fundir siempre» corregido:** ahora funde aunque el fundido general esté apagado (antes el botón quedaba desactivado), y también si la cola se retomó al abrir Surco o tiene exactamente las mismas canciones de la lista. La cola recuerda de qué lista viene.

## 0.15.0 — 2026-12-06
- **Fundido entre temas automático:** en Ajustes › Reproducción ahora solo se enciende o se apaga; la duración se decide sola en cada cambio de canción, mirando el audio:
  - se salta el silencio final de la que termina y el silencio inicial de la siguiente (hasta 4 s);
  - si la canción ya trae su propio fade-out, el fundido empieza donde empieza a bajar el volumen (hasta 5 s);
  - si termina de golpe, el fundido es corto (1 s), y si la siguiente entra fuerte, dura 2 s como máximo.
  Si tenías elegido un tiempo fijo, queda encendido.
- **«Fundir siempre» en cada lista** (Listas): funde también entre canciones seguidas del mismo álbum, solo al reproducir esa lista. Sin esa opción, las pistas seguidas de un mismo álbum siguen sonando sin corte.
- Publicación en GitHub: la versión se crea antes de subir el instalador (la 0.14.2 quedó a medias por eso).

## 0.14.2 — 2026-12-06
- **Doble clic en el ícono de la bandeja** vuelve a abrir la última ventana que mandaste a la bandeja: la principal o el mini (en su vista y lugar). Un clic ya no hace nada; el clic derecho sigue abriendo el menú.
- Se quitó el panel pequeño de la bandeja.

## 0.14.1 — 2026-12-06
Ventanas más coherentes:
- **Una sola vista a la vez:** «Abrir Surco» y «Abrir biblioteca» desde la bandeja cierran el mini antes de mostrar la ventana principal (antes quedaban las dos abiertas).
- **La «×» del mini** está también en la vista Barra y hace lo mismo que la «×» de la ventana principal, según Ajustes › Ventanas › «Al cerrar la ventana»: enviar a la bandeja, minimizar o salir.
- **El mini recuerda dónde lo dejaste**, por separado en Tarjeta y en Barra, y se abre ahí mismo (solo se acomoda si quedaría fuera de la pantalla). Ya no aparece primero en otro lugar.
- Minimizado desde la barra de tareas, el mini vuelve con su tamaño y lugar.
- Los ajustes se guardan en fila: dos cambios seguidos ya no chocan al escribir el archivo.

## 0.14.0 — 2026-12-05
- **Íconos de archivo por formato:** con Surco como programa para abrir audio, cada formato tiene su propio ícono en el Explorador, cada uno de un color: MP3 ámbar, FLAC cielo, ALAC lavanda, M4A rosa, AAC coral, OGG menta, OPUS lima, WAV turquesa, AIFF/AIF amarillo, WMA índigo, APE rojo y WV violeta. Desde 48 px llevan el nombre del formato; en la vista Detalles se distinguen por el color. La columna «Tipo» dice, por ejemplo, «Audio FLAC (Surco)».
- Cada formato se registra con su propio identificador en Windows. Los formatos que ya abrían con Surco siguen funcionando, pero para ver el ícono nuevo hay que volver a elegir Surco una vez en Configuración de Windows (Ajustes › Programa predeterminado avisa cuáles faltan).
- Los íconos se generan con `scripts/fileicons/generar.py`.
- Se quitó la ayuda de atajos (F1) y su botón en Ajustes. Los atajos de teclado siguen funcionando.

## 0.13.0 — 2026-12-04
- **Análisis** (Ctrl+4) reemplaza a «Datos faltantes» en la barra lateral: es un menú desplegable con **Resumen**, **Géneros** y **Datos faltantes**. El conteo de pistas incompletas (al lado y en el pie de la barra) solo se ve con el menú abierto.
- **Resumen:** cobertura de año, género, artista del álbum, n.º de pista, ReplayGain y carátula, y álbumes con géneros, años o artistas del álbum mezclados.
- **Géneros** (solo diagnóstico): agrupa las variantes de cada género (mayúsculas, guiones, «&», ancho completo y japonés: Hip Hop / Hip-Hop / HipHop, R&B / RnB, J-Pop / JPOP / Jポップ…), propone la forma más usada y permite elegir otra o escribir una propia, sacar valores de un grupo, unir grupos a mano, «No unir» y marcar revisado. Las decisiones se guardan en Surco, nunca en los archivos.
- **Crear acción de Mp3tag:** guarda «Surco · Homologar géneros.mta» con un reemplazo por cada cambio, que solo toca el género exacto (también dentro de campos con varios géneros). Se copia a la carpeta de acciones de Mp3tag, se reinicia Mp3tag y se ejecuta sobre las canciones. También **Exportar lista** con las rutas de cada cambio.
- Surco ahora lee **todos** los géneros de cada archivo (antes solo el primero): relectura única de la biblioteca en segundo plano.
- Mini: la chincheta fijada se ve blanca, sin fondo; su ayuda ya no queda bajo la carátula. La **«×» de la vista Tarjeta envía Surco a la bandeja** (antes abría la ventana completa).
- El botón «Reproducir» ya no se oscurece hasta perderse al pasar el mouse.
- Álbumes: se quitó el filtro «Solo Hi-Res».

## 0.12.0 — 2026-12-03
- **Instalación más liviana:** Surco trae su propio ffmpeg, solo de audio (FFmpeg 7.1, ~2,5 MB en lugar de ~64 MB). Decodifica los mismos formatos (MP3, FLAC, AAC/ALAC, Ogg/Opus, WAV, AIFF, WMA, APE, WavPack, TTA, DSD, Musepack) y se reconstruye con `scripts/ffmpeg/build.sh`.
- **Fundido entre temas** (Ajustes › Reproducción): apagado por omisión; 2 a 10 s. Mezcla el final de una canción con el comienzo de la siguiente con curvas de igual potencia. Nunca funde pistas seguidas del mismo álbum (siguen sin corte). La interfaz cambia de canción al empezar el fundido.

## 0.11.2 — 2026-12-03
- **Carátulas cambiadas por fuera:** si Mp3tag cambia la imagen incrustada, o se agrega o reemplaza `cover.jpg`/`folder.jpg` (u otra imagen) en la carpeta del álbum, Surco toma la nueva al instante (antes se quedaba con la primera que había guardado). La primera vez relee la biblioteca en segundo plano para corregir las carátulas ya cambiadas.

## 0.11.1 — 2026-12-03
Revisión general tras quitar las herramientas de edición (estabilidad y rapidez):
- **En pausa, Surco suelta el archivo a los 3 s** (y también al abrir con la cola restaurada). Así Mp3tag y Bulk Rename Utility pueden guardar o renombrar la pista pausada; al reanudar se vuelve a abrir en el mismo punto.
- **Recuperación:** si la ventana se cae (memoria, motor gráfico), se recarga sola y la cola vuelve donde estaba (máximo 3 veces en 5 minutos); también queda registro si deja de responder.
- **Búsqueda más fluida:** las palabras se normalizan una vez por búsqueda (antes, una vez por cada una de las ~24.000 pistas) y el filtrado no bloquea la escritura.
- «Datos faltantes» dibuja solo las filas visibles.
- Limpieza: código, estilos (−6,5 KB de CSS) y ajustes que quedaron de las herramientas quitadas; se borran del archivo de ajustes las opciones de Organizar.

## 0.11.0 — 2026-12-02
- **Surco pasa a ser solo reproductor:** se quitaron Edición masiva, Completar datos, Organizar archivos y Duplicados, y con ellos «Editar metadatos», «Editar carpeta», «Unificar» en Artista y el historial de cambios de etiquetas. Surco ya no escribe, mueve ni borra archivos de música. Las etiquetas y los nombres de archivo se manejan con Mp3tag y Bulk Rename Utility; Surco relee los cambios solo.
- **Nueva vista «Datos faltantes»** (Ctrl+4): álbumes con año, género, artista, álbum o n.º de pista vacíos, o sin carátula, con filtros por campo, «Mostrar en carpeta» y acceso al álbum. Solo detecta; no modifica nada.
- Instalación más liviana: node-taglib-sharp ya no va en el programa (solo en las pruebas).

## 0.10.0 — 2026-12-02
- **Diseño del ecosistema aprobado:**
  - **Ajustes › Reflejos:** color de botones, selección y avance. Por omisión «Automático», que sigue el color de énfasis de Windows y cambia en vivo. También Menta, Ámbar, Lavanda, Cielo o un color HEX propio. Si el color es muy oscuro, se aclara solo para que los botones se lean bien (en el tema Claro se oscurece).
  - **Bordes como Windows 11:** ventanas, paneles y menús con radio 8; botones, campos, filas y chips con radio 4; carátulas con radio 6.
  - Botón de reproducir cuadrado con el color de reflejos (ventana principal y mini).
  - **Logo en blanco:** ícono del programa, pantalla de espera y logotipo «Surco» en la barra lateral.

## 0.9.1 — 2026-12-02
- Bandeja: al cerrar con la X en modo «Seguir en la bandeja» ya no queda en la barra de tareas un botón de Surco que no hacía nada.

## 0.9.0 — 2026-12-02
- **Continuar donde quedó:** al abrir Surco vuelve la última cola, en pausa en la misma pista y posición, también después de un cierre inesperado (Ajustes → Reproducción para desactivarlo).
- **Deshacer cambios de etiquetas:** después de guardar en Edición masiva, por carpeta o en la página de artista aparece «Deshacer» (también Ctrl+Z). Se restaura el valor exacto de cada campo, incluidos varios artistas por separado y la carátula, aunque la pista se haya movido. Ajustes → «Cambios de etiquetas recientes» guarda los últimos 20.
- **Atajos de teclado:** siguiente/anterior (Ctrl+←/→), adelantar/retroceder 10 s (Shift+←/→), volumen (Ctrl+↑/↓), silenciar (Ctrl+Shift+M), aleatorio (Ctrl+S), repetir (Ctrl+R), buscar (Ctrl+F), secciones (Ctrl+1…4, Ctrl+,), volver (Alt+←). F1 muestra la lista completa.
- Búsqueda dentro de la cola y de cada lista guardada.
- **Actualización automática:** Surco revisa GitHub al abrir y cada 6 horas, descarga la versión nueva en segundo plano y la instala al cerrar (o al tiro con «Reiniciar ahora»). Se puede desactivar en Ajustes → Acerca de Surco.
- **Instalador de Windows:** instalación por usuario en la misma carpeta de siempre, con acceso en el menú Inicio y en el escritorio y desinstalador en Configuración → Aplicaciones. Los datos (biblioteca, listas, ajustes) no se tocan.
- Ajustes → «Copiar informe»: versión, equipo, biblioteca y las últimas líneas del registro, listo para pegar cuando algo falla.
- Ajustes → «Acerca de Surco» con la versión.
- Al abrir se ve el logo mientras carga la biblioteca (antes, la ventana quedaba en negro). El tiempo de arranque queda en el registro.
- Tipografía BIZ UDPGothic en toda la interfaz (japonés completo y latín con tildes).

## 0.8.0 — 2026-12-02
- **Japonés (corrección importante):** Organizar, la página de artista, Duplicados y Completar datos ya no borran el texto en japonés al comparar. Antes las carpetas en japonés nunca «cumplían» el formato (Organizar proponía renombrarlas), artistas japoneses distintos podían mezclarse en una misma página y los títulos solo en japonés no se comparaban. Ahora se unifican ancho completo y medio ancho (ＡＢＣ = ABC, ｶﾀｶﾅ = カタカナ) sin romper el dakuten.
- Artistas múltiples en japonés: se separan también por «；» y « ／ » (nunca por «・», «×» ni «、»).
- Orden alfabético: kana en orden gojūon, ancho completo = medio ancho y números naturales. Se usan las etiquetas de orden si existen (ALBUMSORT, ARTISTSORT, ALBUMARTISTSORT, p. ej. lecturas en kana). La primera vez se vuelven a leer las etiquetas en segundo plano.
- Búsqueda: encuentra sin importar tildes ni ancho completo.
- **Cola y listas:** vista «Listas» con la cola actual (saltar, arrastrar para reordenar, quitar, vaciar lo que sigue) y listas guardadas (crear, renombrar, reordenar, eliminar, exportar e importar .m3u8 en UTF-8). «Agregar a…» en el álbum y en Edición masiva (a continuación, al final de la cola o a una lista). Las listas guardan la ruta de cada archivo, lista para emparejarse con Plex más adelante.
- Mini (Tarjeta): botón de cola y listas, con pestañas Cola / Listas en lugar de la carátula; se mantienen la barra de tiempo y los controles.
- Volumen con la rueda del mouse en la barra principal y en el mini (5 % por paso, 1 % con Shift).
- Bandeja: al pasar a la bandeja o abrir el mini, Surco deja de ocupar un botón en la barra de tareas.
- Programa predeterminado: Ajustes → «Programa predeterminado» registra Surco para tu usuario y abre Configuración de Windows para elegirlo. Los archivos abiertos desde el Explorador se reproducen al tiro; los que no están en la biblioteca no se agregan. Varios archivos elegidos juntos llegan en una sola cola.
- Instalación más liviana: solo se incluyen los idiomas de Chromium en español e inglés (~44 MB menos). No afecta el japonés.
- Logo provisional nuevo (con el círculo satélite) en el ícono, la ventana y la bandeja.

## 0.7.0 — 2026-12-01
- Varios artistas con «&»: las etiquetas con más de un artista se muestran unidas según la norma («A & B», «A, B & C»); antes solo se veía el primero. Los álbumes sin «Artista del álbum» con 2 o 3 artistas se nombran así; con 4 o más siguen como «Varios artistas».
- La primera vez se vuelven a leer las etiquetas de toda la biblioteca en segundo plano, sin vaciarla.
- Organizar: una carpeta ya llamada «Varios artistas - Álbum» sigue contando como bien nombrada.
- Botón cerrar: por omisión minimiza a la barra de tareas. En Ajustes → Ventanas se elige entre minimizar, seguir en la bandeja o salir.
- Motor: al liberar archivos se espera de verdad a que ffmpeg termine (evita «archivo en uso» al editar o mover la pista que suena).

## 0.6.1 — 2026-12-01
- Mini: la transición Tarjeta ↔ Barra se ancla a la esquina de pantalla más cercana (en la esquina inferior derecha quedan fijos los bordes derecho e inferior).
- Mini: corregido el parpadeo del botón reproducir/pausa en modo barra.

## 0.6.0 — 2026-12-01
- «Total de pistas» deja de contar como dato faltante en Completar datos (sigue editable a mano).
- Edición de metadatos por carpeta: «Por carpeta…» en Edición masiva y «Editar carpeta» en la vista de álbum.
- Reproductor mini: transición suave entre Tarjeta y Barra (la ventana cambia de forma y el contenido sale y entra).
- Reproductor mini: la carátula ya no se puede arrastrar al escritorio.

## 0.5.0
- Motor de reproducción gapless propio (ffmpeg + AudioWorklet), recorte exacto del relleno AAC, salto de archivos dañados.
- Texto del mini que escala manteniéndose legible.
- Revisión del motor: archivos liberados antes de editar o mover, «Siguiente» en la última pista, procesos al cerrar.

## 0.4.1
- Completar datos «local primero»: propuestas locales al instante, MusicBrainz solo para lo que falta.

## 0.4.0
- Ecualizador de 10 bandas con preamplificador y presets.
- Completar datos de álbumes con MusicBrainz y Cover Art Archive, con aprobación y deshacer.

## 0.3.0
- Mini escalable, tiempo transcurrido/restante al tocar, línea álbum · año, chincheta con tooltip.
- Icono de bandeja solo logo, claro u oscuro según la barra de tareas.

## 0.2.0
- Escaneo en proceso aparte con guardado progresivo, respaldos .bak y diarios, miniaturas de carátulas, grilla virtual, vigilancia de carpetas, exportar/importar respaldo, registro.

## Etapa 2
- Mini reproductor, bandeja, duplicados, página de artista, conteo de reproducciones, compilaciones «Varios artistas», organizar por carpetas, instalador portable.

## 0.1.0
- Base: biblioteca, reproducción, edición masiva, organizar con patrón y deshacer, temas.
