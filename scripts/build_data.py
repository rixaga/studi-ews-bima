#!/usr/bin/env python3
"""Bangun data dasbor Studi EWS Kota Bima dari berkas di data/sumber/.

Masukan
- data/sumber/peralatan_terpasang.csv: peralatan yang sudah terpasang, disalin dari tabel "Resume Finalisasi Survey"
  (koordinat teks DMS, WGS84).
- data/sumber/kel_52_72_cahyadsn.geojson: 41 poligon kelurahan Kota Bima, dibuat dari
  SQL cahyadsn/wilayah_boundaries (MIT) dengan scripts/kelurahan_cahyadsn.py.
- data/penduduk_kelurahan.csv: jumlah penduduk per kelurahan. Kolom `penduduk` boleh kosong;
  selama kosong, cakupan penduduk tidak dihitung dan dasbor menulis "belum ada data".

Keluaran (public/data/)
- titik.geojson, sirine_buffer_1km.geojson, cakupan_sirine.json,
  wilayah/kota.geojson, wilayah/kecamatan.geojson, wilayah/kelurahan.geojson, QA.md (di data/).

Metode cakupan: radius 1 km dibuat di UTM zona 50S (EPSG:32750). Penduduk kelurahan
dianggap tersebar rata di poligonnya, jadi penduduk tercover = penduduk x (luas irisan /
luas kelurahan). Total gabungan memakai union radius agar tidak dihitung dua kali.
Ini pendekatan luas, bukan pembobotan InaRISK seperti studi Sumut. Poligon kelurahan
pesisir sumber ini ikut menutup sebagian Teluk Bima, jadi luas irisan bukan luas daratan murni.
"""

from __future__ import annotations

import csv
import json
import re
import warnings
from pathlib import Path

from pyproj import Transformer
from shapely.geometry import Point, mapping, shape
from shapely.ops import transform, unary_union

ROOT = Path(__file__).resolve().parents[1]
SUMBER = ROOT / "data" / "sumber"
OUT = ROOT / "public" / "data"
PENDUDUK = ROOT / "data" / "penduduk_kelurahan.csv"
RADIUS_M = 1000
KECAMATAN = {"01": "Rasanae Barat", "02": "Rasanae Timur", "03": "Asakota", "04": "Raba", "05": "Mpunda"}
warnings.filterwarnings("ignore", category=DeprecationWarning)

ke_utm = Transformer.from_crs("EPSG:4326", "EPSG:32750", always_xy=True).transform
ke_wgs = Transformer.from_crs("EPSG:32750", "EPSG:4326", always_xy=True).transform

DMS = re.compile(r"(\d+)\s*°\s*(\d+)\s*['’]\s*([\d.]+)\s*[\"”]?\s*([NSEW])")


def dms_ke_desimal(teks: str) -> tuple[float, float]:
    bagian = DMS.findall(teks)
    if len(bagian) != 2:
        raise ValueError(f"koordinat tidak terbaca: {teks!r}")
    nilai: dict[str, float] = {}
    for d, m, s, h in bagian:
        angka = int(d) + int(m) / 60 + float(s) / 3600
        if h in "SW":
            angka = -angka
        nilai["lat" if h in "NS" else "lon"] = round(angka, 7)
    return nilai["lon"], nilai["lat"]


def rapikan_nama(teks: str) -> str:
    # Sumber menulis "NaE", "SaraE", "PenanaE"; huruf E kapital di akhir dikecilkan.
    return re.sub(r"(?<=[a-z])E\b", "e", re.sub(r"\s+", " ", teks.strip()))


