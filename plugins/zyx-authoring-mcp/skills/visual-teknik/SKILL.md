---
name: visual-teknik
description: Rancang visual belajar interaktif Matematika, Fisika dan Kimia untuk Artikel V5, Diktat V4 dan Assessment UI SDK. Utamakan scene_3d dengan tampilan 2D tertaut, kontrol bermakna, nilai terukur dan padanan cetak.
---

# Visual teknik

<!-- BEGIN:environment-connection -->
Gunakan koneksi MCP `zyx-stg` untuk environment `staging` di endpoint `https://app-staging.zyxacademy.com/api/mcp/authoring` (`pluginVersion: "0.8.1"`, `bootstrapProtocol: 1`). Cocokkan identitas koneksi dan schema dengan target.

Panggil nama tool dari `tools/list`. Nama bertitik di sini merujuk ke operasi. Pertahankan nama bertitik pada argumen `operation`, konfirmasi dan receipt.
<!-- END:environment-connection -->

## Pilih visual dari tujuan belajar

1. Petakan setiap konsep, mekanisme, relasi geometri, perubahan parameter, dan langkah penalaran yang perlu dilihat. Hindari satu demo pembuka yang membiarkan langkah lain tanpa visual. Catat tujuan, asumsi, visual, tindakan, hasil yang diprediksi, pertanyaan formatif, serta sumber atau deduksi yang mendukungnya. Buat sebanyak yang diperlukan untuk mengajar semua hubungan tersebut. Pecah model ketika beberapa kontrol bersaing untuk satu perhatian.
2. Utamakan `scene_3d` untuk relasi ruang. Mulai dengan `defaultView: "3d"` dan isi `view2d.title` serta `view2d.caption`. `view2d.plane` memilih bidang awal saat siswa membuka **2D**. Viewer menyediakan pilihan **XY**, **XZ**, **YZ** dan **Profil** untuk benda putar atau medan kalor. Pilih bidang awal yang paling jelas untuk pengamatan pertama. Kedua tampilan berbagi parameter dan waktu.
3. Gunakan 2D langsung jika kedalaman tidak membantu. Untuk garis bilangan, kurva satu variabel atau data eksperimen, pilih `graph` dengan sumbu dan satuan. Untuk kategori `geometry_diagram` seperti konstruksi segitiga atau FBD pada satu bidang, pilih `geometry_2d` atau kanvas `free_body` sesuai schema. Untuk kategori `parameterized_2d` seperti pita epsilon-delta atau rangkaian saklar planar, pilih `epsilon_delta_graph` atau `interactive_scene`. Pohon konsep dan bagan alur memakai model `flowchart` atau `concept_map`. Perbandingan nilai murni memakai tabel. Kedua nama kategori itu menjelaskan pilihan desain. Kirim kind atau blok yang benar-benar diiklankan schema.
4. Tempatkan `visual_ref` tepat di langkah yang membutuhkannya. Dengan [bahasa-ajar](../bahasa-ajar/SKILL.md), ajak siswa memprediksi, mencoba satu kontrol, lalu membandingkan hasil. Contoh: "Geser **Tebal** dari 2 ke 4 m. Bandingkan label tebal pada profil 2D dan angka **Laju kalor**. Berapa laju kalor setelah tebalnya menjadi dua kali lipat dengan beda suhu dan konduktivitas tetap?" Beri penjelasan tertulis yang tetap bisa diikuti saat visual tidak termuat.
5. Uji nilai awal, kedua ujung setiap slider, kombinasi yang rawan, reset, dan titik ketika peristiwa terjadi. Periksa satuan, tanda, penampang, arah gaya, dan kondisi batas secara independen dari renderer. Untuk FBD, isolasi benda dan gambar hanya gaya nyata yang bekerja padanya. Sajikan suku inersia D'Alembert dalam diagram terpisah jika pendekatan itu memang diajarkan.

## Kontrak scene dan penempatan

Baca `workflow.get_playbook` untuk kompatibilitas protokol. Periksa fitur yang dilayani koneksi lewat `workflow.get_contract`, pada `typedVisuals.visualAuthoring` dan schema visual berpinned SHA-256 dari origin yang sama. Gunakan resep 3D jika schema aktif mendukung `defaultView`, `view2d` dan field modelnya. Jika belum tersedia, catat batas dukungan. Pertahankan jawaban yang terlindungi di UI pembahasan asesmen.

Di Artikel V5, daftarkan visual seperti contoh berikut. Ganti seluruh blok di `ui.blocks` dengan resep yang diperlukan dan tulis ulang `learningObjective` serta `staticFallback` untuk model itu. Gunakan ID visual yang stabil pada `visual_ref.visualId`. Dalam Diktat V4, gunakan registry yang sesuai dengan lineage dan isi `staticMarkdown` pada rujukan visual.

