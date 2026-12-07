# Studi EWS Kota Bima

Dasbor peta statis peralatan peringatan dini banjir yang sudah terpasang di Kota Bima, Nusa Tenggara Barat. Struktur dan tampilannya mengikuti [Studi EWS Sumut](https://github.com/rixaga/studi-ews-sumut), tetapi lebih ringkas: hanya peta, daftar titik, dan cakupan sirene 1 km. Tanpa analisis radio, survei Kobo, atau usulan BPBD.

Ini bukan siaran langsung: dasbor tidak membaca data sensor atau status sirene, dan bukan sistem resmi BNPB, BMKG, atau BPBD.

Situs: https://rixaga.github.io/studi-ews-bima/

## Peralatan terpasang

Peralatan di Kota Bima sudah dipasang, bukan lagi usulan atau titik survei. Lokasinya mengikuti slide **Resume Finalisasi Survey** yang disalin ke `data/sumber/peralatan_terpasang.csv`, satu baris per titik, dengan koordinat teks DMS (LS/BT) apa adanya.

| Unit | Jenis | Jumlah |
| --- | --- | --- |
| A | Unit pengendali (Pusdalops BPBD Bima) | 1 |
| B | Unit diseminasi (sirene) | 4 |
| C | Unit pemantauan (sensor TMA) | 3 |
| D | Unit penguat komunikasi | 3 |

Untuk menambah atau mengubah titik, sunting CSV itu lalu jalankan ulang `python scripts/build_data.py`. ID memakai awalan `PDL`, `SRN`, `SNS`, `RPT`.

## Wilayah

Batas kelurahan diambil dari `cahyadsn/wilayah_boundaries` (lisensi MIT), berkas `db/kel/52/wilayah_boundaries_kel_52.72.sql`, yang disalin ke `data/sumber/`. Ada 41 kelurahan di 5 kecamatan. `scripts/kelurahan_cahyadsn.py` mengubah SQL itu ke GeoJSON dan membalik urutan koordinat dari `[lintang, bujur]` ke `[bujur, lintang]`. Kecamatan dan batas kota dibentuk dari gabungan kelurahan menurut kode, jadi ketiga tingkat berimpit. Ini bukan batas resmi Kemendagri atau BIG. Poligon kelurahan pesisir ikut menutup sebagian Teluk Bima.

Setiap titik dicocokkan ke poligon kelurahan. Bila kecamatannya berbeda dari tabel sumber, titik itu mendapat tanda "cek". Saat ini tidak ada yang berbeda. Lihat `data/QA.md`.

## Cakupan sirene 1 km

Radius 1 km dibuat di UTM zona 50S (EPSG:32750). Penduduk tercover = penduduk kelurahan × (luas irisan radius dengan kelurahan ÷ luas kelurahan). Total gabungan memakai union radius agar tidak dihitung dua kali. Ini pendekatan luas, bukan pembobotan piksel InaRISK seperti pada studi Sumut.

Isi kolom `penduduk` (dan `sumber`) pada `data/penduduk_kelurahan.csv` untuk 41 kelurahan, lalu jalankan ulang skrip. Selama kolom itu belum lengkap, dasbor hanya menampilkan luas dan daftar kelurahan, dengan keterangan "penduduk belum ada".

## Banjir 2016 dan perkiraan jalur aliran

Tiga lapisan bisa dinyalakan dan dimatikan di peta:

- **Genangan banjir Desember 2016**: shapefile `data/sumber/genangan_2016/Inundasi2016` (UTM 50S), dibuat Pemerintah Kota Bima bersama Oxfam dengan dukungan DFAT Australia. Ada 445 poligon, kira-kira 2.089 ha. Kolom `GRIDCODE` 1/2/3 dibaca sebagai kedalaman < 25 cm, 25–75 cm, dan > 75 cm. Pembacaan ini disimpulkan dari legenda peta dan luas tiap kelas, dan belum dikonfirmasi oleh pembuat data.
- **Sungai (OpenStreetMap)**: lapisan utama, diambil dari petak peta dasar OpenFreeMap (`waterway`), ditebalkan dan digambar di atas garis batas.
- **Sungai dari peta inundasi 2016** (mati sejak awal): garis biru diambil dari gambar peta `Inundasi 2106.jpeg`, yang tidak disimpan di repo karena ukurannya 10 MB. Gambar ditempatkan ke UTM dengan mencocokkan piksel genangan merah ke poligon kelas 3. Di pusat kota garis sungai tertutup warna genangan sehingga tidak ikut.
- **Perkiraan jalur aliran dari sensor TMA**: jalur terpendek di dalam genangan 2016, ditambah garis sungai, dari tiap sensor sampai tepi barat genangan di Teluk Bima. Hasilnya Dam Lela (Jatibaru) mengarah ke Sirene Jatiwangi dan Pane, sedangkan Kumbe dan Nungga mengarah ke Sirene Paruga, dan Nungga juga melewati dekat Sirene Penatoi. Ini perkiraan dari pola genangan, bukan model hidrologi. Batas DAS dan waktu tempuh menunggu DEM.

Bangun ulang dengan `python scripts/aliran_2016.py "/path/ke/Inundasi 2106.jpeg"`. Tanpa argumen, garis sungai yang sudah ada dipakai ulang dan hanya genangan serta jalur yang dihitung ulang.

## Menjalankan

```bash
pip install -r scripts/requirements.txt
python scripts/kelurahan_cahyadsn.py   # hanya jika SQL kelurahan diganti
python scripts/build_data.py           # menulis public/data/ dan data/QA.md

npm install
npm run dev
npm run build
```

Keluaran `public/data/` ikut di-commit. Workflow `.github/workflows/pages.yml` membangun ulang data, gagal bila hasilnya berbeda dari yang di-commit, lalu menerbitkan `dist/` ke GitHub Pages dari cabang `main`.

## Lapisan peta

- Peta dasar: OpenFreeMap Liberty (bawaan), Esri World Imagery, dan Esri World Imagery dengan label.
- Indeks Bahaya Banjir BNPB InaRISK (`INDEKS_BAHAYA_BANJIR`), mati sampai dinyalakan.
- Ikon sirene dan sensor diambil dari studi Sumut (varian hijau). Ikon Pusdalops dan penguat komunikasi digambar di kanvas.
