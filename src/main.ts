import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import "./styles.css";
import "./bima.css";

type Jenis = "pengendali" | "sirine" | "sensor" | "penguat";

type TitikProps = {
  id: string;
  kelompok: string;
  jenis: Jenis;
  nama: string;
  kecamatan: string;
  kelurahan_poligon: string;
  kecamatan_poligon: string;
  lokasi: string;
  koordinat_dms: string;
  lon: number;
  lat: number;
  jarak_pusdalops_km: number;
  cek_wilayah: string;
  jumlah_kelurahan_1km?: number;
  penduduk_tercover?: number | null;
};


type Cakupan = {
  ada_penduduk: boolean;
  sumber_penduduk: string[];
  total_gabungan: number | null;
  total_penduduk_kota: number | null;
  luas_gabungan_km2: number;
  kelurahan_tercakup: number;
  jumlah_kelurahan: number;
  metode: string;
  sirine: {
    id: string;
    nama: string;
    luas_wilayah_km2: number;
    penduduk_tercover: number | null;
    kelurahan: { kelurahan: string; kecamatan: string; porsi_kelurahan: number; luas_irisan_km2: number; penduduk_tercover: number | null }[];
  }[];
};

const LABEL_JENIS: Record<Jenis, string> = {
  pengendali: "Unit pengendali",
  sirine: "Sirene",
  sensor: "Sensor TMA",
  penguat: "Penguat komunikasi",
};
const URUT_JENIS: Jenis[] = ["pengendali", "sirine", "sensor", "penguat"];

const CITRA_URL = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const REF_URL =
  "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}";
const INARISK_URL =
  "https://gis.bnpb.go.id/server/rest/services/inarisk/INDEKS_BAHAYA_BANJIR/ImageServer/exportImage?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=256,256&format=png32&transparent=true&f=image";
const KUNCI_BASEMAP = "studi-ews-bima-basemap";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const asset = (path: string) => `${import.meta.env.BASE_URL}${path}`;
const angka = (n: number, digit = 0) => n.toLocaleString("id-ID", { maximumFractionDigits: digit, minimumFractionDigits: digit });
const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

async function ambil<T>(path: string): Promise<T> {
  const r = await fetch(asset(path));
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return (await r.json()) as T;
}

// ---------- ikon ----------

function kanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (!g) throw new Error("kanvas");
  return [c, g];
}

