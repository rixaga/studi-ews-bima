#!/usr/bin/env python3
"""Lapisan banjir 2016 dan perkiraan jalur aliran sensor TMA Kota Bima.

Keluaran (public/data/):
- genangan_2016.geojson: poligon genangan banjir Desember 2016 (shapefile Inundasi2016,
  UTM 50S) diubah ke WGS84. GRIDCODE 1/2/3 dibaca sebagai kedalaman < 25 cm, 25–75 cm,
  > 75 cm. Pembacaan ini disimpulkan dari legenda peta JPEG dan luas tiap kelas; belum
  dikonfirmasi oleh pembuat data.
- sungai_peta_2016.geojson: garis sungai yang diambil dari warna biru peta JPEG
  "Inundasi 2106.jpeg". Gambar ditempatkan ke UTM dengan mencocokkan piksel genangan
  merah ke poligon GRIDCODE 3 (IoU sekitar 0,53). Di pusat kota garis sungai tertutup
  warna genangan sehingga tidak ikut.
- jalur_aliran_perkiraan.geojson: dari tiap sensor TMA, jalur terpendek di dalam genangan
  2016 (ditambah garis sungai) sampai tepi barat genangan di Teluk Bima. Ini perkiraan
  dari pola genangan, bukan model hidrologi berbasis DEM.

Jalankan: python scripts/aliran_2016.py "/path/ke/Inundasi 2106.jpeg"
Tanpa argumen, garis sungai yang sudah ada di public/data dipakai ulang.
"""
from __future__ import annotations

import heapq
import json
import sys
import warnings
from pathlib import Path

import numpy as np
import shapefile
from PIL import Image, ImageDraw
from pyproj import Transformer
from shapely.geometry import LineString, Point, mapping, shape
from shapely.ops import transform

warnings.filterwarnings("ignore")
ROOT = Path(__file__).resolve().parents[1]
SHP = ROOT / "data" / "sumber" / "genangan_2016" / "Inundasi2016"
OUT = ROOT / "public" / "data"
KELAS = {1: "< 25 cm", 2: "25–75 cm", 3: "> 75 cm"}
# Penempatan gambar peta ke UTM 50S (hasil pencocokan): px = (E - X0E) * S ; py = (Y0N - N) * S
S, X0E, Y0N = 0.47292947, 683916.904, 9078064.673

ke_wgs = Transformer.from_crs("EPSG:32750", "EPSG:4326", always_xy=True).transform
ke_utm = Transformer.from_crs("EPSG:4326", "EPSG:32750", always_xy=True).transform


def bulat(geom, d=6):
    return json.loads(json.dumps(mapping(geom)), parse_float=lambda x: round(float(x), d))


def simpan(nama: str, fitur: list) -> None:
    (OUT / nama).write_text(json.dumps({"type": "FeatureCollection", "features": fitur}, ensure_ascii=False) + "\n", encoding="utf-8")


def genangan() -> list:
    r = shapefile.Reader(str(SHP))
    fitur = []
    for sh, rec in zip(r.shapes(), r.records()):
        g = shape(sh.__geo_interface__).buffer(0)
        kode = int(rec["GRIDCODE"])
        fitur.append({"type": "Feature", "properties": {"kelas": kode, "kedalaman": KELAS[kode], "luas_ha": round(g.area / 1e4, 2)},
                      "geometry": bulat(transform(ke_wgs, g).simplify(0.00002))})
    fitur.sort(key=lambda f: f["properties"]["kelas"])
    return fitur


def sungai_dari_peta(jpeg: Path) -> list:
    from skimage.morphology import closing, disk, remove_small_objects, skeletonize

    Image.MAX_IMAGE_PIXELS = None
    im = np.asarray(Image.open(jpeg).convert("RGB")).astype(np.int16)
    r, g, b = im[..., 0], im[..., 1], im[..., 2]
    biru = (b > 140) & (r < 90) & (g < 130) & (b - r > 80)
    biru[:, int((710000 - X0E) * S):] = False  # buang legenda
    f = 2
    bk = remove_small_objects(closing(biru[::f, ::f], disk(3)), 200)
    sk = skeletonize(bk)
    ys, xs = np.nonzero(sk)
    simpul = {(y, x) for y, x in zip(ys, xs)}
    tetangga = lambda y, x: [(y + dy, x + dx) for dy in (-1, 0, 1) for dx in (-1, 0, 1) if (dy or dx) and (y + dy, x + dx) in simpul]
    derajat = {p: len(tetangga(*p)) for p in simpul}
    dilalui = set()
    garis = []
    awal = [p for p, d in derajat.items() if d != 2] or list(simpul)[:1]
    for p0 in awal:
        for q in tetangga(*p0):
            if (p0, q) in dilalui:
                continue
            jalur = [p0, q]
            dilalui.add((p0, q)); dilalui.add((q, p0))
            while derajat[jalur[-1]] == 2:
                lanjut = [n for n in tetangga(*jalur[-1]) if n != jalur[-2]]
                if not lanjut or (jalur[-1], lanjut[0]) in dilalui:
                    break
                dilalui.add((jalur[-1], lanjut[0])); dilalui.add((lanjut[0], jalur[-1]))
                jalur.append(lanjut[0])
            if len(jalur) >= 6:
                utm = [(X0E + x * f / S, Y0N - y * f / S) for y, x in jalur]
                garis.append(LineString(utm).simplify(8))
    fitur = []
    for ln in garis:
        if ln.length < 120:
            continue
        fitur.append({"type": "Feature", "properties": {"panjang_m": round(ln.length)}, "geometry": bulat(transform(ke_wgs, ln))})
    return fitur