```json
{
  "id": "visual-cakram",
  "kind": "learning_ui",
  "label": "Volume dengan cakram",
  "description": "Bandingkan banyak cakram dan volume taksirannya.",
  "learningObjective": "Menjelaskan cara penampang membentuk volume benda putar.",
  "ui": {
    "version": 1,
    "blocks": [
      {
        "type": "scene_3d",
        "id": "disk-volume",
        "title": "Volume dengan cakram",
        "spec": {
          "summary": "Tambah jumlah irisan dan bandingkan volume taksiran dengan volume integral.",
          "defaultView": "3d",
          "view2d": {
            "plane": "profile",
            "title": "Profil jari-jari",
            "caption": "Tinggi kurva pada posisi $x$ menjadi jari-jari cakram.",
            "showSliceControl": true
          },
          "parameters": [
            { "id": "b", "label": "Batas atas", "symbol": "$b$", "unit": "m", "min": 1, "max": 6, "step": 0.25, "defaultValue": 4 },
            { "id": "a", "label": "Faktor skala", "min": 0.5, "max": 2, "step": 0.25, "defaultValue": 1 },
            { "id": "n", "label": "Jumlah irisan", "min": 3, "max": 24, "step": 1, "defaultValue": 8 }
          ],
          "revolution": {
            "axis": "x", "method": "disk", "fn": "a*x/2", "range": [0, "b"],
            "slices": "n", "diskTeaching": { "sampleRule": "midpoint", "activeSlice": 2 }
          },
          "readouts": [
            { "label": "Volume taksiran", "expression": "volume", "unit": "m³", "digits": 2 },
            { "label": "Volume integral", "expression": "pi*a*a*b^3/12", "unit": "m³", "digits": 2 }
          ]
        }
      }
    ]
  },
  "staticFallback": {
    "type": "text",
    "summary": "Setiap penampang tegak lurus sumbu putar membentuk cakram.",
    "content": "Pada $b=4$ m, $a=1$ dan 8 irisan titik tengah, taksirannya 16,69 m³. Integral luas $\\pi(ax/2)^2$ pada interval tersebut memberi 16,76 m³. Irisan yang lebih tipis mendekatkan taksiran ke hasil integral."
  }
}
```

Angka satuan di ekspresi mengikuti konvensi model. Untuk contoh cakram, $x$ dan $b$ dinyatakan dalam meter, dan luasnya dalam meter persegi. `diskTeaching` berlaku untuk satu disk top-level terhadap sumbu x. Nomor irisan awal dihitung dari 1.

Kutip label renderer persis pada arahan siswa. **3D** / **2D** memilih tampilan. Pada benda putar, **Potongan** / **Halus** memilih bentuk 3D dan **Kiri** / **Tengah** / **Kanan** memilih titik sampel. Untuk memusatkan perhatian pada irisan yang dipilih, gunakan **Sorot satu potongan**, atau **Sorot cakram saja** pada panel khusus `diskTeaching`. Contoh untuk panel khusus, “Pilih **Potongan**, aktifkan **Sorot cakram saja**, lalu bandingkan hasil **Kiri** dan **Tengah**.”

Pada `interactive_scene`, dua tombol ikon tanpa teks tampil sebaris di samping judul visual. Nama aksesibel dan tooltip mengikuti bahasa pembaca. Tombol alternatif bernama **Tampilkan alternatif** atau **Tutup alternatif** dalam bahasa Indonesia, dan **Show alternative** atau **Hide alternative** dalam bahasa Inggris. **Atur ulang** (**Reset** dalam bahasa Inggris) mengembalikan parameter ke nilai awal dan menjeda animasi. Tombol ini nonaktif saat semua parameter bernilai awal dan animasi tidak berjalan.

- `spec.summary` wajib. `Vec3` adalah tiga scalar. Scalar berupa angka hingga atau ekspresi maksimal 180 karakter dengan operasi aritmetika, `pi`, `e`, `abs`, `cos`, `exp`, `log`, `max`, `min`, `sin`, `sqrt`, `tan`. Tulis `2*x`. Hindari ID terlarang seperti `x`, `y`, `z`, `t`, `time`, dan nama metrik bawaan.
- Maksimal 12 `parameters` dengan ID unik, `label`, opsional `symbol` dan `unit`, serta `min`, `max`, `step`, `defaultValue`. Kontrol harus mengubah geometri atau pembacaan yang terkait langsung dengan tujuan. Mulai animasi dalam keadaan jeda. `animation` memakai `min`, `max`, `durationSec` dan opsional `loop`. `t` dan `time` merujuk waktu; kondisi awal tumbukan hanya memakai parameter.
- Maksimal 12 `readouts` dengan `label`, `expression`, opsional `unit`, `format` (`decimal`, `integer`, `scientific`), dan `digits` (0 sampai 6). Metrik bawaan `volume` berasal dari benda putar pertama; `heatRate` dan `heatFlux` dari medan kalor pertama. Tumbukan menyediakan `px`, `py`, `pz`, `momentum`, `kineticEnergy`, `initialKineticEnergy`, dan `energyLost`. Parameter deklaratif juga bisa dipakai.
- Tulis ekspresi readout singkat dan uji seluruh rentang parameter, termasuk penyebut nol, akar negatif dan nilai ekstrem. Batas 180 karakter tetap tunduk pada batas kompleksitas parser. Gunakan `digits` seperlunya dan `format: "scientific"` untuk nilai sangat kecil atau besar.
- Renderer otomatis menampilkan **Laju kalor** dan **Fluks kalor** untuk setiap `thermalFields`, serta **Momentum total**, **Energi kinetik**, dan **Energi hilang** untuk `collision`. Tambahkan `readouts` hanya untuk besaran tambahan, seperti beda suhu atau komponen momentum pada satu sumbu.
- Gunakan token warna `primary`, `secondary`, `success`, `warning`, `error`, `muted`. Bedakan seri dengan label, posisi, atau bentuk juga. Pakai `$...$` untuk matematika dalam label dan ringkasan. Gunakan data bertipe tanpa HTML, JavaScript, SVG mentah atau embed dalam `learning_ui`.
- Beri satu label singkat per posisi proyeksi. Cek 3D, XY, XZ, YZ dan Profil yang tersedia pada nilai awal dan ujung slider. Hindari label atom, ujung vektor dan anotasi 2D yang mendarat pada titik sama. Taruh definisi panjang di caption atau readout, lalu periksa ruang di sekitar sumbu dan atom.
- Isi `staticFallback` dengan pengamatan mandiri berupa teks atau tabel yang menjelaskan nilai awal dan hasil pembanding jika perlu. Isi `visual_ref.staticMarkdown` di Diktat dengan satu petunjuk membaca cuplikan cetak. Contoh untuk cakram, “Bandingkan lebar potongan yang disorot dengan jari-jarinya.” Hindari mengulang judul, angka atau paragraf fallback di caption. Periksa hasil gabungan dalam PDF kanonis A4, 1 sampai 4 halaman untuk satu bab pada 10,5 pt.

