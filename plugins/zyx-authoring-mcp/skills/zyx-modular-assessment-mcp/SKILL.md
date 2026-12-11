---
name: zyx-modular-assessment-mcp
description: Membuat atau memperbarui kuis, tryout, soal tunggal dan pembahasan modular dalam Bahasa Indonesia dan Inggris melalui MCP dan Assessment UI-SDK.
---

# Kuis, Tryout, dan Pembahasan Modular via MCP

<!-- BEGIN:environment-connection -->
Gunakan koneksi MCP `zyx-stg` untuk environment `staging` di endpoint `https://app-staging.zyxacademy.com/api/mcp/authoring` (`pluginVersion: "0.8.1"`, `bootstrapProtocol: 1`). Jangan gunakan koneksi Zyx dari environment lain. Verifikasi identitas koneksi sebelum melakukan perubahan.

Panggil nama tool dari `tools/list`. Nama bertitik di skill ini merujuk ke operasi; nama panggilan biasanya mengganti titik dengan `_`, seperti `admin_environment`. Pengecualian: `authoring.get_solution_collection_review_context` memakai `authoring_solution_review_context`. Pertahankan nama bertitik pada argumen `operation` serta identitas konfirmasi dan receipt.
<!-- END:environment-connection -->

Jika akses kedaluwarsa atau izin kurang, ikuti [pemulihan koneksi](../zyx-operation-recovery/SKILL.md#koneksi-oauth) pada environment yang sama. Untuk mutu bahasa penjelasan, gunakan [bahasa-ajar](../bahasa-ajar/SKILL.md) (Bahasa Indonesia) atau [instructional-language](../instructional-language/SKILL.md) (Bahasa Inggris).

## Kapan memakai skill ini

Gunakan jalur modular ini untuk:
- Membuat atau memperbarui kuis (`kind: "quiz"`) maupun tryout (`kind: "tryout"`) secara langsung.
- Untuk esai tryout, atur `acceptsFile: true` agar siswa bisa menjawab dengan PDF, PNG, JPEG, atau WebP. Hilangkan properti itu pada perubahan lain agar pengaturan tetap sama.
- Menambah atau mengubah **1 soal** tanpa mengirim ulang seluruh kuis atau tryout.
- Memperbarui atau menambal (`patch`) **khusus pembahasan 1 soal** dengan blok Assessment UI-SDK.

Jangan jalankan `workflow.start`, `assessment.validate_quiz_draft`, atau seremoni preflight berlapis jika tugas cukup memakai 4 tool modular berikut.

## 4 Tool Modular (Ringkas & Hemat Token)

1. `authoring.upsert_assessment` (`authoring_upsert_assessment`, scope `authoring:stage`): buat atau perbarui kuis atau tryout dalam 1 panggilan (`courseId`, `kind`, `id` opsional, `title`, `status`, `questions` opsional).
2. `authoring.list_assessment_questions` (`authoring_list_assessment_questions`, scope `authoring:read`): lihat daftar ringkas soal (`id`, `order`, `type`, `promptPreview`, `hasExplanation`, `hasExplanationUi`, `hasPromptUi`). Tambahkan `includeFull: true` hanya bila perlu membaca isi penuh.
3. `authoring.upsert_question` (`authoring_upsert_question`, scope `authoring:stage`): tambah atau perbarui 1 soal (`multiple_choice`, `multiple_choices`, `short_answer`, atau `essay`) beserta `promptUi` dan/atau `explanationUi`. Jika hanya mengirim UI-SDK spec, server otomatis menurunkan teks markdown fallback.
4. `authoring.update_question_explanation` (`authoring_update_question_explanation`, scope `authoring:stage`): perbarui **hanya pembahasan** 1 soal berdasarkan `questionId` tanpa menyentuh prompt, opsi, kunci jawaban, atau soal lain.

Baca resource `ui://zyx-authoring/modular-assessment-sdk.md` bila butuh pengingat ringkas katalog blok dan operasi patch.

## Judul dan soal dua bahasa

Untuk konten baru, isi `title` dalam Bahasa Indonesia dan `titleEn` dalam Bahasa Inggris. Isi `english: { prompt, options, explanation }` pada tiap soal, termasuk soal inline. Isi `options` dengan jumlah dan urutan yang sama dengan opsi Indonesia. Gunakan `null` pada slot yang memakai teks Indonesia. Kunci dan nilai yang diterima tetap di field dasar. Seluruh isi yang membocorkan jawaban tetap berada di pembahasan kedua bahasa.

Untuk kuis/tryout lama, baca soal dengan `includeFull: true` lalu kirim `id` yang sama untuk pembaruan judul dan `questionId` yang sama untuk satu soal. `english` pada upsert mengganti overlay yang dikirim. Jika field dihilangkan, terjemahan bertahan pada teks dasar yang tidak berubah. `english: null` pada upsert menghapus seluruh overlay. Untuk mengubah atau menghapus hanya pembahasan Inggris, pakai `authoring.update_question_explanation` dengan `english: { explanation }` atau `english: null`. Gunakan schema aktif dan periksa isi kedua bahasa setelah simpan.

## Assessment UI-SDK v1 (`promptUi` & `explanationUi`)

Gunakan `{ version: 1, layout: "standard" | "compact", blocks: [...] }`; `layout` opsional. Baca schema tiap visual pada kontrak live, jangan menebak isi `spec` dari nama blok. Artikel V5 dan Diktat V4 memakai katalog bersama melalui visual `learning_ui` di [skill Product](../zyx-product-bundle-mcp/SKILL.md#ui-sdk-dan-visual-belajar), dengan batas jenis dan padanan cetak sendiri.

Susun `blocks` sesuai kebutuhan soal; tidak ada komponen yang wajib dipakai jika soal sederhana (boleh 1 blok `markdown` saja):
- `markdown`: narasi teks dan rumus KaTeX (`$...$`, `$$...$$`).
- `steps`: pembahasan multi-langkah (otomatis tampil paginated di sisi siswa; sertakan hanya bila soal memang butuh beberapa tahap).
- `collapsible`: bagian lipat opsional (`variant`: `hint`, `derivation`, `detail`, `note`).
- `callout`: sorotan (`tone`: `info`, `tip`, `warning`, `formula`, `mistake`).
- `formula_card`: kartu rumus utama dengan `latex` dan `note` opsional.
- `image`: gambar atau diagram dengan `src`, `alt`, `caption` opsional.
- `graph`: grafik 2D interaktif (`spec` dengan `initialFormula` atau spesifikasi kanvas belajar).
- `scene_3d`: pilihan awal untuk model interaktif yang terbantu kedalaman. Isi `spec.summary`, `defaultView: "3d"`, dan `view2d` dengan bidang, judul serta keterangan bermakna. Gunakan `profile` untuk benda putar dan kalor, atau `xy`, `xz`, `yz` untuk proyeksi ruang. Ikuti schema live dan [visual-teknik](../visual-teknik/SKILL.md).
- `interactive_visual`: visual & simulasi interaktif (`kind`: `canvas`, `document`, `chart`, `flowchart`, `vibration`, `kinematics`, `statics`, `thermo`).

`id` pada tiap blok dan langkah bersifat opsional; server membuat ID deterministik otomatis bila dikosongkan.

Untuk review materi, gunakan [cakupan visual dan review hasil render](../zyx-product-bundle-mcp/SKILL.md#cakupan-visual-dan-review-hasil-render). Petakan langkah penting per soal dan letakkan visual penalaran di `explanationUi` tepat di langkah terkait; visual prompt dan visual pembahasan punya fungsi berbeda. Render kandidat yang sama dalam reader pembahasan sebenarnya dan cek HP/desktop serta keadaan alternatif sebelum menyatakan pekerjaan visual lolos.

## Patch Modular Per Soal

Saat memperbarui pembahasan yang sudah ada lewat `authoring.update_question_explanation`, pilih mode paling hemat:
- **Ganti penuh**: kirim `explanationUi` baru.
- **Patch parsial (`patch`)**: kirim satu operasi (`replace_all`, `upsert_block` dengan `afterBlockId` opsional, `remove_block`, `upsert_step`, atau `remove_step`) agar blok lain tetap utuh.

## Aturan Penulisan

- Jangan memakai em dash atau en dash di mana pun dalam prompt, opsi, maupun pembahasan; gunakan koma, titik koma, tanda kurung, atau kata `sampai`.
- Pastikan seluruh rumus, satuan, dan perhitungan diverifikasi sebelum disimpan.
- Pecah solusi bertahap menurut keputusan dan alasannya. Lipat rincian tambahan tanpa menyembunyikan syarat yang perlu untuk memahami langkah utama.
- Setiap visual harus menjawab tujuan belajar, memakai model dan rentang yang sah, serta menjelaskan tindakan dan hasil yang perlu diamati. Pakai 2D untuk konsep planar, bagan alur atau perbandingan data jika kedalaman tidak membantu. Gunakan notasi matematika yang didukung pada label. Tulis instruksi kontrol dan interpretasi dalam paragraf pendek dengan suara tutor sebaya. Simulasi bukan bukti kebenaran hanya karena schema lolos.
- Simpan jawaban, petunjuk yang membocorkan jawaban dan keadaan akhir solusi hanya dalam `explanationUi`; jangan memasukkannya ke `promptUi` atau aset prompt.

Publikasi awal yang langsung dapat dikerjakan dapat memberi notifikasi kepada siswa dengan pendaftaran aktif pada mata kuliah tersebut. Simpan sebagai draf jika belum siap diumumkan. Edit soal atau pembahasan bukan publikasi baru. Untuk publikasi awal yang dijadwalkan, notifikasi hanya dapat dikirim setelah waktu buka. Jadwal yang jauh diperiksa berkala. Jika jadwal terbit diedit, pekerjaan yang menyimpan waktu lama dibatalkan dan penjadwalan ulang tidak dijamin. Antrean awal dan pengiriman push diupayakan, tetapi keberhasilan publikasi tidak menjamin push diterima.