function gambarPengendali(): HTMLCanvasElement {
  const [c, g] = kanvas(64, 64);
  g.fillStyle = "#0D47A1";
  g.strokeStyle = "#fff";
  g.lineWidth = 4;
  g.beginPath();
  g.arc(32, 32, 28, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.fillStyle = "#fff";
  g.beginPath();
  g.moveTo(32, 13);
  g.lineTo(48, 25);
  g.lineTo(16, 25);
  g.closePath();
  g.fill();
  g.fillRect(18, 25, 28, 22);
  g.fillStyle = "#0D47A1";
  g.fillRect(21, 29, 6, 5);
  g.fillRect(37, 29, 6, 5);
  g.fillRect(28, 35, 8, 12);
  return c;
}

function gambarPenguat(): HTMLCanvasElement {
  const [c, g] = kanvas(64, 64);
  g.fillStyle = "#00897B";
  g.strokeStyle = "#fff";
  g.lineWidth = 4;
  g.beginPath();
  g.roundRect(6, 6, 52, 52, 12);
  g.fill();
  g.stroke();
  g.strokeStyle = "#fff";
  g.lineCap = "round";
  g.lineWidth = 3.5;
  g.beginPath();
  g.moveTo(32, 24);
  g.lineTo(22, 50);
  g.moveTo(32, 24);
  g.lineTo(42, 50);
  g.moveTo(26, 40);
  g.lineTo(38, 40);
  g.stroke();
  g.fillStyle = "#fff";
  g.beginPath();
  g.arc(32, 22, 4, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 3;
  for (const r of [9, 15]) {
    g.beginPath();
    g.arc(32, 22, r, -Math.PI * 0.8, -Math.PI * 0.2);
    g.stroke();
  }
  return c;
}

async function gambarBerkas(nama: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = asset(`icons/${nama}`);
  await img.decode();
  return img;
}

async function siapkanIkon(): Promise<Record<Jenis, HTMLCanvasElement | HTMLImageElement>> {
  const [sirine, sensor] = await Promise.all([
    gambarBerkas("sirene_hasil_survei.png"),
    gambarBerkas("sensor_banjir_hasil_survei.png"),
  ]);
  return { pengendali: gambarPengendali(), sirine, sensor, penguat: gambarPenguat() };
}

function keImageData(sumber: HTMLCanvasElement | HTMLImageElement): ImageData {
  const [, g] = kanvas(sumber.width, sumber.height);
  g.drawImage(sumber, 0, 0);
  return g.getImageData(0, 0, sumber.width, sumber.height);
}

// ---------- data ----------

const [titik, buffer, cakupan, kota, kecamatan, kelurahan, genangan, sungai, jalur] = await Promise.all([
  ambil<GeoJSON.FeatureCollection<GeoJSON.Point, TitikProps>>("data/titik.geojson"),
  ambil<GeoJSON.FeatureCollection>("data/sirine_buffer_1km.geojson"),
  ambil<Cakupan>("data/cakupan_sirine.json"),
  ambil<GeoJSON.FeatureCollection>("data/wilayah/kota.geojson"),
  ambil<GeoJSON.FeatureCollection>("data/wilayah/kecamatan.geojson"),
  ambil<GeoJSON.FeatureCollection>("data/wilayah/kelurahan.geojson"),
  ambil<GeoJSON.FeatureCollection>("data/genangan_2016.geojson"),
  ambil<GeoJSON.FeatureCollection>("data/sungai_peta_2016.geojson"),
  ambil<GeoJSON.FeatureCollection>("data/jalur_aliran_perkiraan.geojson"),
]).catch((e: unknown) => {
  const b = $("load-error");
  b.hidden = false;
  b.textContent = `Data gagal dimuat: ${e instanceof Error ? e.message : String(e)}`;
  throw e;
});
const ikon = await siapkanIkon();

// ---------- sidebar ----------

function isiRingkasan(): void {
  const hitung = (j: Jenis) => titik.features.filter((f) => f.properties.jenis === j).length;
  $("n-sirine").textContent = String(hitung("sirine"));
  $("n-sensor").textContent = String(hitung("sensor"));
  $("n-penguat").textContent = String(hitung("penguat"));
  $("n-pengendali").textContent = String(hitung("pengendali"));
  $("n-kel").textContent = `${cakupan.kelurahan_tercakup}/${cakupan.jumlah_kelurahan}`;
  $("n-pop").textContent = cakupan.total_gabungan != null ? angka(Math.round(cakupan.total_gabungan)) : "—";
  $("ringkas-catatan").textContent = cakupan.ada_penduduk
    ? `Total gabungan tanpa hitung ganda. Luas gabungan radius dalam poligon kelurahan ${angka(cakupan.luas_gabungan_km2, 2)} km².`
    : `Penduduk per kelurahan belum diisi, jadi penduduk tercover belum dihitung. Luas gabungan radius dalam poligon kelurahan ${angka(cakupan.luas_gabungan_km2, 2)} km².`;
  $("info-penduduk").textContent = cakupan.sumber_penduduk.join("; ") || (cakupan.ada_penduduk ? "Tidak tercantum" : "Belum ada");

  const list = $("cakupan-list");
  list.innerHTML = cakupan.sirine
    .map((s) => {
      const kel = s.kelurahan.map((k) => `${esc(k.kelurahan)} (${angka(k.porsi_kelurahan * 100)}%)`).join(", ");
      const pend = s.penduduk_tercover != null ? `${angka(Math.round(s.penduduk_tercover))} jiwa` : "penduduk belum ada";
      return `<details class="cakupan-baris" data-id="${esc(s.id)}">
        <summary><strong>${esc(s.nama)}</strong><span>${angka(s.luas_wilayah_km2, 2)} km² · ${s.kelurahan.length} kel · ${pend}</span></summary>
        <p class="hint">Porsi luas kelurahan di dalam radius: ${kel}</p>
      </details>`;
    })
    .join("");
  $("cakupan-metode").textContent = cakupan.metode;
}

// ---------- peta ----------

const map = new maplibregl.Map({
  container: "map",
  style: "https://tiles.openfreemap.org/styles/liberty",
  bounds: [118.68, -8.56, 118.86, -8.38],
  fitBoundsOptions: { padding: 40 },
  minZoom: 4,
  attributionControl: { compact: true },
});
map.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), "top-right");
map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-right");