### Penempatan label pada grafik 2D

Terapkan aturan ini pada `interactive_scene`, `geometry_2d` dan grafik pada `scene_3d.view2d`.

- Pusatkan label area seperti **Di atas** atau **Di bawah** pada centroid interior poligon arsiran. Untuk segitiga, gunakan `((x1+x2+x3)/3, (y1+y2+y3)/3)`. Hitung ulang dari titik yang berubah bersama parameter. Seluruh kotak teks harus berada di dalam arsiran dan bebas dari kurva, diagonal, sumbu, dan batas area. Jika centroid jatuh di luar poligon cekung atau teks tidak muat, pakai kunci warna atau keterangan di luar grafik.
- Beri jarak minimal 12 unit `viewBox` dari tepi stroke sumbu ke kotak teks untuk label asal `0` dan label tick seperti `2` atau `b`. Ukur terhadap kedua sumbu jika label dekat titik asal. Gunakan `textAnchor: "end"` di kiri sumbu y atau `"middle"` tepat di bawah tick sumbu x jika schema mendukungnya. Pada `interactive_scene` dengan perataan awal bawaan, tentukan `x` label kiri dengan mengurangi lebar teks dan 12 unit dari tepi kiri stroke sumbu y. Pada `geometry_2d` dan proyeksi dengan tata letak otomatis, gunakan label dalam grafik hanya jika posisi hasil render memenuhi aturan ini.
- Letakkan label parameter `b`, `a`, atau `x_0` di samping tick yang ditandainya. Gunakan ekspresi posisi yang sama sepanjang sumbu untuk label dan tick yang bergerak, lalu beri jarak pada arah tegak lurus. Pertahankan jarak secukupnya agar label tetap terbaca sebagai nama tick itu.
- Pakai label singkat. Renderer web dan cetak dapat menggeser label `interactive_scene` dari posisi yang ditulis untuk menghindari tabrakan. Periksa hasil render pada keadaan min/default/max setiap parameter dan kombinasi yang rawan. Pastikan tidak ada persinggungan antara label dan sumbu, kurva, atau label lain. Periksa juga proyeksi 2D yang tersedia dan cuplikan cetak pada keadaan awal.

## Matematika

### Pertaksamaan rasional pada garis bilangan 2D

Gunakan model planar untuk menguji $\frac{x+1}{x-2}\le 0$. Geser **Nilai uji** dalam jendela $[-4,5]$. Bandingkan tanda pembilang dan penyebut, lalu coba $x=-1$ dan $x=2$. Hasilnya $[-1,2)$ di domain $\mathbb{R}\setminus\{2\}$. Titik penuh berarti batas masuk. Lingkaran kosong menandai penyebut nol. Readout memisahkan kedua faktor agar tetap terdefinisi saat slider mencapai $2$.

```json
{
  "id": "rational_sign", "kind": "interactive_scene",
  "label": "Tanda pada garis bilangan",
  "description": "Geser titik uji dan baca tanda kedua faktor.",
  "viewBox": { "x": 0, "y": 0, "width": 120, "height": 54 },
  "parameters": [
    { "id": "u", "label": "Nilai uji", "min": -4, "max": 5, "step": 0.5, "initial": 0, "control": "range" }
  ],
  "shapes": [
    { "type": "line", "x1": 12, "y1": 27, "x2": 68, "y2": 27 },
    { "type": "line", "x1": 76, "y1": 27, "x2": 102, "y2": 27 },
    { "type": "line", "x1": 42, "y1": 27, "x2": 68, "y2": 27, "color": "primary" },
    { "type": "circle", "cx": 42, "cy": 27, "r": 4, "fill": true, "color": "primary" },
    { "type": "circle", "cx": 72, "cy": 27, "r": 4, "fill": false, "color": "primary" },
    { "type": "text", "x": 42, "y": 44, "text": "$-1$" },
    { "type": "text", "x": 72, "y": 44, "text": "$2$" },
    { "type": "line", "x1": "52+10*u", "y1": 12, "x2": "52+10*u", "y2": 20, "color": "warning" }
  ],
  "outputs": [
    { "label": "Pembilang", "value": "u+1" },
    { "label": "Penyebut", "value": "u-2" }
  ],
  "staticFallback": {
    "type": "text",
    "summary": "Solusinya $[-1,2)$.",
    "content": "Pada setelan awal $x=0$, hasil baginya $-1/2$. Di $x=-1$ pembilang nol dan hasil baginya nol. Di $x=2$ penyebut nol dan hasil baginya tak terdefinisi."
  }
}
```

### Washer. Ubah jari-jari dalam

Prediksi perubahan volume ketika rongga membesar. Dalam profil, bandingkan jari-jari dalam dan luar pada posisi yang sama. Gunakan 3 sampai 24 irisan; `fn` dan `innerFn` untuk cakram/cincin menyatakan jari-jari dan harus memenuhi $R\ge r\ge 0$ di seluruh domain.

