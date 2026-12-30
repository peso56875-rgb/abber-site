#!/usr/bin/env python3
"""Write the hicolor icon set an AppImage wants, from the PNGs in desktop-app/assets.

Usage: make-icons-linux.py desktop-app/assets AppDir/usr/share/icons/hicolor
"""

import os
import sys

from PIL import Image

SIZES = [16, 24, 32, 48, 64, 128, 256, 512]


def main():
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    assets, target = sys.argv[1], sys.argv[2]
    master = None
    for candidate in ('icon-512.png', 'icon-256.png'):
        path = os.path.join(assets, candidate)
        if os.path.exists(path):
            master = Image.open(path).convert('RGBA')
            break
    if master is None:
        raise SystemExit('no icon found in %s' % assets)
    for size in SIZES:
        path = os.path.join(assets, 'icon-%d.png' % size)
        if os.path.exists(path):
            image = Image.open(path).convert('RGBA')
            if image.size != (size, size):
                image = image.resize((size, size), Image.LANCZOS)
        else:
            image = master.resize((size, size), Image.LANCZOS)
        out = os.path.join(target, '%dx%d' % (size, size), 'apps')
        os.makedirs(out, exist_ok=True)
        image.save(os.path.join(out, 'abber.png'))
    print('wrote icons: %s' % ', '.join(str(s) for s in SIZES))
    return 0


if __name__ == '__main__':
    sys.exit(main())
