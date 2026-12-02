# Cambios de Surco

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
