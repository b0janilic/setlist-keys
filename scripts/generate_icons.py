from pathlib import Path
import struct
import zlib

ROOT = Path(__file__).resolve().parent.parent
ICONS_DIR = ROOT / 'icons'

BG = (20, 24, 28, 255)
PANEL = (232, 190, 92, 255)
ACCENT = (255, 247, 224, 255)
SHADOW = (10, 12, 14, 255)

GLYPHS = {
    'S': [
        '0111110',
        '1100011',
        '1100000',
        '0111100',
        '0000110',
        '1100011',
        '0111110'
    ],
    'K': [
        '1100011',
        '1100110',
        '1101100',
        '1111000',
        '1101100',
        '1100110',
        '1100011'
    ]
}


def write_png(path: Path, width: int, height: int, rows: bytes) -> None:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack('!I', len(data))
            + tag
            + data
            + struct.pack('!I', zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    png = bytearray(b'\x89PNG\r\n\x1a\n')
    png.extend(chunk(b'IHDR', struct.pack('!IIBBBBB', width, height, 8, 6, 0, 0, 0)))
    png.extend(chunk(b'IDAT', zlib.compress(rows, 9)))
    png.extend(chunk(b'IEND', b''))
    path.write_bytes(png)


def blank(size: int):
    return [[BG for _ in range(size)] for _ in range(size)]


def fill_rect(canvas, x0, y0, x1, y1, color):
    size = len(canvas)
    for y in range(max(0, y0), min(size, y1)):
        row = canvas[y]
        for x in range(max(0, x0), min(size, x1)):
            row[x] = color


def draw_rounded_panel(canvas, size):
    inset = max(1, size // 8)
    radius = max(2, size // 7)
    for y in range(inset, size - inset):
        for x in range(inset, size - inset):
            dx = min(x - inset, size - inset - 1 - x)
            dy = min(y - inset, size - inset - 1 - y)
            if dx >= radius or dy >= radius:
                canvas[y][x] = PANEL
                continue
            cx = radius - dx - 1
            cy = radius - dy - 1
            if cx * cx + cy * cy <= radius * radius:
                canvas[y][x] = PANEL


def draw_shadow(canvas, size):
    shadow_inset = max(1, size // 10)
    fill_rect(canvas, shadow_inset, size - shadow_inset - max(1, size // 14), size - shadow_inset, size - shadow_inset, SHADOW)


def draw_glyph(canvas, glyph, offset_x, offset_y, scale, color):
    for row_index, row in enumerate(glyph):
        for col_index, value in enumerate(row):
            if value != '1':
                continue
            for y in range(offset_y + row_index * scale, offset_y + (row_index + 1) * scale):
                for x in range(offset_x + col_index * scale, offset_x + (col_index + 1) * scale):
                    if 0 <= y < len(canvas) and 0 <= x < len(canvas):
                        canvas[y][x] = color


def render_icon(size: int):
    canvas = blank(size)
    draw_shadow(canvas, size)
    draw_rounded_panel(canvas, size)

    scale = max(1, size // 18)
    glyph_width = 7 * scale
    gap = max(1, scale)
    total_width = glyph_width * 2 + gap
    start_x = (size - total_width) // 2
    start_y = (size - 7 * scale) // 2

    draw_glyph(canvas, GLYPHS['S'], start_x, start_y, scale, ACCENT)
    draw_glyph(canvas, GLYPHS['K'], start_x + glyph_width + gap, start_y, scale, BG)

    raw = bytearray()
    for row in canvas:
      raw.append(0)
      for r, g, b, a in row:
        raw.extend((r, g, b, a))
    write_png(ICONS_DIR / f'icon-{size}.png', size, size, bytes(raw))


def main():
    ICONS_DIR.mkdir(exist_ok=True)
    for size in (16, 32, 48, 128):
        render_icon(size)


if __name__ == '__main__':
    main()
