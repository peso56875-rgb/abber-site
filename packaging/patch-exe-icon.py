#!/usr/bin/env python3
"""Replace the icons inside a Windows PE executable with the icons from an .ico file.

The rewrite is done in place: the existing RT_ICON slots are overwritten with the
new images (each new image must fit in the space already reserved for its slot),
and the RT_GROUP_ICON entry is updated to describe them. The resource directory
is never moved, so the section layout, imports, relocations and any existing
signature are left exactly as they were.

Usage:
    patch-exe-icon.py Abber.exe assets/icon.ico          # patch
    patch-exe-icon.py Abber.exe assets/icon.ico --list    # only report
"""

import struct
import sys


def read_ico(path):
    data = open(path, 'rb').read()
    reserved, kind, count = struct.unpack_from('<HHH', data, 0)
    if reserved != 0 or kind != 1:
        raise SystemExit('not an .ico file: %s' % path)
    images = []
    for i in range(count):
        off = 6 + i * 16
        w, h, colors, _res, planes, bpp, size, data_off = struct.unpack_from('<BBBBHHII', data, off)
        images.append({
            'width': w or 256,
            'height': h or 256,
            'colors': colors,
            'planes': planes,
            'bpp': bpp,
            'size': size,
            'data': data[data_off:data_off + size],
        })
    return images


def pe_info(data):
    e_lfanew = struct.unpack_from('<I', data, 0x3C)[0]
    if data[e_lfanew:e_lfanew + 4] != b'PE\0\0':
        raise SystemExit('not a PE file')
    coff = e_lfanew + 4
    nsec = struct.unpack_from('<H', data, coff + 2)[0]
    optsize = struct.unpack_from('<H', data, coff + 16)[0]
    opt = coff + 20
    magic = struct.unpack_from('<H', data, opt)[0]
    ddoff = opt + (96 if magic == 0x10B else 112)
    res_rva, res_size = struct.unpack_from('<II', data, ddoff + 2 * 8)
    if res_rva == 0:
        raise SystemExit('the executable has no resource directory')
    sections = []
    sec_off = opt + optsize
    for i in range(nsec):
        off = sec_off + i * 40
        name = data[off:off + 8].rstrip(b'\0').decode('latin-1')
        vsize, vaddr, rawsize, rawptr = struct.unpack_from('<IIII', data, off + 8)
        sections.append({'name': name, 'vsize': vsize, 'vaddr': vaddr,
                         'rawsize': rawsize, 'rawptr': rawptr, 'hdr': off})
    return {'ddoff': ddoff, 'res_rva': res_rva, 'res_size': res_size, 'sections': sections}


def rva_to_off(info, rva):
    for s in info['sections']:
        if s['vaddr'] <= rva < s['vaddr'] + max(s['vsize'], s['rawsize']):
            return s['rawptr'] + (rva - s['vaddr'])
    raise SystemExit('RVA 0x%x is outside every section' % rva)


def read_resource_tree(data, info):
    """Return {(type_id, name_id, lang_id): {'off': file offset of the data,
    'size': size, 'entry_off': file offset of the IMAGE_RESOURCE_DATA_ENTRY}}."""
    base_off = rva_to_off(info, info['res_rva'])
    leaves = {}

    def walk(dir_off, level, keys):
        _c, _t, _ma, _mi, named, ids = struct.unpack_from('<IIHHHH', data, base_off + dir_off)
        entry_off = base_off + dir_off + 16
        for i in range(named + ids):
            name_field, offset_field = struct.unpack_from('<II', data, entry_off + i * 8)
            if name_field & 0x80000000:
                key = ('str', name_field & 0x7FFFFFFF)
            else:
                key = name_field
            if offset_field & 0x80000000:
                walk(offset_field & 0x7FFFFFFF, level + 1, keys + [key])
            else:
                d_rva, d_size, _cp, _res = struct.unpack_from('<IIII', data, base_off + offset_field)
                leaves[tuple(keys + [key])] = {
                    'off': rva_to_off(info, d_rva),
                    'size': d_size,
                    'entry_off': base_off + offset_field,
                }

    walk(0, 0, [])
    return leaves