def jalur_aliran(genangan_fitur: list, sungai_fitur: list) -> list:
    R, X0, Y1 = 15.0, 686000, 9072000
    W, H = int(20000 / R), int(17000 / R)
    img = Image.new("L", (W, H), 0)
    d = ImageDraw.Draw(img)
    for f in genangan_fitur:
        g = transform(ke_utm, shape(f["geometry"]))
        for poly in getattr(g, "geoms", [g]):
            d.polygon([((x - X0) / R, (Y1 - y) / R) for x, y in poly.exterior.coords], fill=1)
    for f in sungai_fitur:
        ln = transform(ke_utm, shape(f["geometry"]))
        d.line([((x - X0) / R, (Y1 - y) / R) for x, y in ln.coords], fill=1, width=4)
    m = np.asarray(img) > 0
    batas = int((689300 - X0) / R)
    target = np.zeros_like(m)
    target[:, :batas] = m[:, :batas]

    titik = {f["properties"]["id"]: f["properties"] for f in json.loads((OUT / "titik.geojson").read_text())["features"]}
    kel = [(k["properties"]["kelurahan"], k["properties"]["kecamatan"], shape(k["geometry"]))
           for k in json.loads((OUT / "wilayah" / "kelurahan.geojson").read_text())["features"]]
    nb = [(-1, 0, 1), (1, 0, 1), (0, -1, 1), (0, 1, 1), (-1, -1, 1.414), (-1, 1, 1.414), (1, -1, 1.414), (1, 1, 1.414)]
    ys_m, xs_m = np.nonzero(m)
    fitur = []
    for sid in sorted(k for k, v in titik.items() if v["jenis"] == "sensor"):
        x, y = ke_utm(titik[sid]["lon"], titik[sid]["lat"])
        c0, r0 = int((x - X0) / R), int((Y1 - y) / R)
        k = int(np.argmin((ys_m - r0) ** 2 + (xs_m - c0) ** 2))
        r0, c0 = int(ys_m[k]), int(xs_m[k])
        dist = np.full(m.shape, np.inf)
        prev = np.full(m.shape, -1, dtype=np.int64)
        dist[r0, c0] = 0
        h = [(0.0, r0, c0)]
        akhir = None
        while h:
            dd, r, c = heapq.heappop(h)
            if dd > dist[r, c]:
                continue
            if target[r, c]:
                akhir = (r, c)
                break
            for dr, dc, w in nb:
                rr, cc = r + dr, c + dc
                if 0 <= rr < H and 0 <= cc < W and m[rr, cc] and dd + w < dist[rr, cc]:
                    dist[rr, cc] = dd + w
                    prev[rr, cc] = r * W + c
                    heapq.heappush(h, (dd + w, rr, cc))
        pts = []
        cur = akhir
        while cur is not None:
            r, c = cur
            pts.append((X0 + c * R + R / 2, Y1 - r * R - R / 2))
            pv = prev[r, c]
            cur = None if pv < 0 else divmod(int(pv), W)
        ln = LineString([(x, y)] + pts[::-1]).simplify(20)
        lewat: list[str] = []
        for px, py in ln.segmentize(30).coords:
            pt = Point(ke_wgs(px, py))
            for n, kc, g in kel:
                if g.contains(pt) and n not in lewat:
                    lewat.append(n)
        sirene = sorted(((round(ln.distance(Point(ke_utm(v["lon"], v["lat"])))), v["nama"])
                         for v in titik.values() if v["jenis"] == "sirine"))
        dekat = [f"{n} (±{dd} m)" for dd, n in sirene if dd <= 700]
        fitur.append({"type": "Feature", "properties": {
            "id": sid, "sensor": titik[sid]["nama"], "panjang_km": round(ln.length / 1000, 1),
            "kelurahan_dilalui": " → ".join(lewat), "sirene_dekat": ", ".join(dekat) or "-",
            "catatan": "Perkiraan: jalur terpendek di dalam genangan 2016 sampai Teluk Bima, bukan model DEM."},
            "geometry": bulat(transform(ke_wgs, ln))})
        print(sid, fitur[-1]["properties"]["kelurahan_dilalui"], "|", fitur[-1]["properties"]["sirene_dekat"])
    return fitur


def main() -> int:
    g = genangan()
    simpan("genangan_2016.geojson", g)
    if len(sys.argv) > 1:
        s = sungai_dari_peta(Path(sys.argv[1]))
        simpan("sungai_peta_2016.geojson", s)
    else:
        s = json.loads((OUT / "sungai_peta_2016.geojson").read_text())["features"]
    j = jalur_aliran(g, s)
    simpan("jalur_aliran_perkiraan.geojson", j)
    print(f"genangan {len(g)} poligon, sungai {len(s)} garis, jalur {len(j)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