```json
{
  "type": "scene_3d", "id": "washer-volume", "title": "Volume dengan cincin",
  "spec": {
    "summary": "Besar rongga menentukan luas penampang cincin.",
    "defaultView": "3d",
    "view2d": { "plane": "profile", "title": "Profil cincin", "caption": "Bandingkan jari-jari luar dan dalam pada satu posisi.", "showSliceControl": true },
    "parameters": [
      { "id": "r", "label": "Jari-jari dalam", "unit": "m", "min": 0, "max": 1.5, "step": 0.25, "defaultValue": 1 },
      { "id": "b", "label": "Batas atas", "unit": "m", "min": 1, "max": 5, "step": 0.25, "defaultValue": 3 }
    ],
    "revolution": { "axis": "x", "method": "washer", "fn": "2", "innerFn": "r", "range": [0, "b"], "slices": 12, "sampleRule": "midpoint" },
    "readouts": [{ "label": "Volume", "expression": "volume", "unit": "m³", "digits": 2 }]
  }
}
```

### Shell. Bandingkan jari-jari dan tinggi kulit tabung

`fn` dan `innerFn` berisi endpoint aksial bertanda, bukan dua jari-jari. Pada contoh sumbu y, posisi radial $x$ nonnegatif, tinggi kulit $x+0{,}5$, dan ujung bawah $y=-0{,}5$. Pilih domain satu sisi sumbu agar kulit dari dua sisi tidak terhitung ganda.

```json
{
  "type": "scene_3d", "id": "shell-volume", "title": "Volume dengan kulit tabung",
  "spec": {
    "summary": "Kulit yang lebih jauh dari sumbu memiliki keliling lebih besar.",
    "defaultView": "3d",
    "view2d": { "plane": "profile", "title": "Daerah pembentuk", "caption": "Jarak horizontal ke sumbu adalah jari-jari. Selisih endpoint vertikal adalah tinggi kulit.", "showSliceControl": true },
    "parameters": [
      { "id": "b", "label": "Batas luar", "unit": "m", "min": 1, "max": 4, "step": 0.25, "defaultValue": 2 },
      { "id": "n", "label": "Jumlah irisan", "min": 3, "max": 24, "step": 1, "defaultValue": 8 }
    ],
    "revolution": { "axis": "y", "method": "shell", "fn": "x", "innerFn": "-0.5", "from": 0, "to": "b", "slices": "n", "sampleRule": "midpoint" },
    "readouts": [{ "label": "Volume taksiran", "expression": "volume", "unit": "m³", "digits": 2 }]
  }
}
```

### Permukaan dan irisan bidang

Geser kelengkungan arah y dari negatif ke positif. Pandangan XZ menunjukkan bagian permukaan yang melengkung pada arah x dan titik pada irisan $y=0$. Jelaskan bahwa proyeksi dapat menumpuk titik dari nilai y yang berbeda.

```json
{
  "type": "scene_3d", "id": "surface-curvature", "title": "Kelengkungan permukaan",
  "spec": {
    "summary": "Bandingkan kelengkungan pada arah x dan y.",
    "defaultView": "3d",
    "view2d": { "plane": "xz", "title": "Permukaan dari arah y", "caption": "Titik P berada pada irisan y = 0. Proyeksi juga memuat titik di luar irisan itu." },
    "parameters": [{ "id": "a", "label": "Kelengkungan arah y", "min": -1, "max": 1, "step": 0.25, "defaultValue": -1 }],
    "surface": { "fn": "x^2+a*y^2", "xRange": [-2, 2], "yRange": [-2, 2], "steps": 12 },
    "points": [{ "position": [1, 0, 1], "label": "P" }],
    "readouts": [{ "label": "Tinggi pada (0, 1)", "expression": "a" }],
    "showAxes": true
  }
}
```

### Vektor dan bidang. Lihat proyeksi ortogonal

Arahkan siswa ke komponen z dan panjang vektor. Gunakan tampilan XZ untuk melihat bahwa ujung vektor dan bayangannya memiliki koordinat x yang sama.

```json
{
  "type": "scene_3d", "id": "vector-plane", "title": "Proyeksi vektor ke bidang",
  "spec": {
    "summary": "Komponen vertikal berubah, sedangkan proyeksi pada bidang datar tetap.",
    "defaultView": "3d",
    "view2d": { "plane": "xz", "title": "Proyeksi dilihat dari arah y", "caption": "Jarak vertikal antara ujung vektor dan garis z = 0 menunjukkan komponen z." },
    "parameters": [{ "id": "h", "label": "Komponen vertikal", "symbol": "$h$", "min": -2, "max": 2, "step": 0.25, "defaultValue": 1 }],
    "surface": { "fn": "0", "xRange": [-1, 3], "yRange": [-1, 2], "color": "muted" },
    "vectors": [
      { "from": [0, 0, 0], "to": [2, 1, "h"], "label": "Vektor", "color": "primary" },
      { "from": [0, 0, 0], "to": [2, 1, 0], "label": "Proyeksi", "color": "secondary" }
    ],
    "segments": [{ "from": [2, 1, "h"], "to": [2, 1, 0], "label": "Komponen z" }],
    "readouts": [{ "label": "Panjang vektor", "expression": "sqrt(5+h*h)", "digits": 2 }, { "label": "Panjang proyeksi", "expression": "sqrt(5)", "digits": 2 }]
  }
}
```

## Fisika

### Tumbukan. Bandingkan restitusi, massa dan offset

Mulai dengan dua bola yang terpisah dan tanpa gaya eksternal. Geser offset vertikal, jalankan animasi, lalu pindah ke XZ untuk melihat defleksi dari offset tersebut. Bandingkan dengan XY untuk mengamati komponen y. Arahkan siswa membandingkan momentum total dan energi sebelum serta sesudah kontak. Restitusi nol menghilangkan komponen kecepatan relatif pada normal kontak; geserannya masih bisa ada.