const LAPISAN_KAMI: string[] = [];
function tambah(layer: maplibregl.LayerSpecification, sebelum?: string): void {
  map.addLayer(layer, sebelum);
  LAPISAN_KAMI.push(layer.id);
}

function batasKota(): [number, number, number, number] {
  let [w, s, e, n] = [180, 90, -180, -90];
  const jalan = (x: unknown): void => {
    if (Array.isArray(x) && typeof x[0] === "number") {
      w = Math.min(w, x[0]);
      e = Math.max(e, x[0]);
      s = Math.min(s, x[1] as number);
      n = Math.max(n, x[1] as number);
    } else if (Array.isArray(x)) x.forEach(jalan);
  };
  kota.features.forEach((f) => jalan((f.geometry as GeoJSON.Polygon).coordinates));
  return [w, s, e, n];
}

function pasangLapisan(): void {
  for (const j of URUT_JENIS) {
    if (!map.hasImage(`ikon-${j}`)) map.addImage(`ikon-${j}`, keImageData(ikon[j]), { pixelRatio: 2 });
  }
  map.addSource("inarisk", { type: "raster", tiles: [INARISK_URL], tileSize: 256, attribution: "Indeks Bahaya Banjir © BNPB InaRISK" });
  map.addSource("kota", { type: "geojson", data: kota });
  map.addSource("kecamatan", { type: "geojson", data: kecamatan });
  map.addSource("kelurahan", { type: "geojson", data: kelurahan });
  map.addSource("buffer", { type: "geojson", data: buffer });
  map.addSource("genangan", { type: "geojson", data: genangan, attribution: "Genangan 2016 © Pemkot Bima & Oxfam (DFAT)" });
  map.addSource("sungai", { type: "geojson", data: sungai });
  map.addSource("jalur", { type: "geojson", data: jalur });
  map.addSource("titik", { type: "geojson", data: titik, promoteId: "id" });

  tambah({ id: "ews-bahaya", type: "raster", source: "inarisk", layout: { visibility: "none" }, paint: { "raster-opacity": 0.7 } });
  tambah({
    id: "ews-genangan",
    type: "fill",
    source: "genangan",
    layout: { visibility: "none" },
    paint: { "fill-color": ["match", ["get", "kelas"], 1, "#FFE082", 2, "#FFB74D", "#E57373"], "fill-opacity": 0.6 },
  });
  // Garis sungai turunan peta JPEG 2016: cadangan, mati sejak awal.
  tambah({
    id: "ews-sungai",
    type: "line",
    source: "sungai",
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#7E57C2", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.5, 15, 3], "line-dasharray": [2, 1.5], "line-opacity": 0.9 },
  });
  // Sungai OpenStreetMap dari sumber peta dasar: menyambung dan posisinya tepat.
  if (map.getSource("openmaptiles")) {
    const lebar = (tambahan: number): maplibregl.ExpressionSpecification => [
      "interpolate", ["linear"], ["zoom"],
      10, ["match", ["get", "class"], "river", 3 + tambahan, 1 + tambahan],
      13, ["match", ["get", "class"], "river", 5 + tambahan, 2.5 + tambahan],
      16, ["match", ["get", "class"], "river", 9 + tambahan, 5 + tambahan],
    ];
    const saring: maplibregl.FilterSpecification = ["match", ["get", "class"], ["river", "stream", "canal", "drain"], true, false];
    tambah({
      id: "ews-sungai-osm-selubung",
      type: "line",
      source: "openmaptiles",
      "source-layer": "waterway",
      filter: saring,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#ffffff", "line-opacity": 0.95, "line-width": lebar(3) },
    });
    tambah({
      id: "ews-sungai-osm",
      type: "line",
      source: "openmaptiles",
      "source-layer": "waterway",
      filter: saring,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#0091EA", "line-width": lebar(0) },
    });
  }
  tambah({
    id: "ews-kel-selubung",
    type: "line",
    source: "kelurahan",
    layout: { visibility: "none" },
    paint: { "line-color": "#fff", "line-width": 3, "line-opacity": 0.6 },
  });
  tambah({
    id: "ews-kel",
    type: "line",
    source: "kelurahan",
    layout: { "line-cap": "round" },
    paint: { "line-color": "#6D4C41", "line-width": ["interpolate", ["linear"], ["zoom"], 11, 1.6, 15, 2.6], "line-dasharray": [0.1, 2], "line-opacity": 0.95 },
  });
  tambah({
    id: "ews-kec-selubung",
    type: "line",
    source: "kecamatan",
    layout: { visibility: "none" },
    paint: { "line-color": "#fff", "line-width": 4, "line-opacity": 0.7 },
  });
  tambah({
    id: "ews-kec",
    type: "line",
    source: "kecamatan",
    paint: { "line-color": "#111111", "line-width": ["interpolate", ["linear"], ["zoom"], 11, 1.8, 15, 2.8], "line-dasharray": [6, 3], "line-opacity": 1 },
  });
  tambah({ id: "ews-kota-selubung", type: "line", source: "kota", paint: { "line-color": "#fff", "line-width": 5, "line-opacity": 0.8 } });
  tambah({ id: "ews-kota", type: "line", source: "kota", paint: { "line-color": "#8E2430", "line-width": ["interpolate", ["linear"], ["zoom"], 9, 3, 13, 4.5] } });
  tambah({
    id: "ews-kel-label",
    type: "symbol",
    source: "kelurahan",
    minzoom: 12.5,
    layout: { "text-field": ["get", "kelurahan"], "text-font": ["Noto Sans Italic"], "text-size": 11, "text-padding": 6 },
    paint: { "text-color": "#546E7A", "text-halo-color": "#fff", "text-halo-width": 1.4 },
  });
  tambah({
    id: "ews-kec-label",
    type: "symbol",
    source: "kecamatan",
    maxzoom: 12.5,
    layout: { "text-field": ["upcase", ["get", "kecamatan"]], "text-font": ["Noto Sans Bold"], "text-size": 11, "text-letter-spacing": 0.08 },
    paint: { "text-color": "#37474F", "text-halo-color": "#fff", "text-halo-width": 1.6 },
  });
  tambah({
    id: "ews-jalur-selubung",
    type: "line",
    source: "jalur",
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#fff", "line-width": 7, "line-opacity": 0.8 },
  });
  tambah({
    id: "ews-jalur",
    type: "line",
    source: "jalur",
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["match", ["get", "id"], "SNS-01", "#6A1B9A", "SNS-02", "#00838F", "#2E7D32"],
      "line-width": 4,
      "line-dasharray": [2, 1.2],
    },
  });
  tambah({ id: "ews-radius-isi", type: "fill", source: "buffer", paint: { "fill-color": "#00E676", "fill-opacity": 0.08 } });
  tambah({ id: "ews-radius", type: "line", source: "buffer", paint: { "line-color": "#00C853", "line-width": 2.2, "line-dasharray": [2, 2] } });
  tambah({
    id: "ews-titik",
    type: "symbol",
    source: "titik",
    layout: {
      "icon-image": ["concat", "ikon-", ["get", "jenis"]],
      "icon-size": ["match", ["get", "jenis"], "sirine", 0.9, "sensor", 0.9, 1],
      "icon-anchor": ["match", ["get", "jenis"], ["sirine", "sensor"], "bottom", "center"],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "symbol-sort-key": ["match", ["get", "jenis"], "pengendali", 4, "penguat", 3, "sirine", 2, 1],
    },
  });
  tambah({
    id: "ews-titik-label",
    type: "symbol",
    source: "titik",
    layout: {
      "text-field": ["get", "nama"],
      "text-font": ["Noto Sans Regular"],
      "text-size": 12,
      "text-anchor": "top",
      "text-offset": [0, 0.9],
      "text-max-width": 12,
      "text-optional": true,
    },
    paint: { "text-color": "#1c1c1f", "text-halo-color": "#fff", "text-halo-width": 1.6 },
  });

  // Sungai di atas semua garis lain, tepat di bawah ikon peralatan.
  for (const id of ["ews-sungai", "ews-sungai-osm-selubung", "ews-sungai-osm"]) {
    if (map.getLayer(id)) map.moveLayer(id, "ews-titik");
  }

  const [w, s, e, n] = batasKota();
  map.fitBounds([w, s, e, n], { padding: 40, duration: 0 });
}

