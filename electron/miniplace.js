// Ubicación del reproductor mini: se recuerda una por vista (Tarjeta y Barra) y se
// restaura tal cual al abrirlo; solo se corrige si quedaría fuera de la pantalla.

// Lugar guardado para la vista, o el de versiones anteriores (una sola posición).
export function savedPlace(data, layout) {
  const p = data?.miniPlaces?.[layout === 'bar' ? 'bar' : 'card'];
  if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) return { x: p.x, y: p.y };
  const b = data?.miniBounds;
  if (b && Number.isFinite(b.x) && Number.isFinite(b.y)) return { x: b.x, y: b.y };
  return null;
}

// Mantiene la ventana dentro del área útil de la pantalla.
export function clampToArea({ x, y, width, height }, area) {
  return {
    x: Math.min(Math.max(x, area.x), area.x + area.width - width),
    y: Math.min(Math.max(y, area.y), area.y + area.height - height),
    width,
    height
  };
}

// Cambios para guardar la ubicación actual de una vista.
export function placePatch(data, layout, { x, y }) {
  const key = layout === 'bar' ? 'bar' : 'card';
  return { miniPlaces: { ...(data?.miniPlaces || {}), [key]: { x, y } }, miniBounds: { x, y } };
}

// Qué hace la «×» del mini: lo mismo que la «×» de la ventana principal.
export function miniCloseAction(data) {
  const a = data?.closeAction;
  if (a === 'minimize' || a === 'tray' || a === 'quit') return a;
  return data?.closeToTray ? 'tray' : 'minimize';
}