```json
{
  "type": "scene_3d", "id": "sphere-collision", "title": "Tumbukan dua bola",
  "spec": {
    "summary": "Ubah massa, restitusi atau offset untuk membandingkan momentum dan energi kinetik.",
    "defaultView": "3d",
    "view2d": { "plane": "xz", "title": "Komponen tumbukan pada XZ", "caption": "Offset z mengubah arah panah setelah kontak. Komponen y tidak terlihat di bidang ini." },
    "parameters": [
      { "id": "massA", "label": "Massa A", "unit": "kg", "min": 1, "max": 4, "step": 0.25, "defaultValue": 2 },
      { "id": "bounce", "label": "Restitusi", "min": 0, "max": 1, "step": 0.05, "defaultValue": 0.75 },
      { "id": "offset", "label": "Offset z", "unit": "m", "min": -0.6, "max": 0.6, "step": 0.1, "defaultValue": 0.3 }
    ],
    "animation": { "min": 0, "max": 4, "durationSec": 6 },
    "collision": {
      "restitution": "bounce", "vectors": "both", "trails": true,
      "bodies": [
        { "label": "A", "position": [-2, 0.2, "offset"], "velocity": [1, 0, 0], "radius": 0.5, "mass": "massA", "color": "primary" },
        { "label": "B", "position": [2, 0, 0], "velocity": [-1, 0, 0], "radius": 0.5, "mass": 1, "color": "secondary" }
      ]
    },
    "readouts": [{ "label": "Momentum total sumbu x", "expression": "px", "unit": "kg·m/s", "digits": 2 }]
  }
}
```

### Perpindahan kalor. Bandingkan tiga mekanisme

Gunakan scene terpisah agar `heatRate` dan `heatFlux` merujuk medan yang tepat. Pada konduksi, **Profil** menggambar posisi relatif dari 0 sampai 1 untuk tebal $L$ dan menyesuaikan skala vertikal dengan kedua suhu batas. Bandingkan label tebal, suhu dan readout bersatuan saat slider berubah. Kemiringan pada layar memakai skala normalisasi. Panah 3D menunjukkan arah fluks tunak dari panas ke dingin dan hilang saat beda suhu nol. Animasi menggeser penanda arah, sementara suhu dan laju tetap pada setelan yang sama.

Konduksi homogen tunak memakai $kA(T_h-T_c)/L$ dengan profil linier. Konveksi memakai $hA(T_s-T_\infty)$ dengan koefisien efektif. Radiasi memakai $\sigma\epsilon A(T_s^4-T_{ling}^4)$ dengan suhu mutlak untuk permukaan yang bertukar energi dengan lingkungan efektif. Profil konveksi dan radiasi menunjukkan temperatur batas.

```json
{
  "type": "scene_3d", "id": "conduction-rod", "title": "Konduksi pada batang",
  "spec": {
    "summary": "Tebal, beda suhu dan konduktivitas menentukan laju kalor tunak.",
    "defaultView": "3d",
    "view2d": { "plane": "profile", "title": "Suhu sepanjang batang", "caption": "Bandingkan label tebal dan angka laju kalor. Dengan suhu dan konduktivitas awal, laju turun dari 100 W ke 50 W saat tebal naik dari 2 m ke 4 m." },
    "parameters": [
      { "id": "L", "label": "Tebal", "unit": "m", "min": 1, "max": 4, "step": 0.25, "defaultValue": 2 },
      { "id": "Th", "label": "Suhu panas", "unit": "K", "min": 300, "max": 400, "step": 1, "defaultValue": 373 },
      { "id": "k", "label": "Konduktivitas", "unit": "W/(m·K)", "min": 1, "max": 8, "step": 0.5, "defaultValue": 4 }
    ],
    "animation": { "min": 0, "max": 4, "durationSec": 4, "loop": true },
    "thermalFields": [{ "mode": "conduction", "shape": "rod", "axis": "x", "hot": "Th", "cold": 273, "thickness": "L", "conductivity": "k", "area": 0.5, "temperatureUnit": "K" }],
    "readouts": [{ "label": "Beda suhu", "expression": "Th-273", "unit": "K" }]
  }
}
```

```json
{
  "type": "scene_3d", "id": "convection-surface", "title": "Konveksi dari permukaan",
  "spec": {
    "summary": "Naikkan koefisien konveksi sambil mempertahankan beda suhu.",
    "defaultView": "3d",
    "view2d": { "plane": "profile", "title": "Suhu permukaan dan fluida", "caption": "Dua batas suhu menunjukkan beda suhu antara permukaan dan fluida." },
    "parameters": [
      { "id": "Ts", "label": "Suhu permukaan", "unit": "K", "min": 300, "max": 380, "step": 5, "defaultValue": 330 },
      { "id": "h", "label": "Koefisien konveksi", "unit": "W/(m²·K)", "min": 5, "max": 25, "step": 1, "defaultValue": 10 }
    ],
    "animation": { "min": 0, "max": 4, "durationSec": 4, "loop": true },
    "thermalFields": [{ "mode": "convection", "shape": "surface", "hot": "Ts", "cold": 295, "thickness": 1, "coefficient": "h", "area": 0.5, "temperatureUnit": "K" }]
  }
}
```

```json
{
  "type": "scene_3d", "id": "radiation-surface", "title": "Radiasi termal permukaan",
  "spec": {
    "summary": "Bandingkan pengaruh suhu mutlak dan emisivitas terhadap laju radiasi.",
    "defaultView": "3d",
    "view2d": { "plane": "profile", "title": "Suhu permukaan dan lingkungan", "caption": "Baca suhu dalam kelvin, lalu bandingkan pengaruh kenaikan suhu pada angka laju kalor." },
    "parameters": [
      { "id": "Ts", "label": "Suhu permukaan", "unit": "K", "min": 300, "max": 600, "step": 10, "defaultValue": 400 },
      { "id": "eps", "label": "Emisivitas", "min": 0, "max": 1, "step": 0.05, "defaultValue": 0.8 }
    ],
    "animation": { "min": 0, "max": 4, "durationSec": 4, "loop": true },
    "thermalFields": [{ "mode": "radiation", "shape": "surface", "hot": "Ts", "cold": 295, "thickness": 1, "emissivity": "eps", "area": 0.5, "temperatureUnit": "K" }]
  }
}
```

