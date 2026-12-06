"""Genera los íconos rasterizados de Surco a partir de build/brand/*.svg.

Uso (desde la raíz del repo):  python3 scripts/brand/generar.py
Requiere cairosvg y Pillow (solo para desarrollo; no se empaqueta).

Salidas: build/icon.png (512), build/icon.ico (16–256) y
build/tray-{light,dark}-{16,20,24,32,48}.png (símbolo sin fondo, recortado al
cuadrado: claro para barras de tareas oscuras y oscuro para las claras).
"""
import io
import re

import cairosvg
from PIL import Image

BRAND = 'build/brand/'
ICO = (16, 20, 24, 32, 40, 48, 64, 128, 256)
TRAY = (16, 20, 24, 32, 48)
# Cuadrado que encierra el símbolo dentro del viewBox 512 (anillos y púa).
TRAY_BOX = '69 46 375 375'


def render(svg, size):
    png = cairosvg.svg2png(bytestring=svg.encode(), output_width=size, output_height=size)
    return Image.open(io.BytesIO(png)).convert('RGBA')


def main():
    icon = open(BRAND + 'surco-icon.svg', encoding='utf-8').read()
    render(icon, 512).save('build/icon.png')
    imgs = [render(icon, s) for s in ICO]
    imgs[-1].save('build/icon.ico', sizes=[(s, s) for s in ICO], append_images=imgs[:-1])
    mono = open(BRAND + 'surco-mono.svg', encoding='utf-8').read()
    mono = re.sub(r'viewBox="[^"]+"', f'viewBox="{TRAY_BOX}"', mono, count=1)
    for variant, color in (('light', '#FFFFFF'), ('dark', '#000000')):
        svg = mono.replace('fill="#000"', f'fill="{color}"')
        for s in TRAY:
            render(svg, s).save(f'build/tray-{variant}-{s}.png')


if __name__ == '__main__':
    main()