// ---------- peta dasar ----------

function setelBasemap(pilihan: string): void {
  const satelit = pilihan !== "jalan";
  const style = map.getStyle();
  for (const l of style.layers) {
    if (LAPISAN_KAMI.includes(l.id) || l.id === "citra" || l.id === "citra-ref") continue;
    map.setLayoutProperty(l.id, "visibility", satelit ? "none" : "visible");
  }
  if (!map.getSource("citra")) {
    map.addSource("citra", { type: "raster", tiles: [CITRA_URL], tileSize: 256, maxzoom: 18, attribution: "Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community" });
    map.addLayer({ id: "citra", type: "raster", source: "citra", layout: { visibility: "none" } }, LAPISAN_KAMI[0]);
    map.addSource("citra-ref", { type: "raster", tiles: [REF_URL], tileSize: 256, maxzoom: 18 });
    map.addLayer({ id: "citra-ref", type: "raster", source: "citra-ref", layout: { visibility: "none" } }, "ews-kel-selubung");
  }
  map.setLayoutProperty("citra", "visibility", satelit ? "visible" : "none");
  map.setLayoutProperty("citra-ref", "visibility", pilihan === "satelit-label" ? "visible" : "none");
  for (const id of ["ews-kel-selubung", "ews-kec-selubung"]) {
    map.setLayoutProperty(id, "visibility", satelit && (map.getLayoutProperty(id.replace("-selubung", ""), "visibility") ?? "visible") !== "none" ? "visible" : "none");
  }
  try {
    localStorage.setItem(KUNCI_BASEMAP, pilihan);
  } catch {
    /* penyimpanan peramban tidak tersedia */
  }
}