### Kinematika dan vektor medan

Uji lintasan heliks dan bandingkan proyeksi XZ dengan XY. Panah dari pusat menunjukkan medan radial arah keluar pada posisi partikel dalam model ilustratif, sedangkan panah kecepatan menyinggung lintasan. Nyatakan bahwa ini lintasan yang ditentukan, bukan solusi dinamika akibat medan tersebut.

```json
{
  "type": "scene_3d", "id": "helix-kinematics", "title": "Gerak heliks dan vektor",
  "spec": {
    "summary": "Proyeksi mendatar menunjukkan orbit. Komponen vertikal terlihat saat memutar scene atau memakai XZ.",
    "defaultView": "3d",
    "view2d": { "plane": "xz", "title": "Gerak mendatar dan vertikal", "caption": "XZ memperlihatkan kenaikan z, sedangkan komponen y tidak ditampilkan." },
    "parameters": [
      { "id": "omega", "label": "Laju sudut", "unit": "rad/s", "min": 0.5, "max": 2, "step": 0.25, "defaultValue": 1 },
      { "id": "vz", "label": "Laju vertikal", "unit": "m/s", "min": 0, "max": 1, "step": 0.25, "defaultValue": 0.5 }
    ],
    "animation": { "min": 0, "max": 6, "durationSec": 6 },
    "spheres": [{ "id": "P", "position": ["cos(omega*t)", "sin(omega*t)", "vz*t"], "radius": 0.15, "velocity": ["-omega*sin(omega*t)", "omega*cos(omega*t)", "vz"], "trail": true, "label": "P" }],
    "vectors": [{ "from": [0, 0, "vz*t"], "to": ["cos(omega*t)", "sin(omega*t)", "vz*t"], "label": "Arah radial", "color": "secondary" }],
    "readouts": [{ "label": "Tinggi", "expression": "vz*t", "unit": "m" }, { "label": "Kelajuan", "expression": "sqrt(omega*omega+vz*vz)", "unit": "m/s", "digits": 2 }],
    "showAxes": true
  }
}
```

## Kimia

### Sudut ikatan dan resultan dipol pada model AX3

Model ideal ini memakai tiga ikatan identik. Setiap ikatan miring sebesar $\beta$ terhadap bidang XY, dengan selisih azimut $120^\circ$. Sudut antarikatan $\alpha=\angle XAX$ memenuhi $\cos\alpha=\tfrac32\sin^2\beta-\tfrac12$. Saat **Kemiringan** $0^\circ$, sudut antarikatan $120^\circ$ dan resultan nol. Pada $22^\circ$, sudut antarikatan sekitar $107^\circ$.

Gunakan konvensi panah polaritas kimia dari A ke X, dengan X lebih elektronegatif. Ketiga panah ikatan berukuran satu dalam skala relatif. Baca **Resultan sumbu z** untuk jumlahnya. Pada **2D** lalu **XY**, komponen horizontal tetap saling meniadakan. Pindah ke **XZ** atau **3D** untuk melihat tiga komponen sumbu z searah, dengan resultan $3\sin\beta$. Panah resultan lebih panjang pada kemiringan yang lebih besar. Geometri yang berubah di slider adalah model pembanding ideal.

```json
{
  "type": "scene_3d", "id": "ax3-dipoles", "title": "Resultan tiga dipol ikatan",
  "spec": {
    "summary": "Ubah kemiringan ikatan dan bandingkan resultan XY dengan resultan sumbu z.",
    "defaultView": "3d",
    "view2d": {
      "plane": "xy", "title": "Proyeksi dipol",
      "caption": "Tiga panah ikatan berwarna sama. Cari panah resultan pada XZ saat kemiringan lebih dari nol."
    },
    "parameters": [
      { "id": "tilt", "label": "Kemiringan", "unit": "°", "min": 0, "max": 40, "step": 1, "defaultValue": 22 }
    ],
    "spheres": [
      { "position": [0, 0, 0], "radius": 0.16, "label": "A" },
      { "position": ["cos(tilt*pi/180)", 0, "sin(tilt*pi/180)"], "radius": 0.11, "color": "muted" },
      { "position": ["-0.5*cos(tilt*pi/180)", "sqrt(3)/2*cos(tilt*pi/180)", "sin(tilt*pi/180)"], "radius": 0.11, "color": "muted" },
      { "position": ["-0.5*cos(tilt*pi/180)", "-sqrt(3)/2*cos(tilt*pi/180)", "sin(tilt*pi/180)"], "radius": 0.11, "color": "muted" }
    ],
    "vectors": [
      { "from": [0, 0, 0], "to": ["cos(tilt*pi/180)", 0, "sin(tilt*pi/180)"], "color": "secondary" },
      { "from": [0, 0, 0], "to": ["-0.5*cos(tilt*pi/180)", "sqrt(3)/2*cos(tilt*pi/180)", "sin(tilt*pi/180)"], "color": "secondary" },
      { "from": [0, 0, 0], "to": ["-0.5*cos(tilt*pi/180)", "-sqrt(3)/2*cos(tilt*pi/180)", "sin(tilt*pi/180)"], "color": "secondary" },
      { "from": [0, 0, 0], "to": [0, 0, "3*sin(tilt*pi/180)"], "color": "primary" }
    ],
    "readouts": [
      { "label": "Kosinus sudut antarikatan", "expression": "1.5*sin(tilt*pi/180)^2-0.5", "digits": 3 },
      { "label": "Resultan sumbu z", "expression": "3*sin(tilt*pi/180)", "digits": 2 }
    ]
  }
}
```