def simpan(path: Path, data: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def bulat(geom, digit: int = 6):
    return json.loads(json.dumps(mapping(geom)), parse_float=lambda x: round(float(x), digit))


def main() -> int:
    # --- wilayah ---
    kel_mentah = json.loads((SUMBER / "kel_52_72_cahyadsn.geojson").read_text())["features"]
    kelurahan = []
    for f in kel_mentah:
        p = f["properties"]
        kelurahan.append({
            "kode": p["kode"],
            "kelurahan": rapikan_nama(p["nama"]),
            "kecamatan": KECAMATAN[p["kode"].split(".")[2]],
            "geom": shape(f["geometry"]).buffer(0),
        })
    kelurahan.sort(key=lambda k: k["kode"])
    for k in kelurahan:
        k["geom_utm"] = transform(ke_utm, k["geom"])
        k["luas_km2"] = k["geom_utm"].area / 1e6

    kec_nama = sorted({k["kecamatan"] for k in kelurahan})
    kecamatan = [
        {"kecamatan": n, "geom": unary_union([k["geom"] for k in kelurahan if k["kecamatan"] == n])}
        for n in kec_nama
    ]
    # Batas kota = gabungan kelurahan, supaya tepinya berimpit dengan kelurahan/kecamatan.
    kota = unary_union([k["geom"] for k in kecamatan]).buffer(0)

    # --- penduduk ---
    if not PENDUDUK.exists():
        with PENDUDUK.open("w", newline="", encoding="utf-8") as fh:
            w = csv.writer(fh)
            w.writerow(["kode", "kecamatan", "kelurahan", "penduduk", "sumber"])
            for k in kelurahan:
                w.writerow([k["kode"], k["kecamatan"], k["kelurahan"], "", ""])
    penduduk: dict[str, float] = {}
    sumber_penduduk = set()
    with PENDUDUK.open(encoding="utf-8") as fh:
        for baris in csv.DictReader(fh):
            if (baris.get("penduduk") or "").strip():
                penduduk[baris["kode"]] = float(baris["penduduk"].replace(".", "").replace(",", "."))
                if (baris.get("sumber") or "").strip():
                    sumber_penduduk.add(baris["sumber"].strip())
    ada_penduduk = len(penduduk) == len(kelurahan)

    # --- titik ---
    fitur = []
    catatan_qa = []
    with (SUMBER / "peralatan_terpasang.csv").open(encoding="utf-8") as fh:
        titik = list(csv.DictReader(fh))
    pusdalops = next(t for t in titik if t["jenis"] == "pengendali")
    pdl_utm = Point(*ke_utm(*dms_ke_desimal(pusdalops["koordinat"])))
    for t in titik:
        lon, lat = dms_ke_desimal(t["koordinat"])
        pt = Point(lon, lat)
        pt_utm = Point(*ke_utm(lon, lat))
        kel = next((k for k in kelurahan if k["geom"].contains(pt)), None)
        if kel is None:
            kel = min(kelurahan, key=lambda k: k["geom"].distance(pt))
            catatan_qa.append(f"{t['id']}: di luar poligon kelurahan; kelurahan terdekat {kel['kelurahan']}.")
        cek = ""
        if kel["kecamatan"].lower() != t["kecamatan"].lower():
            cek = f"Kecamatan pada tabel sumber {t['kecamatan']}, poligon {kel['kecamatan']}."
            catatan_qa.append(f"{t['id']}: {cek}")
        props = {
            "id": t["id"],
            "kelompok": t["kelompok"],
            "jenis": t["jenis"],
            "nama": t["nama"],
            "kecamatan": t["kecamatan"],
            "kelurahan_poligon": kel["kelurahan"],
            "kecamatan_poligon": kel["kecamatan"],
            "lokasi": t["lokasi"],
            "koordinat_dms": t["koordinat"],
            "lon": lon,
            "lat": lat,
            "jarak_pusdalops_km": round(pt_utm.distance(pdl_utm) / 1000, 2),
            "cek_wilayah": cek,
        }
        fitur.append({"type": "Feature", "id": t["id"], "properties": props,
                      "geometry": {"type": "Point", "coordinates": [lon, lat]}})

    # --- radius & cakupan sirine ---
    buffer_fitur = []
    cakupan = []
    lingkaran_utm = []
    for f in fitur:
        if f["properties"]["jenis"] != "sirine":
            continue
        c = Point(*ke_utm(*f["geometry"]["coordinates"])).buffer(RADIUS_M, quad_segs=32)
        lingkaran_utm.append(c)
        buffer_fitur.append({"type": "Feature", "properties": {"id": f["id"], "nama": f["properties"]["nama"]},
                             "geometry": bulat(transform(ke_wgs, c))})
        rinci = []
        total = 0.0
        for k in kelurahan:
            irisan = c.intersection(k["geom_utm"]).area
            if irisan <= 1:
                continue
            porsi = irisan / k["geom_utm"].area
            pend = penduduk.get(k["kode"])
            tercover = pend * porsi if pend is not None else None
            if tercover is not None:
                total += tercover
            rinci.append({"kode": k["kode"], "kelurahan": k["kelurahan"], "kecamatan": k["kecamatan"],
                          "luas_irisan_km2": round(irisan / 1e6, 3), "porsi_kelurahan": round(porsi, 4),
                          "penduduk_kelurahan": pend, "penduduk_tercover": tercover})
        rinci.sort(key=lambda r: -r["luas_irisan_km2"])
        darat = c.intersection(unary_union([k["geom_utm"] for k in kelurahan])).area
        cakupan.append({"id": f["id"], "nama": f["properties"]["nama"],
                        "luas_wilayah_km2": round(darat / 1e6, 3),
                        "penduduk_tercover": round(total, 1) if ada_penduduk else None,
                        "kelurahan": rinci})
        f["properties"]["jumlah_kelurahan_1km"] = len(rinci)
        f["properties"]["penduduk_tercover"] = round(total, 1) if ada_penduduk else None

    gabung = unary_union(lingkaran_utm)
    total_gabungan = None
    luas_gabungan = 0.0
    kel_tercakup = 0
    for k in kelurahan:
        irisan = gabung.intersection(k["geom_utm"]).area
        luas_gabungan += irisan
        if irisan > 1:
            kel_tercakup += 1
        if ada_penduduk:
            total_gabungan = (total_gabungan or 0) + penduduk[k["kode"]] * irisan / k["geom_utm"].area
    total_penduduk = sum(penduduk.values()) if ada_penduduk else None

    # --- tulis ---
    simpan(OUT / "titik.geojson", {"type": "FeatureCollection", "crs_catatan": "WGS84 (EPSG:4326), dari teks DMS tabel peralatan terpasang (Resume Finalisasi Survey).", "features": fitur})
    simpan(OUT / "sirine_buffer_1km.geojson", {"type": "FeatureCollection", "features": buffer_fitur})
    simpan(OUT / "cakupan_sirine.json", {
        "metode": "Radius 1 km di UTM 50S. Penduduk kelurahan dianggap rata di poligonnya (porsi luas). Total gabungan memakai union radius.",
        "ada_penduduk": ada_penduduk,
        "sumber_penduduk": sorted(sumber_penduduk),
        "total_gabungan": round(total_gabungan, 1) if total_gabungan is not None else None,
        "total_penduduk_kota": total_penduduk,
        "luas_gabungan_km2": round(luas_gabungan / 1e6, 3),
        "kelurahan_tercakup": kel_tercakup,
        "jumlah_kelurahan": len(kelurahan),
        "sirine": cakupan,
    })
    simpan(OUT / "wilayah" / "kelurahan.geojson", {"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": {"kode": k["kode"], "kelurahan": k["kelurahan"], "kecamatan": k["kecamatan"],
                                           "luas_km2": round(k["luas_km2"], 3), "penduduk": penduduk.get(k["kode"])},
         "geometry": bulat(k["geom"])} for k in kelurahan]})
    simpan(OUT / "wilayah" / "kecamatan.geojson", {"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": {"kecamatan": k["kecamatan"]}, "geometry": bulat(k["geom"])} for k in kecamatan]})
    simpan(OUT / "wilayah" / "kota.geojson", {"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": {"nama": "Kota Bima"}, "geometry": bulat(kota)}]})

    jumlah = {j: sum(1 for f in fitur if f["properties"]["jenis"] == j) for j in ("pengendali", "sirine", "sensor", "penguat")}
    qa = ["# QA data Kota Bima", "",
          f"- Titik: {len(fitur)} ({', '.join(f'{k} {v}' for k, v in jumlah.items())}).",
          f"- Kelurahan: {len(kelurahan)} pada {len(kecamatan)} kecamatan ({', '.join(kec_nama)}).",
          f"- Penduduk kelurahan terisi: {len(penduduk)} dari {len(kelurahan)}.",
          f"- Radius sirine 1 km: {kel_tercakup} kelurahan tersentuh, luas gabungan di dalam poligon kelurahan {luas_gabungan / 1e6:.2f} km².",
          "", "## Catatan titik", ""]
    qa += [f"- {c}" for c in catatan_qa] or ["- Semua titik berada di kecamatan yang sama dengan tabel sumber."]
    (ROOT / "data" / "QA.md").write_text("\n".join(qa) + "\n", encoding="utf-8")
    print("\n".join(qa))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
