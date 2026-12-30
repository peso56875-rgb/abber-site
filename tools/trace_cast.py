#!/usr/bin/env python3
"""Trace the footer cast webp to pure SVG and add back the fine details
(brows, eye glints, blush, dither) that a colour trace flattens.

usage: python3 trace_cast.py
outputs: /tmp/cast-<name>-final.svg  (viewBox in traced units, width/height = footer size)
"""
import re, os
from collections import deque
from PIL import Image, ImageDraw, ImageFilter
import vtracer

ART = '/tmp/abber-site/art'
OUT = '/tmp'

CHARS = {
    'pencil': dict(src=f'{ART}/cast-pencil.webp', size=(203, 327), body_fill='#FB9C7B',
                   erase=None, erase_rects=[[0, 84, 126, 197], [104, 194, 130, 208]], dither=[188, 210, 234, 290],
                   features=[
                       dict(k='brow', x=153, y=170, w=34),
                       dict(k='brow', x=212, y=164, w=34),
                       dict(k='glint', x=157, y=190),
                       dict(k='glint', x=212, y=187),
                       dict(k='blush', x=134, y=233, rx=15, ry=9),
                       dict(k='blush', x=223, y=233, rx=15, ry=9),
                   ]),
    'key':    dict(src=f'{ART}/cast-key.webp',    size=(242, 244), body_fill='#90BC9C',
                   erase=None, dither=[232, 146, 302, 208],
                   features=[
                       dict(k='brow', x=148, y=86, w=32),
                       dict(k='brow', x=208, y=82, w=32),
                       dict(k='glint', x=145, y=104),
                       dict(k='glint', x=205, y=99),
                       dict(k='blush', x=126, y=152, rx=20, ry=10),
                       dict(k='blush', x=250, y=136, rx=20, ry=10),
                   ]),
}

CFG = dict(clustering='color-cluster', hierarchical='stacked', optimize=2, path_precision=1,
           mode='spline', color_precision=5, layer_difference=28, filter_speckle=22,
           length_threshold=7.0, corner_threshold=72, max_colors=12)


def dark_blobs(px, box):
    """connected dark blobs inside box -> list of (area, x0, y0, x1, y1)"""
    x0, y0, x1, y1 = box
    seen = set()
    blobs = []
    def is_dark(x, y):
        c = px[x, y]
        return c[3] > 150 and (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) < 105
    for y in range(y0, y1):
        for x in range(x0, x1):
            if (x, y) in seen or not is_dark(x, y):
                continue
            q = deque([(x, y)]); seen.add((x, y)); n = 0
            bx0 = bx1 = x; by0 = by1 = y
            while q:
                cx, cy = q.popleft(); n += 1
                bx0 = min(bx0, cx); bx1 = max(bx1, cx); by0 = min(by0, cy); by1 = max(by1, cy)
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = cx + dx, cy + dy
                    if x0 <= nx < x1 and y0 <= ny < y1 and (nx, ny) not in seen and is_dark(nx, ny):
                        seen.add((nx, ny)); q.append((nx, ny))
            if n > 40:
                blobs.append((n, bx0, by0, bx1, by1))
    blobs.sort(reverse=True)
    return blobs


