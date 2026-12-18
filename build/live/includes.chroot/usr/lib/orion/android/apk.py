#!/usr/bin/env python3
"""Read an APK's own manifest and resources: its package, its name, and its icon.

Why this exists rather than a call to aapt: the image does not carry an Android build
toolchain, and it should not grow one so that a launcher tile can have a picture on it. An APK
is a zip with two readable tables in it - a compiled manifest and a resource table - and both
are plain binary formats with a documented layout. Reading them here means an installed app
arrives with the name and the icon its own developer gave it, which is the difference between
a tile that belongs on the desktop and a tile with a generic robot on it.

Nothing in this file executes anything from the APK. It reads bytes and writes one PNG.

    python3 apk.py FILE.apk            # print what it found
    python3 apk.py FILE.apk --icon OUT.png
"""
import struct
import sys
import zipfile

# chunk types
RES_TABLE = 0x0002
RES_STRING_POOL = 0x0001
RES_TABLE_PACKAGE = 0x0200
RES_TABLE_TYPE = 0x0201
RES_XML = 0x0003
RES_XML_START_ELEMENT = 0x0102

# Res_value data types
TYPE_REFERENCE = 0x01
TYPE_STRING = 0x03


def _pool(data, off):
    """(strings, end) for a ResStringPool chunk at off."""
    hsize = struct.unpack_from("<H", data, off + 2)[0]
    size = struct.unpack_from("<I", data, off + 4)[0]
    count = struct.unpack_from("<I", data, off + 8)[0]
    flags = struct.unpack_from("<I", data, off + 16)[0]
    strings_start = struct.unpack_from("<I", data, off + 20)[0]
    utf8 = bool(flags & 0x100)
    base = off + strings_start
    out = []
    for i in range(count):
        try:
            p = base + struct.unpack_from("<I", data, off + hsize + i * 4)[0]
            if utf8:
                # two lengths, not one: characters, then bytes, each 1 or 2 bytes wide. Reading
                # only the first made every path start one byte early and end one byte short
                # ("#res/...ic_launcher.pn"), which is how an icon that exists came back missing.
                n = data[p]
                p += 1
                if n & 0x80:
                    p += 1
                m = data[p]
                p += 1
                if m & 0x80:
                    m = ((m & 0x7F) << 8) | data[p]
                    p += 1
                out.append(data[p:p + m].decode("utf-8", "replace"))
            else:
                n = struct.unpack_from("<H", data, p)[0]
                p += 2
                if n & 0x8000:
                    n = ((n & 0x7FFF) << 16) | struct.unpack_from("<H", data, p)[0]
                    p += 2
                out.append(data[p:p + n * 2].decode("utf-16-le", "replace"))
        except Exception:
            out.append("")
    return out, off + size


def _chunks(data, start, end):
    off = start
    while off + 8 <= end:
        ctype, hsize, csize = struct.unpack_from("<HHI", data, off)
        if csize < 8 or off + csize > end:
            break
        yield ctype, off, hsize, csize
        off += csize


def manifest(data):
    """{element name: {attribute name: (dataType, data)}} plus the string pools it used."""
    if struct.unpack_from("<H", data, 0)[0] != RES_XML:
        raise ValueError("not a compiled AndroidManifest.xml")
    strings = []
    elements = {}
    for ctype, off, hsize, csize in _chunks(data, struct.unpack_from("<H", data, 2)[0], len(data)):
        if ctype == RES_STRING_POOL:
            strings, _ = _pool(data, off)
        elif ctype == RES_XML_START_ELEMENT:
            name_idx = struct.unpack_from("<I", data, off + 20)[0]
            name = strings[name_idx] if name_idx < len(strings) else ""
            attr_start, attr_size, attr_count = struct.unpack_from("<HHH", data, off + 24)
            attrs = {}
            base = off + 16 + attr_start
            for i in range(attr_count):
                a = base + i * attr_size
                if a + 20 > off + csize:
                    break
                an = struct.unpack_from("<I", data, a + 4)[0]
                raw = struct.unpack_from("<I", data, a + 8)[0]
                dtype = data[a + 15]
                adata = struct.unpack_from("<I", data, a + 16)[0]
                key = strings[an] if an < len(strings) else ""
                if raw != 0xFFFFFFFF and raw < len(strings):
                    attrs[key] = (dtype, adata, strings[raw])
                else:
                    attrs[key] = (dtype, adata, None)
            if name and name not in elements:
                elements[name] = attrs
    return elements, strings