### VSEPR dan ikatan. Putar tetrahedron

Karbon berada di pusat. Pada proyeksi XY, keempat hidrogen terlihat di kuadran yang berbeda. Dua hidrogen mana yang berada di belakang bidang ($z < 0$)? Putar model 3D atau pilih XZ atau YZ untuk memeriksa posisi kedua atom itu. Di 3D, bandingkan arah ikatan dengan angka sudut ruang H-C-H, sekitar $109{,}5^\circ$. Ubah panjang ikatan dalam Å untuk melihat kesebangunan model dengan sudut tetap.

```json
{
  "type": "scene_3d", "id": "methane-vsepr", "title": "Arah ikatan pada metana",
  "spec": {
    "summary": "Empat ikatan metana mengarah ke sudut tetrahedron.",
    "defaultView": "3d",
    "view2d": { "plane": "xy", "title": "Proyeksi arah ikatan", "caption": "Dua hidrogen mana yang memiliki $z < 0$? Cek di XZ atau YZ, lalu putar model 3D untuk melihat arah ikatan dengan sudut ruang sekitar $109{,}5^\\circ$." },
    "parameters": [{ "id": "d", "label": "Panjang ikatan model", "unit": "Å", "min": 0.8, "max": 1.4, "step": 0.05, "defaultValue": 1.1 }],
    "spheres": [
      { "id": "C", "position": [0, 0, 0], "radius": 0.23, "label": "C", "color": "muted" },
      { "id": "H1", "position": ["d/sqrt(3)", "d/sqrt(3)", "d/sqrt(3)"], "radius": 0.12, "label": "H1", "color": "primary" },
      { "id": "H2", "position": ["d/sqrt(3)", "-d/sqrt(3)", "-d/sqrt(3)"], "radius": 0.12, "label": "H2", "color": "secondary" },
      { "id": "H3", "position": ["-d/sqrt(3)", "d/sqrt(3)", "-d/sqrt(3)"], "radius": 0.12, "label": "H3", "color": "secondary" },
      { "id": "H4", "position": ["-d/sqrt(3)", "-d/sqrt(3)", "d/sqrt(3)"], "radius": 0.12, "label": "H4", "color": "primary" }
    ],
    "bonds": [{ "from": "C", "to": "H1" }, { "from": "C", "to": "H2" }, { "from": "C", "to": "H3" }, { "from": "C", "to": "H4" }],
    "readouts": [{ "label": "Panjang C-H", "expression": "d", "unit": "Å", "digits": 2 }, { "label": "Sudut H-C-H ideal", "expression": "109.471", "unit": "°", "digits": 2 }]
  }
}
```

Untuk membandingkan ikatan tunggal, rangkap dua, dan rangkap tiga, pilih contoh molekul yang tepat dan gunakan `bonds.style` bernilai `single`, `double` atau `triple`. Gunakan label yang menjelaskan pasangan atom dan orde ikatan. Panjang ikatan, radius bola dan garis merupakan pilihan model yang perlu diberi dasar bila dipakai untuk inferensi kuantitatif.

### Isomer. Bandingkan dua konfigurasi cermin

Model berikut memakai empat posisi tetrahedron dengan ID yang sama pada kedua konfigurasi. Geser dari konfigurasi 0 ke 1 untuk memilih dua struktur valid. Bandingkan sisi Br pada proyeksi XZ dan uji apakah rotasi bisa menumpangtindihkan semua substituen sekaligus. Perubahan diskret memilih model lain, tanpa menyiratkan lintasan reaksi atau penamaan R/S.

```json
{
  "type": "scene_3d", "id": "mirror-isomers", "title": "Dua konfigurasi cermin",
  "spec": {
    "summary": "Empat substituen berbeda pada karbon menghasilkan pasangan yang tidak bisa ditumpangtindihkan dengan rotasi.",
    "defaultView": "3d",
    "view2d": { "plane": "xz", "title": "Letak substituen pada XZ", "caption": "Bandingkan letak Br terhadap F di kedua konfigurasi, lalu gunakan 3D untuk memeriksa kedalaman." },
    "parameters": [{ "id": "choice", "label": "Konfigurasi", "min": 0, "max": 1, "step": 1, "defaultValue": 0 }],
    "spheres": [
      { "id": "C", "position": [0, 0, 0], "radius": 0.28, "label": "C", "color": "muted" },
      { "id": "Br", "position": ["1-2*choice", 1, 1], "radius": 0.24, "label": "Br", "color": "error" },
      { "id": "Cl", "position": ["1-2*choice", -1, -1], "radius": 0.21, "label": "Cl", "color": "success" },
      { "id": "F", "position": ["2*choice-1", 1, -1], "radius": 0.16, "label": "F", "color": "warning" },
      { "id": "H", "position": ["2*choice-1", -1, 1], "radius": 0.13, "label": "H", "color": "secondary" }
    ],
    "bonds": [{ "from": "C", "to": "Br" }, { "from": "C", "to": "Cl" }, { "from": "C", "to": "F" }, { "from": "C", "to": "H" }]
  }
}
```

### Kisi. Hitung bagian atom dalam sel satuan

Tarik panjang rusuk dan lihat bagaimana tampilan XY menumpuk pasangan sudut depan dan belakang dalam empat posisi. Putar 3D dan hitung delapan sudut. Pada kisi kubik sederhana setiap posisi sudut dibagi oleh delapan sel, sehingga jumlah efektifnya satu atom per sel.