// ---------- popup ----------

function isiPopup(p: TitikProps): string {
  const baris: [string, string][] = [
    ["Jenis", `${LABEL_JENIS[p.jenis]} (unit ${p.kelompok})`],
    ["Kecamatan", p.kecamatan],
    ["Kelurahan (poligon)", p.kelurahan_poligon],
    ["Lokasi", p.lokasi],
    ["Koordinat", p.koordinat_dms],
    ["Desimal", `${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`],
  ];
  if (p.jenis !== "pengendali") baris.push(["Jarak lurus ke Pusdalops", `${angka(p.jarak_pusdalops_km, 2)} km`]);
  if (p.jenis === "sensor") {
    const j = jalur.features.find((f) => f.properties?.id === p.id)?.properties;
    if (j) baris.push(["Perkiraan hilir (pola genangan 2016)", `${j.kelurahan_dilalui}; sirene dekat: ${j.sirene_dekat}`]);
  }
  if (p.jenis === "sirine") {
    const c = cakupan.sirine.find((s) => s.id === p.id);
    if (c) {
      baris.push(["Luas radius dalam poligon kelurahan", `${angka(c.luas_wilayah_km2, 2)} km²`]);
      baris.push(["Kelurahan dalam radius", c.kelurahan.map((k) => k.kelurahan).join(", ")]);
      baris.push(["Penduduk tercover", c.penduduk_tercover != null ? angka(Math.round(c.penduduk_tercover)) : "Belum ada data penduduk"]);
    }
  }
  const cek = p.cek_wilayah ? `<p class="popup-catatan">Cek: ${esc(p.cek_wilayah)}</p>` : "";
  return `<h3>${esc(p.nama)}</h3><table>${baris.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}</table>${cek}
    <p class="popup-aksi"><a href="https://www.google.com/maps?q=${p.lat},${p.lon}" target="_blank" rel="noopener">Buka di Google Maps</a></p>`;
}

