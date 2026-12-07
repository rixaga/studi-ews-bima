#!/usr/bin/env python3
"""Ubah SQL cahyadsn/wilayah_boundaries (kel 52.72, lisensi MIT) menjadi GeoJSON.

Kolom path berisi cincin poligon dengan urutan [lintang, bujur]; di sini dibalik ke
[bujur, lintang]. Kedalaman 3 = satu poligon (daftar cincin), kedalaman 4 = multipoligon.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SQL = ROOT / "data" / "sumber" / "wilayah_boundaries_kel_52.72.sql"
OUT = ROOT / "data" / "sumber" / "kel_52_72_cahyadsn.geojson"
BARIS = re.compile(r"\('(52\.72\.\d\d\.\d{4})','((?:[^']|'')*)',(-?[\d.]+),(-?[\d.]+),'(\[.*?\])'\)", re.S)


def kedalaman(x) -> int:
    d = 0
    while isinstance(x, list):
        d += 1
        x = x[0]
    return d


def balik(cincin):
    return [[p[1], p[0]] for p in cincin]


def main() -> None:
    teks = SQL.read_text(encoding="utf-8")
    fitur = []
    for kode, nama, lat, lng, path in BARIS.findall(teks):
        data = json.loads(path)
        if kedalaman(data) == 3:
            geom = {"type": "Polygon", "coordinates": [balik(c) for c in data]}
        else:
            geom = {"type": "MultiPolygon", "coordinates": [[balik(c) for c in poli] for poli in data]}
        fitur.append({"type": "Feature", "properties": {"kode": kode, "nama": nama.replace("''", "'")}, "geometry": geom})
    OUT.write_text(json.dumps({"type": "FeatureCollection", "features": fitur}), encoding="utf-8")
    print(len(fitur), "kelurahan ->", OUT.relative_to(ROOT))


if __name__ == "__main__":
    main()