class Resources:
    """Just enough of resources.arsc: resolve a resource id to a file inside the APK, or to a string."""

    def __init__(self, data):
        self.data = data
        self.global_strings = []
        self.packages = {}      # id -> (type_names, key_names, [(type_id, config, entries_off, offsets)])
        self._parse()

    def _parse(self):
        data = self.data
        if struct.unpack_from("<H", data, 0)[0] != RES_TABLE:
            raise ValueError("not a resource table")
        # the table's own header is 12 bytes (chunk header + packageCount), not 8: reading from 8
        # made every chunk after it land four bytes off, and the first version of this found no
        # packages at all and reported every APK as having no icon.
        for ctype, off, hsize, csize in _chunks(data, struct.unpack_from("<H", data, 2)[0], len(data)):
            if ctype == RES_STRING_POOL:
                self.global_strings, _ = _pool(data, off)
            elif ctype == RES_TABLE_PACKAGE:
                self._parse_package(off, csize)

    def _parse_package(self, off, csize):
        data = self.data
        pkg_id = struct.unpack_from("<I", data, off + 8)[0]
        type_strings_off = struct.unpack_from("<I", data, off + 268)[0]
        key_strings_off = struct.unpack_from("<I", data, off + 276)[0]
        type_names = []
        key_names = []
        if type_strings_off:
            type_names, _ = _pool(data, off + type_strings_off)
        if key_strings_off:
            key_names, _ = _pool(data, off + key_strings_off)
        types = []
        # the package's own chunks start after its header
        phsize = struct.unpack_from("<H", data, off + 2)[0]
        for ctype, coff, chsize, ccsize in _chunks(data, off + phsize, off + csize):
            if ctype != RES_TABLE_TYPE:
                continue
            type_id = data[coff + 8]
            entry_count = struct.unpack_from("<I", data, coff + 12)[0]
            entries_start = struct.unpack_from("<I", data, coff + 16)[0]
            cfg_size = struct.unpack_from("<I", data, coff + 20)[0]
            config = data[coff + 20:coff + 20 + cfg_size]
            offsets_at = coff + 20 + cfg_size
            offsets = []
            for i in range(entry_count):
                try:
                    offsets.append(struct.unpack_from("<I", data, offsets_at + i * 4)[0])
                except struct.error:
                    offsets.append(0xFFFFFFFF)
            types.append((type_id, config, coff + entries_start, offsets))
        self.packages[pkg_id] = (type_names, key_names, types)

    @staticmethod
    def _density(config):
        # ResTable_config: size, imsi, locale, then screenType{orientation, touchscreen, density}
        if len(config) >= 16:
            return struct.unpack_from("<H", config, 14)[0]
        return 0

    def _entry_value(self, pkg_id, type_id, entry, config_wanted=None):
        """(dataType, data, config) for the best match, or None."""
        pkg = self.packages.get(pkg_id)
        if not pkg:
            return None
        best = None
        for tid, config, entries_off, offsets in pkg[2]:
            if tid != type_id or entry >= len(offsets):
                continue
            rel = offsets[entry]
            if rel == 0xFFFFFFFF:
                continue
            e = entries_off + rel
            try:
                esize, eflags, ekey = struct.unpack_from("<HHI", self.data, e)
            except struct.error:
                continue
            if eflags & 0x0001:      # complex (a bag, e.g. an adaptive icon's layers)
                continue
            v = e + esize
            dtype = self.data[v + 3]
            vdata = struct.unpack_from("<I", self.data, v + 4)[0]
            score = 0
            if config_wanted == "icon":
                score = self._density(config)
            cand = (score, dtype, vdata, config)
            if best is None or cand[0] > best[0]:
                best = cand
        if best is None:
            return None
        return best[1], best[2], best[3]

    def file_for(self, res_id):
        """The zip path a resource id points at, or None."""
        pkg_id = (res_id >> 24) & 0xFF
        type_id = (res_id >> 16) & 0xFF
        entry = res_id & 0xFFFF
        got = self._entry_value(pkg_id, type_id, entry, config_wanted="icon")
        if not got:
            return None
        dtype, vdata, _cfg = got
        if dtype == TYPE_STRING and vdata < len(self.global_strings):
            return self.global_strings[vdata]
        return None

    def string_for(self, res_id):
        pkg_id = (res_id >> 24) & 0xFF
        type_id = (res_id >> 16) & 0xFF
        entry = res_id & 0xFFFF
        got = self._entry_value(pkg_id, type_id, entry)
        if not got:
            return None
        dtype, vdata, _cfg = got
        if dtype == TYPE_STRING and vdata < len(self.global_strings):
            return self.global_strings[vdata]
        return None


