import { useEffect, useRef, useState } from 'react';

// Cuadrícula que solo dibuja las filas visibles (más un margen). Con miles de
// álbumes el desplazamiento sigue fluido y la memoria no crece.
export default function VirtualGrid({ items, minCol = 168, gap = 20, rowGap = 26, extra = 70, render, keyOf, footer, resetKey }) {
  const ref = useRef(null);
  const [box, setBox] = useState({ w: 800, h: 600 });
  const [top, setTop] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Al cambiar el orden o el filtro se vuelve arriba (no cuando solo se edita un álbum).
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = 0;
    setTop(0);
  }, [resetKey]);

  const inner = Math.max(200, box.w - 4);
  const cols = Math.max(1, Math.floor((inner + gap) / (minCol + gap)));
  const colW = (inner - gap * (cols - 1)) / cols;
  const rowH = colW + extra + rowGap;
  const rows = Math.ceil(items.length / cols);
  const first = Math.max(0, Math.floor(top / rowH) - 2);
  const last = Math.min(rows, Math.ceil((top + box.h) / rowH) + 2);
  const cells = [];
  for (let r = first; r < last; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (i >= items.length) break;
      cells.push(
        <div key={keyOf(items[i])} style={{ position: 'absolute', width: colW, transform: `translate(${c * (colW + gap)}px, ${r * rowH}px)` }}>
          {render(items[i], i)}
        </div>
      );
    }
  }
  return (
    <div ref={ref} className="vgrid" onScroll={(e) => setTop(e.currentTarget.scrollTop)}>
      <div style={{ position: 'relative', height: rows * rowH }}>{cells}</div>
      {footer}
    </div>
  );
}
