"""Genera los íconos de archivo de Surco (uno por formato, cada uno con su color).

Uso: python3 scripts/fileicons/generar.py <BIZUDPGothic-Bold.ttf> [salida=build/fileicons]
La fuente (OFL, Google Fonts) no se guarda en el repo. Requiere Pillow.
Cada .ico trae 16–256 px: desde 48 px lleva el nombre del formato; en tamaños
chicos, solo la hoja, el símbolo de Surco y la franja de color.
"""
import json
import os
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFont

# Formato → (etiqueta, color). .aif usa el ícono de .aiff.
FORMATOS = {
    'mp3': ('MP3', '#E5A00D'),   # ámbar
    'flac': ('FLAC', '#6CB6FF'),  # cielo
    'alac': ('ALAC', '#C4B5FD'),  # lavanda
    'm4a': ('M4A', '#F38BB5'),   # rosa
    'aac': ('AAC', '#FF8A65'),   # coral
    'ogg': ('OGG', '#9FE3C6'),   # menta
    'opus': ('OPUS', '#B7DD6B'),  # lima
    'wav': ('WAV', '#4FD1D9'),   # turquesa
    'aiff': ('AIFF', '#F2D45C'),  # amarillo
    'wma': ('WMA', '#8C9EFF'),   # índigo
    'ape': ('APE', '#EF6B6B'),   # rojo
    'wv': ('WV', '#D49AF0'),     # violeta
}
ALIAS = {'aif': 'aiff'}
TAMANOS = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
HOJA = '#1E2124'
BORDE = '#3A3F45'
TINTA = '#0E0F11'
SS = 8  # sobremuestreo


def mascara_hoja(S, x0, y0, x1, y1, r, pl):
    """Hoja con esquinas redondeadas y la esquina superior derecha doblada."""
    m = Image.new('L', (S, S), 0)
    d = ImageDraw.Draw(m)
    d.polygon([(x0 + r, y0), (x1 - pl, y0), (x1, y0 + pl), (x1, y1 - r), (x1 - r, y1),
               (x0 + r, y1), (x0, y1 - r), (x0, y0 + r)], fill=255)
    if r:
        for cx, cy in ((x0 + r, y1 - r), (x1 - r, y1 - r), (x0 + r, y0 + r)):
            d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=255)
    return m


def hoja(size, etiqueta, color, fuente):
    S = size * SS
    u = S / 256  # unidades de diseño sobre 256
    chico = size < 48
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    x0, x1 = (34 if chico else 40) * u, (222 if chico else 216) * u
    y0, y1 = 12 * u, 244 * u
    pl, r = (58 if chico else 52) * u, 0  # esquinas rectas, como los íconos de Windows
    b = (12 if chico else 6) * u  # borde claro: se ve sobre el Explorador oscuro
    img.paste(BORDE, (0, 0), mascara_hoja(S, x0 - b, y0 - b, x1 + b, y1 + b, 0, pl + b * 0.41))
    m = mascara_hoja(S, x0, y0, x1, y1, r, pl)
    img.paste(HOJA, (0, 0), m)
    # Franja de color abajo (con el nombre del formato desde 48 px).
    fb = y1 - (104 if chico else 80) * u
    franja = Image.new('L', (S, S), 0)
    ImageDraw.Draw(franja).rectangle((0, fb, S, S), fill=255)
    img.paste(color, (0, 0), ImageChops.multiply(franja, m))
    d = ImageDraw.Draw(img)
    # Pliegue.
    d.polygon([(x1 - pl, y0), (x1 - pl, y0 + pl), (x1, y0 + pl)], fill=BORDE)
    # Símbolo de Surco (surco-icon 03, proporciones de build/brand/surco-symbol.svg): dos surcos, centro y púa.
    z0, z1 = y0 + 12 * u, fb - 10 * u
    cy = (z0 + z1) / 2 + 8 * u
    cx = (x0 + x1) / 2 - (pl / 6 if not chico else 6 * u)
    k = (z1 - z0) * 0.9 / (2 * 181)  # radio exterior en el svg: 149 + 16
    trazo = 32 * k
    if chico:
        trazo = max(trazo, (1.0 if size <= 20 else 1.4) * SS)
    # En 16–20 px los dos surcos se funden: queda uno solo y el centro.
    for rr in ((149,) if size <= 20 else (149, 80)):
        R = rr * k
        d.ellipse((cx - R, cy - R, cx + R, cy + R), outline='#FFFFFF', width=int(round(trazo)))
    p = (0.75 * SS if size <= 20 else max(29 * k, 1.4 * SS)) if chico else 29 * k
    d.ellipse((cx - p, cy - p, cx + p, cy + p), fill='#FFFFFF')
    if not chico:
        bx, by = cx + (151.5 - 256) * k, cy + (77.5 - 256) * k
        d.ellipse((bx - p, by - p, bx + p, by + p), fill=color)
        tam = (54 if len(etiqueta) <= 3 else 46) * u
        f = ImageFont.truetype(fuente, int(tam))
        bb = d.textbbox((0, 0), etiqueta, font=f)
        d.text(((x0 + x1) / 2 - (bb[0] + bb[2]) / 2, (fb + y1) / 2 - (bb[1] + bb[3]) / 2), etiqueta, font=f, fill=TINTA)
    return img.resize((size, size), Image.LANCZOS)


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    fuente = sys.argv[1]
    salida = sys.argv[2] if len(sys.argv) > 2 else os.path.join('build', 'fileicons')
    os.makedirs(salida, exist_ok=True)
    for ext, (etq, color) in FORMATOS.items():
        imgs = [hoja(s, etq, color, fuente) for s in TAMANOS]
        imgs[-1].save(os.path.join(salida, f'{ext}.ico'), sizes=[(s, s) for s in TAMANOS], append_images=imgs[:-1])
    with open(os.path.join(salida, 'formatos.json'), 'w', encoding='utf-8') as fh:
        json.dump({'iconos': sorted(FORMATOS), 'alias': ALIAS}, fh, ensure_ascii=False, indent=2)
        fh.write('\n')
    # Hoja de muestra para revisar (no se empaqueta).
    if '--muestra' in sys.argv:
        cols = len(FORMATOS)
        m = Image.new('RGBA', (cols * 140 + 20, 420), '#F3F3F3')
        for i, (ext, (etq, color)) in enumerate(FORMATOS.items()):
            m.alpha_composite(hoja(128, etq, color, fuente), (10 + i * 140, 10))
            m.alpha_composite(hoja(48, etq, color, fuente), (50 + i * 140, 160))
            m.alpha_composite(hoja(32, etq, color, fuente), (58 + i * 140, 230))
            m.alpha_composite(hoja(16, etq, color, fuente), (66 + i * 140, 290))
        oscuro = Image.new('RGBA', (cols * 140 + 20, 100), '#202020')
        for i, (ext, (etq, color)) in enumerate(FORMATOS.items()):
            oscuro.alpha_composite(hoja(48, etq, color, fuente), (50 + i * 140, 10))
            oscuro.alpha_composite(hoja(16, etq, color, fuente), (66 + i * 140, 70))
        m.alpha_composite(oscuro, (0, 320))
        m.save('/tmp/fileicons-muestra.png')


if __name__ == '__main__':
    main()