let popup: maplibregl.Popup | null = null;
function bukaTitik(id: string, terbang = true): void {
  const f = titik.features.find((x) => x.properties.id === id);
  if (!f) return;
  const [lon, lat] = f.geometry.coordinates as [number, number];
  if (terbang) map.flyTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), 15), speed: 1.4 });
  popup?.remove();
  popup = new maplibregl.Popup({ maxWidth: "340px", offset: ["sirine", "sensor"].includes(f.properties.jenis) ? 30 : 16 })
    .setLngLat([lon, lat])
    .setHTML(isiPopup(f.properties))
    .addTo(map);
  document.querySelectorAll("#tabel-isi tr").forEach((tr) => tr.classList.toggle("terpilih", (tr as HTMLElement).dataset.id === id));
}

// ---------- tabel ----------

type Kolom = { kunci: string; judul: string; nilai: (p: TitikProps) => string | number; num?: boolean };
const KOLOM: Kolom[] = [
  { kunci: "id", judul: "ID", nilai: (p) => p.id },
  { kunci: "jenis", judul: "Jenis", nilai: (p) => LABEL_JENIS[p.jenis] },
  { kunci: "nama", judul: "Nama", nilai: (p) => p.nama },
  { kunci: "kecamatan", judul: "Kecamatan", nilai: (p) => p.kecamatan },
  { kunci: "kelurahan", judul: "Kelurahan (poligon)", nilai: (p) => p.kelurahan_poligon },
  { kunci: "lokasi", judul: "Titik lokasi", nilai: (p) => p.lokasi },
  { kunci: "dms", judul: "Koordinat", nilai: (p) => p.koordinat_dms },
  { kunci: "lat", judul: "Lintang", nilai: (p) => p.lat, num: true },
  { kunci: "lon", judul: "Bujur", nilai: (p) => p.lon, num: true },
  { kunci: "jarak", judul: "Ke Pusdalops (km)", nilai: (p) => (p.jenis === "pengendali" ? "" : p.jarak_pusdalops_km), num: true },
];
let urut: { kunci: string; naik: boolean } | null = null;

function gambarTabel(): void {
  const q = ($<HTMLInputElement>("tabel-cari").value || "").trim().toLowerCase();
  let baris = titik.features.map((f) => f.properties);
  if (q) baris = baris.filter((p) => KOLOM.some((k) => String(k.nilai(p)).toLowerCase().includes(q)));
  if (urut) {
    const k = KOLOM.find((x) => x.kunci === urut?.kunci);
    if (k) {
      baris.sort((a, b) => {
        const [x, y] = [k.nilai(a), k.nilai(b)];
        const hasil = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "id");
        return urut?.naik ? hasil : -hasil;
      });
    }
  }
  $("tabel-kepala").innerHTML = KOLOM.map(
    (k) => `<th scope="col"><button type="button" data-kunci="${k.kunci}">${esc(k.judul)}${urut?.kunci === k.kunci ? (urut.naik ? " ▲" : " ▼") : ""}</button></th>`,
  ).join("");
  const kelompok = urut ? [null] : URUT_JENIS;
  const html: string[] = [];
  for (const j of kelompok) {
    const isi = j ? baris.filter((p) => p.jenis === j) : baris;
    if (!isi.length) continue;
    if (j) html.push(`<tr class="grup"><th colspan="${KOLOM.length}">${esc(LABEL_JENIS[j])} <span class="hitung">${isi.length}</span></th></tr>`);
    for (const p of isi) {
      html.push(
        `<tr data-id="${esc(p.id)}">${KOLOM.map((k) => {
          const v = k.nilai(p);
          const teks = typeof v === "number" ? (k.kunci === "jarak" ? angka(v, 2) : v.toFixed(6)) : esc(v);
          return `<td${k.num ? ' class="num"' : ""}>${teks}${k.kunci === "nama" && p.cek_wilayah ? ' <span class="cek">cek</span>' : ""}</td>`;
        }).join("")}</tr>`,
      );
    }
  }
  $("tabel-isi").innerHTML = html.join("") || `<tr><td colspan="${KOLOM.length}">Tidak ada titik yang cocok.</td></tr>`;
  $("tabel-meta").textContent = `${baris.length} dari ${titik.features.length} titik. Klik baris untuk menuju titik. Klik judul kolom untuk mengurutkan.`;
}

