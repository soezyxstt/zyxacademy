---
name: zyx-content-revisions
description: Merevisi Idea dan Product belajar dengan ID stabil, termasuk menambah bahasa Inggris pada Idea V2/V3 dan Product V3/V4/V5. Gunakan untuk edit Artikel, unit Diktat, flashcard atau Pembahasan; sumber baru, blog dan asesmen memakai workflow masing-masing.
---

# Revisi konten akademik Zyx

<!-- BEGIN:environment-connection -->
Gunakan koneksi MCP `zyx-stg` untuk environment `staging` di endpoint `https://staging.zyxacademy.com/api/mcp/authoring` (`pluginVersion: "0.8.1"`, `bootstrapProtocol: 1`). Jangan gunakan koneksi Zyx dari environment lain. Verifikasi identitas koneksi sebelum memulai run atau melakukan staging.

Panggil nama tool dari `tools/list`. Nama bertitik di skill ini merujuk ke operasi; nama panggilan biasanya mengganti titik dengan `_`, seperti `admin_environment`. Pengecualian: `authoring.get_solution_collection_review_context` memakai `authoring_solution_review_context`. Pertahankan nama bertitik pada argumen `operation` serta identitas konfirmasi dan receipt.
<!-- END:environment-connection -->

Jika akses kedaluwarsa atau izin kurang, ikuti [pemulihan koneksi](../zyx-operation-recovery/SKILL.md#koneksi-oauth) pada environment yang sama. Refresh OAuth tidak memperbarui bootstrap atau run authoring.

## Scope dan kontrak

Verifikasi target lewat `admin.environment`, lalu `admin.capabilities` domain `authoring` dengan `expectedEnvironment` dan `expectedOrigin`. Baca, edit, review dan rilis memakai scope `authoring:read`, `authoring:stage`, `authoring:review`, `authoring:publish`. Discovery tidak memberi izin; gunakan compact/target hanya bila schema server mendukungnya.

Pilih `kind: "idea"` atau `"product"`. Ambil `workflow.get_playbook` dengan `skill: "zyx-idea-bundle-mcp"` atau `skill: "zyx-product-bundle-mcp"`, tahap yang cocok, `bootstrapProtocol: 1`, `pluginVersion: "0.8.1"` dan kemampuan host nyata. Ikuti modul aktif; hentikan saat incompatible. Skill ini bukan ID bootstrap. Product tetap memerlukan Creator, Critic dan Student POV terpisah.

Protokol `authoring-revision` memakai bootstrap serta revisi tepat, tanpa `dryRun`, `requestKey`, `confirmationToken` atau field target environment. Artifact tersimpan memberi scope; tidak perlu Source Pack baru atau run lama. Pertahankan versi asal untuk edit biasa. Idea V2 menerima edit bahasa Inggris melalui `translations.en`; edit lengkap tersedia mulai Idea V3. Revisi Product belajar mulai V3. Upgrade Artikel V4 memakai operasi eksplisit di bawah.

Periksa kompatibilitas protokol lewat `workflow.get_playbook`. Untuk dukungan fitur, baca `productBundle.revisions.patch.operations` dan `productBundle.revisions.chapterArticleUpgrade` dari `workflow.get_contract` pada koneksi yang sama, dengan token eksekusi Product bila tersedia. Cocokkan tool dengan `tools/list`; saat merevisi artifact tersimpan, konteks dan tool yang diiklankan tetap menjadi acuan akses tanpa membuat Source Pack baru.

Jika hanya ada judul, pakai compact `authoring.list_imports` bila server mengiklankannya: isi `bundleType`, `courseId`/`chapterId` yang sudah diketahui, `query`, `statuses` dan `headsOnly: true`. Ikuti `cursor` hasil tanpa mengubah filter. Baca compact `authoring.get_import` untuk checksum; tambah `projections: ["inventory"]` saat perlu ID isi atau `["readiness"]` saat perlu cek rilis. Daftar dan metadata tidak menghitung readiness. Tanpa dukungan compact, pakai argumen lama `bundleType`/`limit` dan laporkan batas pencarian. Jangan menebak target atau meminta ID internal kepada pengguna.

## Baca dan edit unit yang tepat

1. Baca `authoring.get_edit_context` dengan `kind`, `importId`, `expectedRevision` teramati dan `bootstrapToken`. Buat draft melalui `authoring.create_revision` dari `baseImportId` dan checksum itu, atau lanjutkan draft revisi yang sudah ada. `entityIds: [id]` membatasi patch langsung pada satu entity.
2. Pakai `responseMode: "compact"` selama menulis dan `target` untuk isi satu unit dengan parent/jenis tepat. Tanpa target, compact hanya memberi identitas/dampak; review/readiness tetap `not_requested`.
3. Kirim `set`, `add`, `remove`, `move` melalui `authoring.patch_revision`. Gunakan ID stabil dan `beforeId` untuk urutan, bukan indeks array. Server mengelola scope, actor, versi, hash, proyeksi dan arsip.
4. Setelah write sukses, lanjutkan dengan `importId`, `revision` dan `execution` hasil server. Patch tanpa perubahan bisa mempertahankan identitas. Read harus cocok dengan kind/import/revision yang diminta; error tidak mengubah identitas terakhir.

Draft awal dari tool creation belum tentu punya lineage revisi. Ikuti `nextActions`; buat `create_revision` sebelum patch bila diminta. Pilih compact playbook/contract bila tersedia; kirim checksum hanya untuk isi modul/view yang sudah dibaca dan disimpan. Bootstrap, kompatibilitas dan token run tetap harus segar.

| Unit | `target` |
| --- | --- |
| Idea, relasi, provenance, learning section | `entityType` sesuai (`idea`, `relation`, `provenance`, `learning_section`) dan `entityId`; tanpa selector bertingkat |
| Artikel atau blok | `entityType: "article"`, `entityId`, lalu `sectionId`; tambahkan `blockId` hanya dengan section induknya |
| Unit Diktat | `entityType: "diktat"`, `entityId`, `unitId`; tanpa `sectionId`, `blockId` atau `itemId` |
| Item Pembahasan V5 | `entityType: "solution_collection"`, `entityId`, `itemId` |
| Flashcard/set atau dependensi | `entityType: "flashcard"`, `"flashcard_set"` atau `"dependency"`, dan `entityId` |

Contoh field: `parts[part-id].markdown` atau `steps[step-id].reasonMarkdown` pada unit yang mendukungnya. Selector ID memakai huruf, angka, underscore, titik dua atau tanda hubung, bukan angka indeks. Untuk ID valid lain, baca lalu ganti array bertipe induknya. Source material/chunk hanya dibaca; sumber baru mengikuti workflow sumber.

Untuk menambah atau mengubah visual UI SDK pada Artikel/Diktat, ikuti [panduan Product](../zyx-product-bundle-mcp/SKILL.md#ui-sdk-dan-visual-belajar) dan schema live `learning_ui`. Baca visual registry serta semua `visual_ref` yang terdampak. Pertahankan ID, tujuan belajar, `ui`, `staticFallback`, dan `staticMarkdown` Diktat yang sepadan. Gunakan patch Product yang diiklankan. Untuk model baru atau berubah, pakai [visual-teknik](../visual-teknik/SKILL.md), dengan 3D dan tampilan 2D tertaut apabila kedalaman membantu. Gunakan [bahasa-ajar](../bahasa-ajar/SKILL.md) untuk penjelasan singkat dan arahan kontrol. Periksa reader sesuai checksum akhir pada 380 px dan 1536 px; rekam QA editorial di luar bundle. Tinjau perubahan model atau nilai awal beserta padanan cetaknya, tanpa mengulang render PDF pada setiap edit.

### Rapikan cetak Diktat V4

Ikuti [panduan Diktat V4](../zyx-product-bundle-mcp/SKILL.md#diktat-v4-untuk-review-cepat). Jika unit besar meninggalkan ruang bawah, pecah menurut rumus atau keputusan metode. Pertahankan ID unit dan part yang masih merujuk ke isi yang sama, beri ID baru pada pecahan, dan tinjau `ideaIds` serta `sourceElementRefs` tiap unit. Jika nomor topik berubah, cocokkan tabel pilihan metode dan cek akhir UTS/UAS dengan urutan baru.

Periksa semua halaman dari PDF revisi final untuk edisi yang disertakan. Cek ruang bawah, pemenggalan, keterbacaan rumus dan tabel, serta skala visual. Pastikan isi `id` dan `en` terpisah, termasuk pada tabel, label visual, `staticMarkdown` dan `staticFallback`. Hapus instruksi kontrol web dari isi cetak.

### Tambah flashcard dengan pin Idea dan sumber

Pada contoh Gradien, buat `authoring.create_revision` dari import V5 dengan `kind: "product"`, `baseImportId`, `expectedRevision` dan `bootstrapToken`. Hilangkan `entityIds` agar bisa menambah ID baru. Ambil konteks penuh draft hasilnya. Dari `bundle.products`, ambil pin Idea published dan kutipan aktif yang mendukung kartu. Cocokkan ID, versi dan hash pada kartu dengan operasi dependensinya.

Contoh berikut adalah argumen lengkap `authoring.patch_revision` untuk satu kartu mandiri pada koleksi bawaan bab. Ganti token, import, checksum, course, bab dan nilai pin contoh dengan hasil pembacaan. Pertahankan satu prompt dan satu Idea. Server mengisi versi dan hash downstream pada pin baru.

```json
{
  "kind": "product",
  "importId": "draft-gradien",
  "expectedRevision": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "bootstrapToken": "token-product-aktif",
  "responseMode": "compact",
  "operations": [
    {
      "op": "add", "target": {"entityType": "flashcard", "entityId": "kartu-gradien"},
      "value": {
        "id": "kartu-gradien", "productType": "flashcard", "schemaVersion": "flashcard.v1",
        "courseId": "course-gradien", "chapterId": "chapter-gradien",
        "front": "Bagaimana mencari kenaikan keluaran dari gradien tetap dan langkah mendatar?",
        "back": "Kalikan gradien dengan langkah mendatar.", "atomic": true,
        "ideaLinks": [{"id": "idea-gradien", "version": 1, "semanticHash": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "weight": 1, "role": "primary"}],
        "sourceRefs": [{"sourceId": "sumber-garis", "version": 1, "checksum": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc", "excerptIds": ["kutipan-gradien"]}]
      }
    },
    {
      "op": "add", "target": {"entityType": "dependency", "entityId": "pin-kartu-idea"},
      "value": {
        "id": "pin-kartu-idea", "upstreamEntityType": "idea", "upstreamEntityId": "idea-gradien",
        "upstreamVersion": 1, "upstreamHash": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        "downstreamEntityType": "flashcard", "downstreamEntityId": "kartu-gradien", "freshness": "UP_TO_DATE"
      }
    },
    {
      "op": "add", "target": {"entityType": "dependency", "entityId": "pin-kartu-sumber"},
      "value": {
        "id": "pin-kartu-sumber", "upstreamEntityType": "source_material", "upstreamEntityId": "sumber-garis",
        "upstreamVersion": 1, "upstreamHash": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
        "downstreamEntityType": "flashcard", "downstreamEntityId": "kartu-gradien", "freshness": "UP_TO_DATE"
      }
    }
  ]
}
```

Baca revisi hasil dan pastikan kartu serta kedua pin muncul. Jika menambah kartu ke set eksplisit, sertakan `setId` dan patch daftar `cards` set pada request yang sama. Ikuti verifikasi dan review di bawah. Tambahkan kartu dalam revisi terpisah dari upgrade V4 ke V5.

### Upgrade Artikel V4 ke V5

1. Cari semua import aktif bab dengan `authoring.list_imports` dan baca inventaris setiap import. Periksa pasangan dari isi bundle dan pin Article, bukan judul Diktat. Mulai dari publikasi V4 terkini atau draft V4 yang belum pernah terbit.
   - **Satu Diktat turunan dalam import Artikel.** Upgrade Artikel dan Diktat V4 pasangan dalam draft yang sama. Dalam contoh Gradien, Artikel dan Diktat sudah memiliki ID pada cetak biru. Topik sudah memiliki `rumus-gradien` dan `cek-gradien`, serta Diktat sudah meringkas rumus di `unit-gradien`.
   - **Beberapa Diktat mandiri seperti pada bab Pertaksamaan dan Fungsi.** Identifikasi import yang memuat Artikel. Jika Diktat mandiri tersimpan di import terpisah, upgrade import Artikel saja dengan operasi Artikel di bawah. Satu Diktat turunan dalam import Artikel tetap ikut pola pasangan. Revisi tiap Diktat mandiri hanya jika isinya perlu berubah. Gunakan revisi V4 sendiri dengan registry visual sendiri dan tanpa `sourceArticleId` atau `sourceElementRefs`. Jika import Artikel sendiri berisi Diktat mandiri atau lebih dari satu Diktat, laporkan batas `chapterArticleUpgrade.eligible` dan hentikan upgrade in-place untuk import itu.
2. Fork import Artikel dengan `authoring.create_revision`. Kirim `kind: "product"`, `baseImportId`, `expectedRevision` dan bootstrap Product. Jika membatasi `entityIds`, sertakan Artikel dan Diktat pasangan yang akan diedit. Baca kembali draft hasilnya. Pertahankan ID, flashcard, set dan pin dependensi kartu lama. Jika mengubah jenis blok `explanation` lama, perbarui `explanationBlockIds` ke blok `explanation` lain dalam bagian yang sama.
3. Contoh berikut membentuk satu payload `authoring.patch_revision`. Muat ulang `tools/list` pada environment yang sama jika schema klien belum memuat `upgrade_article_v5`. `blueprint` adalah JSON **Complete chapter draft** dari `product/editorial`. `draft` adalah konteks penuh sesudah fork, dan `bootstrapToken` token Product aktif. Contoh menambah investigasi sebelum retrieval sambil mempertahankan ringkasan rumus yang sudah ada pada Diktat pasangan. Cocokkan ID, bagian, sumber dan isi dengan import nyata sebelum mengirim.

```js
const article = draft.bundle.products.find(product => product.id === "article-gradien");
const topic = article.sections.find(section => section.id === "topik-gradien");
const articleTarget = { entityType: "article", entityId: article.id };
const model = blueprint.products.find(product => product.id === article.id);
const visual = model.visuals.find(spec => spec.id === "visual_gradien");
const investigation = structuredClone(model.sections.find(section => section.id === topic.id)
  .blocks.find(block => block.id === "selidik-gradien"));
const workedStep = investigation.parts[3].steps[0];
workedStep.parts[0].id = "substitusi-gradien";

const operations = [
  { op: "upgrade_article_v5", target: articleTarget },
  { op: "add", target: articleTarget, field: "visuals[visual_gradien]", value: visual },
  {
    op: "add", beforeId: "cek-gradien",
    target: { ...articleTarget, sectionId: topic.id, blockId: investigation.id },
    value: { ...investigation, orderIndex: 0, ideaIds: topic.ideaIds, sourceRefs: topic.sourceRefs }
  },
  {
    op: "set", target: { ...articleTarget, sectionId: topic.id },
    field: "pedagogy.visualRequirement", value: { status: "required", visualIds: [visual.id] }
  }
];

const paired = draft.bundle.products.find(product =>
  product.productType === "diktat" && product.sourceArticleId === article.id);
if (paired) {
  const unit = paired.units.find(entry => entry.id === "unit-gradien");
  const unitTarget = { entityType: "diktat", entityId: paired.id, unitId: unit.id };
  const [, caption, substitution] = blueprint.products.find(product => product.id === paired.id).units[0].parts;
  operations.push(
    { op: "set", target: unitTarget, field: "sourceElementRefs",
      value: [...new Set([...unit.sourceElementRefs, "lihat-gradien", "contoh-gradien"])] },
    { op: "add", target: unitTarget, field: "parts[cetak-gambar]", value: { ...caption, id: "cetak-gambar" } },
    { op: "add", target: unitTarget, field: "parts[cetak-substitusi]", value: { ...substitution, id: "cetak-substitusi" } }
  );
}

const patch = {
  kind: "product", importId: draft.importId, expectedRevision: draft.revision,
  bootstrapToken, responseMode: "compact", operations
};
```

4. Dari hasil sukses, baca konteks penuh dan jalankan `authoring.plan_release`. Periksa blocker termasuk base yang sudah ditarik, dependensi eksternal ke edisi lama dan unit Diktat yang perlu review derivasi eksplisit. Verifikasi logika semua revisi rilis dan PDF kanonis setiap Diktat yang ikut dirilis. Periksa batas 4 halaman A4 per Diktat bab. Beri review revisi tepat, lalu replan. Jika ada revisi Diktat mandiri dalam rilis yang sama, sertakan import dan checksum masing-masing sebagai entry terpisah. Panggil `authoring.publish_release` dengan plan terbaru setelah rilis diizinkan.

## Tambah bahasa Inggris pada Product tersimpan

Baca `productBundle.languageAuthoring` dan schema Product yang diiklankan. Pilih import dan checksum yang sedang berlaku lalu buka revisi dengan ID stabil. Untuk overlay baru, kirim operasi seperti ini pada target Artikel yang sesuai.

```json
{
  "op": "set",
  "target": { "entityType": "article", "entityId": "article-gradien" },
  "field": "translations.en.title",
  "value": "Slope"
}
```

Operasi field tunggal mempertahankan terjemahan lain yang sudah ada. Untuk part dengan ID stabil, pakai selector seperti `parts[prediksi-gradien].translations.en.markdown` pada target blok. Gunakan schema tipe persis untuk opsi prosa yang sah. Pertahankan Bahasa Indonesia, formula, ID, urutan dan dependensi. Lanjutkan dari import dan checksum hasil patch untuk review isi kedua bahasa, bukti yang berlaku dan rilis dengan izin yang sesuai.

## Gagal atau respons hilang

Baca `category`, `diagnostics`, `nextAction`: perbaiki field pada error isi, akses/bootstrap pada error izin, dan runtime pada error layanan. Konflik meminta baca ulang serta rekonsiliasi, bukan checksum pengganti otomatis.

Periksa konteks dan `authoring.list_revisions` sebelum write kedua. Replay patch memakai import, checksum dan operasi asli, bukan successor. Jangan mengulang create/restore secara buta atau memakai `admin.operation_receipt` untuk protokol ini. Helper Idea/Product di `lib/authoring/*-authoring-client.ts` hanya membawa identitas sukses bagi agent dengan checkout/transport; tidak ada retry, review atau publikasi otomatis.

## Review, bukti dan rilis

Ambil `get_edit_context` penuh (`responseMode: "full"`, tanpa `target`). Panggil `authoring.plan_release` dengan `entries: [{ kind, importId, expectedRevision }]` dan `bootstrapTokens` tiap jenis. Periksa dampak, bukti batal dan blocker; review isi/sumber/alasan yang berubah secara independen. Kirim bukti profil melalui `authoring.review_revision`. Reuse eksplisit memakai `evidence.reuseUnchanged: true` dan `evidence.reuseToken` dari `reviewReuse.token` terbaru, hanya untuk keputusan reviewer yang masih berlaku.

Untuk Diktat turunan, periksa unit terdampak beserta `sourceElementRefs`. Bila maknanya masih benar setelah Artikel berubah, gunakan `derivedContentReviews` hanya bila kontrak mendukungnya, dengan hash Artikel baru, ID unit tepat dan alasan review nyata. Ini memerlukan `authoring:review` dan audit actor. Jangan mengubah kata secara asal untuk menghapus status stale. Review sebagian tidak menutup unit lain; verifikasi dan approval rilis tetap wajib.

Jika bukti cetak hilang atau runtime berubah setelah draft terbentuk, gunakan `patch_revision` dengan `refreshPrintEvidence: true` dan `operations: []` bila tersedia. Server memeriksa ulang bukti lalu menaikkan versi cetak yang perlu, tanpa edit isi palsu. Bila bukti masih cocok, hasil tetap no-op. Lanjutkan dari identitas hasil dan verifikasi ulang sebelum review/rilis.

Artikel belajar V4 dan V5, termasuk hasil upgrade, memakai `purpose: "logic"` secara bawaan pada `verify_product_bundle` dan `get_verification`. Struktur, rujukan, notasi dan model yang didukung dapat diperiksa tanpa browser, PNG atau PDF. Ikat review pedagogik ke receipt logika revisi tepat, periksa sumber, hitungan dan alasan, lalu kirim `sectionDecisions` yang mencakup setiap bagian Artikel. Jika Product merujuk Idea kandidat dalam rilis yang sama, panggil `authoring.prepare_revision_verification` dahulu. `not_started` atau plan berubah perlu request untuk tujuan dan identitas kini. Lima keputusan per item dan `expectedReviewVersion` terbaru hanya berlaku untuk Pembahasan V5 mandiri (`solution_collection`).

Jika rilis menyertakan Diktat V4, minta `purpose: "pdf"` dan ikuti `verification.pdf.execution` untuk memperoleh receipt PDF terpisah. Ikuti konfigurasi provider yang teramati pada koneksi aktif. Server memakai ulang target yang tetap cocok serta membuat ulang target yang berubah. Publikasi Diktat memerlukan byte PDF kanonis dan lineage kini. Artikel V4 atau V5 tanpa Diktat memakai bukti logika dan review. V2/V3 tetap memakai bukti profil lama.

Untuk penggantian Product V3 published dari lineage terpisah, ikuti [panduan Product](../zyx-product-bundle-mcp/SKILL.md#ganti-product-v3-published). Periksa pendahulu dan alias dalam plan, catat observasi browser desktop dan mobile, serta gunakan Fly untuk setiap Diktat. Jika memakai `replacesImportId`, ulangi nilainya saat publikasi.

Replan setelah review/verifikasi. Dengan publikasi yang sudah diizinkan, panggil `authoring.publish_release` memakai entry sama dan `expectedPlanHash` terbaru. Rilis atomik memeriksa ulang reviewer, revisi, dependensi dan bukti; kegagalan mempertahankan versi live lama. Patch sukses bukan approval.

Maksimal 16 entry dalam satu course; scope bab tetap. Sumber/kutipan harus admitted dan aktif. Product dependency dari import lain yang belum published tetap blocker. Perubahan konteks cetak dapat menaikkan versi bukti Diktat walau teksnya sama.

Restore memakai `historicalImportId/expectedRevision` dari riwayat serta `currentImportId/currentRevision` live, lalu tetap melewati review/bukti/rilis. Saat melanjutkan sesi, ambil bootstrap segar dan execution token lewat konteks tepat. Jika tool tidak tersedia, laporkan batas tanpa menebak field atau berpindah environment.