```json
{
  "type": "scene_3d", "id": "cubic-lattice", "title": "Sel kubik sederhana",
  "spec": {
    "summary": "Delapan posisi sudut menyumbang satu atom efektif.",
    "defaultView": "3d",
    "view2d": { "plane": "xy", "title": "Kisi dilihat dari arah z", "caption": "Empat posisi proyeksi masing-masing memuat dua atom pada kedalaman berbeda." },
    "parameters": [{ "id": "a", "label": "Panjang rusuk", "unit": "Å", "min": 2, "max": 5, "step": 0.25, "defaultValue": 3 }],
    "spheres": [
      { "position": [0, 0, 0], "radius": 0.25, "color": "primary" },
      { "position": ["a", 0, 0], "radius": 0.25, "color": "primary" },
      { "position": [0, "a", 0], "radius": 0.25, "color": "primary" },
      { "position": ["a", "a", 0], "radius": 0.25, "color": "primary" },
      { "position": [0, 0, "a"], "radius": 0.25, "color": "secondary" },
      { "position": ["a", 0, "a"], "radius": 0.25, "color": "secondary" },
      { "position": [0, "a", "a"], "radius": 0.25, "color": "secondary" },
      { "position": ["a", "a", "a"], "radius": 0.25, "color": "secondary" }
    ],
    "segments": [
      { "from": [0, 0, 0], "to": ["a", 0, 0], "label": "Rusuk x" },
      { "from": [0, 0, 0], "to": [0, "a", 0], "label": "Rusuk y" },
      { "from": [0, 0, 0], "to": [0, 0, "a"], "label": "Rusuk z" }
    ],
    "readouts": [{ "label": "Volume sel", "expression": "a^3", "unit": "Å³" }, { "label": "Jumlah atom efektif", "expression": "8/8", "format": "integer" }]
  }
}
```

### Termokimia dan kinetika. Bedakan tinggi penghalang dan selisih energi

Gunakan permukaan ilustratif dengan koordinat reaksi x dan simpangan dari jalur y. Pertahankan energi reaktan dan produk sama pada kedua nilai penghalang. Bandingkan ketinggian tiga penanda pada XZ. Permukaan ini menggambarkan energi model, tanpa menyatakan laju reaksi aktual atau data pengukuran.

```json
{
  "type": "scene_3d", "id": "reaction-surface", "title": "Penghalang energi pada jalur reaksi",
  "spec": {
    "summary": "Bandingkan tinggi penghalang dengan selisih energi antara reaktan dan produk.",
    "defaultView": "3d",
    "view2d": { "plane": "xz", "title": "Energi sepanjang koordinat reaksi", "caption": "Hubungkan tiga titik berlabel pada y = 0. Proyeksi permukaan juga memuat keadaan di luar jalur itu." },
    "parameters": [{ "id": "barrier", "label": "Tinggi penghalang", "unit": "kJ/mol", "min": 20, "max": 80, "step": 5, "defaultValue": 50 }],
    "surface": { "fn": "barrier*(1-x*x)^2+10*y*y", "xRange": [-1.2, 1.2], "yRange": [-0.75, 0.75], "steps": 14 },
    "points": [
      { "position": [-1, 0, 0], "label": "Reaktan" },
      { "position": [0, 0, "barrier"], "label": "Puncak penghalang" },
      { "position": [1, 0, 0], "label": "Produk" }
    ],
    "readouts": [{ "label": "Penghalang", "expression": "barrier", "unit": "kJ/mol" }, { "label": "Selisih energi", "expression": "0", "unit": "kJ/mol" }]
  }
}
```

## Padanan cetak dan bukti pembaca

- Cetak keadaan awal yang deterministik. Sebutkan parameter awal, waktu awal jika ada gerak, besaran/arah yang terlihat, nilai pembacaan dan satuannya. Tulis hubungan yang sama dalam teks atau tabel di `staticFallback` dan isi `staticMarkdown` di rujukan Diktat. Misalnya, pada konduksi di atas dengan $L=2$ m, $k=4$ W/(m K), dan beda suhu 100 K, laju 100 W dan fluks 200 W/m². Tambahkan satu pembanding bila membantu: pada $L=4$ m, laju menjadi 50 W.
- Untuk proses yang dimulai sebelum peristiwa, misalnya tumbukan, labeli nilai cetak sebagai keadaan awal dan sertakan pembanding sesudah kontak yang dihitung independen. Jangan mendeskripsikan hasil sesudah kontak seolah sudah muncul pada snapshot. Pada proyeksi, tulis informasi kedalaman yang hilang bila penafsiran bergantung padanya.
- Diktat V4 tetap selektif. Pertahankan profil A4 10,5 pt, maksimal 4 halaman bab atau 15 halaman UTS/UAS, dengan target 10 sampai 12 untuk UTS/UAS. Periksa PDF kanonis, label, satuan, kontras cetak dan pemenggalan. Ubah cakupan visual bila tata letak melampaui anggaran. Pertahankan pin sumber dan `sourceElementRefs` jika Diktat diturunkan dari Artikel.
- Minta reviewer independen memeriksa reader yang memuat checksum akhir di 380 px dan 1536 px. Uji 3D/2D, posisi/keterangan label, kesinambungan slider/waktu, reset, jangkauan sentuh, keyboard, gerak tereduksi, tema terang/gelap, LaTeX dan padanan statis. Cocokkan pratinjau admin dengan reader hanya bila keduanya benar-benar diperiksa.
- Simpan tujuan, sumber, ID visual, revisi, viewport, keadaan, hasil yang diharapkan, hasil aktual dan lokasi bukti di luar bundle. Gunakan `PASS`, `FAIL`, `NOT_APPLICABLE` atau `NOT_TESTED`. Catatan ini adalah QA editorial. Receipt logika, review semantik, dan receipt PDF kanonis tetap mengikuti gerbang profil MCP masing-masing.