def build(name, spec):
    im = Image.open(spec['src']).convert('RGBA')
    w, h = im.size
    if spec.get('erase_rects'):
        px = im.load()
        for (x0, y0, x1, y1) in spec['erase_rects']:
            for y in range(y0, y1):
                for x in range(x0, x1):
                    px[x, y] = (0, 0, 0, 0)
    big = im.resize((w * 2, h * 2), Image.LANCZOS)
    big.save(f'{OUT}/{name}-2x.png')
    svg_path = f'{OUT}/{name}-trace.svg'
    vtracer.convert_file(f'{OUT}/{name}-2x.png', svg_path, vtracer.Config(**CFG))

    s = open(svg_path).read()
    paths = re.findall(r'<path[^>]*/?>', s)
    # largest body-coloured path becomes the clip for the dither
    def lum(hexc):
        hexc = hexc.lstrip('#')
        r, g, b = int(hexc[0:2], 16), int(hexc[2:4], 16), int(hexc[4:6], 16)
        return 0.299 * r + 0.587 * g + 0.114 * b
    by_fill = {}
    for p in paths:
        m = re.search(r'fill="(#[0-9A-Fa-f]{6})"', p)
        d = re.search(r'd="([^"]+)"', p)
        if not m or not d:
            continue
        by_fill.setdefault(m.group(1), []).append(d.group(1))
    body = None
    best = 0
    for fill, ds in by_fill.items():
        if not (95 < lum(fill) < 205):
            continue
        total = sum(len(x) for x in ds)
        if total > best:
            best = total
            body = max(ds, key=len)

    # fine details measured off the webp (raster coords, doubled for the trace)
    overlay = []
    for f in spec['features']:
        k = f['k']
        x, y = f['x'] * 2, f['y'] * 2
        if k == 'brow':
            w2 = f['w'] * 2
            overlay.append(
                f'<path d="M{x - w2 / 2:.0f} {y + 10:.0f}q{w2 / 2:.0f} -{w2 * 0.42:.0f} {w2:.0f} -{w2 * 0.12:.0f}" '
                f'stroke="#2b3f38" stroke-width="7.5" stroke-linecap="round" fill="none"/>')
        elif k == 'glint':
            overlay.append(f'<circle cx="{x:.0f}" cy="{y:.0f}" r="9" fill="#fbf7e6"/>')
        elif k == 'blush':
            overlay.append(f'<ellipse cx="{x:.0f}" cy="{y:.0f}" rx="{f["rx"] * 2}" ry="{f["ry"] * 2}" fill="url(#bl)"/>')

    print('body path found:', bool(body))
    defs = ['<defs>',
            '<pattern id="dt" width="12" height="12" patternUnits="userSpaceOnUse">'
            '<circle cx="3" cy="3" r="2.1" fill="#7d3a2a" opacity=".4"/></pattern>',
            '<radialGradient id="bl"><stop offset="0" stop-color="#e2604a" stop-opacity=".55"/>'
            '<stop offset="0.6" stop-color="#e2604a" stop-opacity=".35"/>'
            '<stop offset="1" stop-color="#e2604a" stop-opacity="0"/></radialGradient>']
    body_layer = ''
    if body:
        defs.append(f'<clipPath id="bc"><path d="{body}"/></clipPath>')
        dx0, dy0, dx1, dy1 = [v * 2 for v in spec['dither']]
        body_layer = ('<g clip-path="url(#bc)">'
                      f'<rect x="{dx0}" y="{dy0}" width="{dx1 - dx0}" height="{dy1 - dy0}" fill="url(#dt)"/></g>')
    defs.append('</defs>')

    inner = s[s.index('<path'):s.rindex('</svg>')]
    final = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w * 2} {h * 2}" '
             f'width="{spec["size"][0]}" height="{spec["size"][1]}" fill="none" role="img">'
             + ''.join(defs) + inner + body_layer + '<g>' + ''.join(overlay) + '</g></svg>')
    out = f'{OUT}/cast-{name}-final.svg'
    open(out, 'w').write(final)
    print(name, os.path.getsize(out) // 1024, 'KB',)


CHARS['pencil-dark'] = dict(src=f'{ART}/cast-pencil-dark.webp', size=(203, 327),
    erase=None, erase_rects=[[0, 84, 126, 197], [104, 194, 130, 208]], dither=[188, 210, 234, 290],
    features=CHARS['pencil']['features'])
CHARS['key-dark'] = dict(src=f'{ART}/cast-key-dark.webp', size=(242, 244),
    erase=None, dither=[232, 146, 302, 208], features=CHARS['key']['features'])

for n, sp in CHARS.items():
    build(n, sp)