def read(apk_path):
    """{'package':..., 'label':..., 'icon': zip path or None} for an APK on disk."""
    with zipfile.ZipFile(apk_path) as z:
        names = set(z.namelist())
        if "AndroidManifest.xml" not in names:
            raise ValueError("no AndroidManifest.xml: not an APK")
        elements, _strings = manifest(z.read("AndroidManifest.xml"))
        app = elements.get("application", {})
        package = None
        res = None
        if "resources.arsc" in names:
            try:
                res = Resources(z.read("resources.arsc"))
            except Exception:
                res = None
        # the package name is an attribute of <manifest>
        man = elements.get("manifest", {})
        if "package" in man and man["package"][2]:
            package = man["package"][2]
        label = None
        icon = None
        if app:
            if "label" in app:
                dtype, data, raw = app["label"]
                if raw:
                    label = raw
                elif dtype == TYPE_REFERENCE and res is not None:
                    label = res.string_for(data)
            if "icon" in app:
                dtype, data, raw = app["icon"]
                if dtype == TYPE_REFERENCE and res is not None:
                    icon = res.file_for(data)
                elif raw:
                    icon = raw.lstrip("@/")
        return {"package": package, "label": label, "icon": icon}


def extract_icon(apk_path, out_png):
    """Write the app's own icon to out_png. Returns (ok, detail).

    An icon that is XML (an adaptive icon, which draws from layers rather than being a picture)
    is reported as such rather than written out as a broken image: the caller can fall back to
    the generic mark, and the message says why.
    """
    info = read(apk_path)
    path = info.get("icon")
    if not path:
        return False, "the APK declares no icon"
    if path.lower().endswith(".xml"):
        return False, "the icon is an adaptive icon (%s), which is drawn from layers, not a picture" % path
    try:
        with zipfile.ZipFile(apk_path) as z:
            blob = z.read(path)
    except KeyError:
        return False, "the icon points at %s, which is not in the APK" % path
    except Exception as exc:
        return False, "the icon could not be read: %s" % exc
    if not blob.startswith(b"\x89PNG\r\n\x1a\n"):
        return False, "the icon %s is not a PNG (webp and xml icons are not converted here)" % path
    with open(out_png, "wb") as fh:
        fh.write(blob)
    return True, "%s (%d bytes)" % (path, len(blob))


def main(argv):
    if len(argv) < 2:
        print("usage: apk.py FILE.apk [--icon OUT.png]", file=sys.stderr)
        return 2
    info = read(argv[1])
    print("package: %s" % (info.get("package") or "unknown"))
    print("label:   %s" % (info.get("label") or "none"))
    print("icon:    %s" % (info.get("icon") or "none"))
    if "--icon" in argv:
        out = argv[argv.index("--icon") + 1]
        ok, detail = extract_icon(argv[1], out)
        print("extract: %s %s" % ("ok" if ok else "no", detail))
        return 0 if ok else 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
