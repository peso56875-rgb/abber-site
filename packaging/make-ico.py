#!/usr/bin/env python3
"""Build a Windows .ico from the per-size PNGs in desktop-app/assets.

Windows Explorer renders the small sizes from plain bitmaps, so every size below
256 is written as a 32-bit DIB with its AND mask, and only 256x256 is stored as a
PNG. That is the layout Windows itself uses for its own executables.

Usage: make-ico.py desktop-app/assets out/icon.ico
"""

import io
import os
import struct
import sys

from PIL import Image

SIZES = [16, 24, 32, 48, 64, 128, 256]


def dib_bytes(image):
    """32-bit bottom-up DIB plus a 1bpp AND mask, the way an .ico stores a bitmap."""
    width, height = image.size
    pixels = image.load()
    rows = []
    for y in range(height - 1, -1, -1):
        row = bytearray()
        for x in range(width):
            r, g, b, a = pixels[x, y]
            row += bytes((b, g, r, a))
        rows.append(bytes(row))
    xor = b''.join(rows)
    mask_row = ((width + 31) // 32) * 4
    mask = b'\0' * (mask_row * height)
    header = struct.pack('<IiiHHIIiiII', 40, width, height * 2, 1, 32, 0,
                         len(xor) + len(mask), 0, 0, 0, 0)
    return header + xor + mask


def png_bytes(image):
    buffer = io.BytesIO()
    image.save(buffer, format='PNG', optimize=True)
    return buffer.getvalue()


def main():
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    assets, target = sys.argv[1], sys.argv[2]

    master = None
    for candidate in ('icon-512.png', 'icon-256.png', 'icon-128.png'):
        path = os.path.join(assets, candidate)
        if os.path.exists(path):
            master = Image.open(path).convert('RGBA')
            break
    if master is None:
        raise SystemExit('no master icon found in %s' % assets)

    frames = []
    for size in SIZES:
        path = os.path.join(assets, 'icon-%d.png' % size)
        if os.path.exists(path):
            image = Image.open(path).convert('RGBA')
            if image.size != (size, size):
                image = image.resize((size, size), Image.LANCZOS)
        else:
            image = master.resize((size, size), Image.LANCZOS)
        payload = png_bytes(image) if size >= 256 else dib_bytes(image)
        frames.append((size, payload))

    header = struct.pack('<HHH', 0, 1, len(frames))
    entries = b''
    blobs = b''
    offset = 6 + 16 * len(frames)
    for size, payload in frames:
        entries += struct.pack('<BBBBHHII', size % 256, size % 256, 0, 0, 1, 32,
                               len(payload), offset)
        blobs += payload
        offset += len(payload)

    os.makedirs(os.path.dirname(os.path.abspath(target)) or '.', exist_ok=True)
    with open(target, 'wb') as handle:
        handle.write(header + entries + blobs)
    print('wrote %s: %s' % (target, ', '.join('%dx%d' % (s, s) for s, _ in frames)))
    return 0


if __name__ == '__main__':
    sys.exit(main())