def main():
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    exe_path, ico_path = sys.argv[1], sys.argv[2]
    only_list = '--list' in sys.argv[3:]

    data = bytearray(open(exe_path, 'rb').read())
    info = pe_info(data)
    leaves = read_resource_tree(data, info)

    icons = sorted((k, v) for k, v in leaves.items() if k[0] == 3)
    groups = [(k, v) for k, v in leaves.items() if k[0] == 14]
    print('RT_ICON slots: %d' % len(icons))
    for key, leaf in icons:
        print('  type=%s name=%s lang=%s size=%d' % (key[0], key[1], key[2], leaf['size']))
    print('RT_GROUP_ICON entries: %d' % len(groups))
    for key, leaf in groups:
        raw = data[leaf['off']:leaf['off'] + leaf['size']]
        _r, _t, count = struct.unpack_from('<HHH', raw, 0)
        print('  type=%s name=%s lang=%s count=%d size=%d' % (key[0], key[1], key[2], count, leaf['size']))
        for i in range(count):
            w, h, colors, res, planes, bpp, size, rid = struct.unpack_from('<BBBBHHIH', raw, 6 + i * 14)
            print('    icon id=%d %dx%d %dbpp bytes=%d' % (rid, w or 256, h or 256, bpp, size))

    if only_list:
        return 0

    images = read_ico(ico_path)
    print('ico images: %s' % ', '.join('%dx%d' % (im['width'], im['height']) for im in images))

    if len(groups) != 1:
        raise SystemExit('expected exactly one RT_GROUP_ICON, found %d' % len(groups))

    by_size = {}
    for image in images:
        by_size.setdefault((image['width'], image['height']), image)

    group_key, group_leaf = groups[0]
    group_raw = bytearray(data[group_leaf['off']:group_leaf['off'] + group_leaf['size']])
    _r, _t, group_count = struct.unpack_from('<HHH', group_raw, 0)
    slot_size = {}
    for i in range(group_count):
        w, h, _colors, _res, _planes, _bpp, _size, rid = struct.unpack_from('<BBBBHHIH', group_raw, 6 + i * 14)
        slot_size[rid] = (w or 256, h or 256)
    if group_count != len(icons):
        raise SystemExit('the icon group lists %d icons but the executable has %d slots'
                         % (group_count, len(icons)))

    slots = {}
    replaced = 0
    for key, leaf in icons:
        image = by_size.get(slot_size.get(key[1], (0, 0)))
        if image is None:
            raise SystemExit('no image in the .ico matches the %dx%d slot (name %s)'
                             % (slot_size.get(key[1], (0, 0)) + (key[1],)))
        if len(image['data']) > leaf['size']:
            raise SystemExit('icon %dx%d needs %d bytes but the slot for name %s holds %d; '
                             're-encode the .ico smaller'
                             % (image['width'], image['height'], len(image['data']),
                                key[1], leaf['size']))
        data[leaf['off']:leaf['off'] + leaf['size']] = image['data'] + b'\0' * (leaf['size'] - len(image['data']))
        struct.pack_into('<I', data, leaf['entry_off'] + 4, len(image['data']))
        slots[key[1]] = (image, leaf['size'])
        replaced += 1

    # keep the group entry in step: same ids, new byte counts and dimensions
    for i in range(group_count):
        off = 6 + i * 14
        w, h, colors, res, planes, bpp, size, rid = struct.unpack_from('<BBBBHHIH', group_raw, off)
        if rid not in slots:
            raise SystemExit('the icon group references id %d which has no slot' % rid)
        image, _cap = slots[rid]
        struct.pack_into('<BBBBHHIH', group_raw, off,
                         image['width'] % 256, image['height'] % 256, image['colors'],
                         res, image['planes'] or 1, image['bpp'], len(image['data']), rid)
    data[group_leaf['off']:group_leaf['off'] + group_leaf['size']] = group_raw

    open(exe_path, 'wb').write(bytes(data))
    print('patched %s: %d icons replaced' % (exe_path, replaced))
    return 0


if __name__ == '__main__':
    sys.exit(main())