// ---------- kontrol ----------

function sambungKontrol(): void {
  const saringJenis = () => {
    const aktif = URUT_JENIS.filter((j) => $<HTMLInputElement>(`tog-${j}`).checked);
    const filter: maplibregl.FilterSpecification = ["in", ["get", "jenis"], ["literal", aktif]];
    map.setFilter("ews-titik", filter);
    map.setFilter("ews-titik-label", filter);
  };
  for (const j of URUT_JENIS) $(`tog-${j}`).addEventListener("change", saringJenis);
  const tampil = (input: string, lapisan: string[]) => {
    const el = $<HTMLInputElement>(input);
    const set = () => {
      for (const id of lapisan) map.setLayoutProperty(id, "visibility", el.checked ? "visible" : "none");
      setelBasemap($<HTMLSelectElement>("peta-dasar").value);
    };
    el.addEventListener("change", set);
  };
  tampil("tog-radius", ["ews-radius", "ews-radius-isi"]);
  tampil("tog-label", ["ews-titik-label"]);
  tampil("tog-kec", ["ews-kec", "ews-kec-label"]);
  tampil("tog-kel", ["ews-kel", "ews-kel-label"]);
  tampil("tog-sungai", ["ews-sungai-osm", "ews-sungai-osm-selubung"].filter((id) => map.getLayer(id)));
  tampil("tog-sungai-2016", ["ews-sungai"]);
  const legenda = (input: string, lapisan: string[], legendaId: string) => {
    const el = $<HTMLInputElement>(input);
    el.addEventListener("change", () => {
      for (const id of lapisan) map.setLayoutProperty(id, "visibility", el.checked ? "visible" : "none");
      $(legendaId).hidden = !el.checked;
    });
  };
  legenda("tog-genangan", ["ews-genangan"], "genangan-legenda");
  legenda("tog-jalur", ["ews-jalur", "ews-jalur-selubung"], "jalur-legenda");
  map.on("click", "ews-jalur", (e) => {
    const p = e.features?.[0]?.properties as Record<string, string> | undefined;
    if (!p) return;
    popup?.remove();
    popup = new maplibregl.Popup({ maxWidth: "340px" })
      .setLngLat(e.lngLat)
      .setHTML(
        `<h3>Perkiraan jalur dari ${esc(p.sensor)}</h3><table>
        <tr><th>Panjang</th><td>±${esc(p.panjang_km)} km sampai Teluk Bima</td></tr>
        <tr><th>Kelurahan dilalui</th><td>${esc(p.kelurahan_dilalui)}</td></tr>
        <tr><th>Sirene dekat jalur</th><td>${esc(p.sirene_dekat)}</td></tr></table>
        <p class="popup-catatan">${esc(p.catatan)}</p>`,
      )
      .addTo(map);
  });
  map.on("mouseenter", "ews-jalur", () => (map.getCanvas().style.cursor = "pointer"));
  map.on("mouseleave", "ews-jalur", () => (map.getCanvas().style.cursor = ""));
  const bahaya = $<HTMLInputElement>("tog-bahaya");
  bahaya.addEventListener("change", () => {
    map.setLayoutProperty("ews-bahaya", "visibility", bahaya.checked ? "visible" : "none");
    $("bahaya-detail").hidden = !bahaya.checked;
  });
  $<HTMLInputElement>("bahaya-opacity").addEventListener("input", (e) => {
    map.setPaintProperty("ews-bahaya", "raster-opacity", Number((e.target as HTMLInputElement).value) / 100);
  });

  // Terapkan centang yang sudah diubah sebelum peta selesai dimuat.
  for (const id of ["tog-radius", "tog-label", "tog-kec", "tog-kel", "tog-sungai", "tog-sungai-2016", "tog-genangan", "tog-jalur", "tog-bahaya", ...URUT_JENIS.map((j) => `tog-${j}`)]) {
    $(id).dispatchEvent(new Event("change"));
  }
  const basemap = $<HTMLSelectElement>("peta-dasar");
  try {
    const simpan = localStorage.getItem(KUNCI_BASEMAP);
    if (simpan && [...basemap.options].some((o) => o.value === simpan)) basemap.value = simpan;
  } catch {
    /* abaikan */
  }
  basemap.addEventListener("change", () => setelBasemap(basemap.value));
  setelBasemap(basemap.value);

  const lapTombol = $("lapisan-tombol");
  lapTombol.addEventListener("click", () => {
    const buka = lapTombol.getAttribute("aria-expanded") !== "true";
    lapTombol.setAttribute("aria-expanded", String(buka));
    $("lapisan-isi").hidden = !buka;
  });
  if (window.matchMedia("(max-width: 760px)").matches) lapTombol.click();

  map.on("click", "ews-titik", (e) => {
    const id = e.features?.[0]?.properties?.id as string | undefined;
    if (id) bukaTitik(id, false);
  });
  map.on("mouseenter", "ews-titik", () => (map.getCanvas().style.cursor = "pointer"));
  map.on("mouseleave", "ews-titik", () => (map.getCanvas().style.cursor = ""));

  $("tabel-cari").addEventListener("input", gambarTabel);
  $("tabel-kepala").addEventListener("click", (e) => {
    const kunci = (e.target as HTMLElement).closest("button")?.dataset.kunci;
    if (!kunci) return;
    urut = urut?.kunci === kunci ? (urut.naik ? { kunci, naik: false } : null) : { kunci, naik: true };
    gambarTabel();
  });
  $("tabel-isi").addEventListener("click", (e) => {
    const id = (e.target as HTMLElement).closest("tr")?.dataset.id;
    if (id) {
      bukaTitik(id);
      $("map").scrollIntoView({ behavior: "smooth", block: "center" });
    }
  });
  $("cakupan-list").addEventListener("click", (e) => {
    const id = ((e.target as HTMLElement).closest("details") as HTMLElement | null)?.dataset.id;
    if (id) bukaTitik(id);
  });

  const tab = (aktif: "peta" | "info") => {
    $("tab-peta").setAttribute("aria-selected", String(aktif === "peta"));
    $("tab-info").setAttribute("aria-selected", String(aktif === "info"));
    $("panel-peta").hidden = aktif !== "peta";
    $("panel-info").hidden = aktif !== "info";
    if (aktif === "peta") map.resize();
  };
  $("tab-peta").addEventListener("click", () => tab("peta"));
  $("tab-info").addEventListener("click", () => tab("info"));

  const menu = $("menu-btn");
  const sidebar = $("sidebar");
  const scrim = $("scrim");
  const setMenu = (buka: boolean) => {
    sidebar.classList.toggle("terbuka", buka);
    menu.setAttribute("aria-expanded", String(buka));
    scrim.hidden = !buka;
  };
  menu.addEventListener("click", () => setMenu(!sidebar.classList.contains("terbuka")));
  scrim.addEventListener("click", () => setMenu(false));
}

function legenda(): void {
  document.querySelectorAll<HTMLElement>(".ikon-legenda").forEach((el) => {
    const j = el.dataset.ikon as Jenis;
    const src = ikon[j];
    const img = new Image();
    img.alt = "";
    img.src = src instanceof HTMLCanvasElement ? src.toDataURL() : src.src;
    el.replaceChildren(img);
  });
}

isiRingkasan();
gambarTabel();
legenda();
map.on("load", () => {
  pasangLapisan();
  sambungKontrol();
});
