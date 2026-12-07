---
name: zyx-content-revisions
description: Mengedit Idea, Artikel, Diktat, Flashcard, dan Pembahasan tersimpan secara granular dalam satu langkah tanpa bundle, serta memigrasikan draft bundle lama ke entitas non-bundle.
---

# Revisi Konten Akademik Zyx (Direct Entity)

Semua konten akademik tersimpan (Idea, Artikel, Diktat, Flashcard, dan Pembahasan) kini diedit langsung per entitas di database tanpa perlu `create_revision`, `patch_revision`, `plan_release`, atau arsip ZIP bundle.

<!-- BEGIN:environment-connection -->
Gunakan koneksi MCP `zyx-stg` untuk environment `staging` di endpoint `https://app-staging.zyxacademy.com/api/mcp/authoring` (`pluginVersion: "0.8.1"`, `bootstrapProtocol: 1`). Jangan gunakan koneksi Zyx dari environment lain. Verifikasi identitas koneksi sebelum memulai run atau melakukan staging.

Panggil nama tool dari `tools/list`. Nama bertitik di skill ini merujuk ke operasi; nama panggilan biasanya mengganti titik dengan `_`, seperti `admin_environment`. Pengecualian: `authoring.get_solution_collection_review_context` memakai `authoring_solution_review_context`. Pertahankan nama bertitik pada argumen `operation` serta identitas konfirmasi dan receipt.
<!-- END:environment-connection -->

Jika akses kedaluwarsa atau izin kurang, ikuti [pemulihan koneksi](../zyx-operation-recovery/SKILL.md#koneksi-oauth) pada environment yang sama.

## Verifikasi environment dan izin

1. Panggil `admin.environment` dan `admin.capabilities` untuk memastikan target environment serta scope OAuth aktif (`authoring:read`, `authoring:stage`, `authoring:publish`, `authoring:withdraw`). Jika perlu memeriksa kompatibilitas protokol, panggil `workflow.get_playbook` dengan `skill: "zyx-idea-bundle-mcp"` atau `skill: "zyx-product-bundle-mcp"`, `bootstrapProtocol: 1`, `pluginVersion: "0.8.1"`.
2. Gunakan `expectedRevision` yang dikembalikan saat baca (`get` / `get_outline` / `get_block`) agar edit tidak saling menimpa. Jika muncul `REVISION_CONFLICT`, baca ulang entitas terbaru sebelum mencoba lagi.

## Edit cepat 1 paragraf atau 1 item (langsung live)

Jika entitas sudah berstatus `published` dan scope `authoring:publish` dimiliki, edit kecil lewat tool patch langsung memperbarui konten live setelah validasi server dan menyimpan snapshot sebelum/sesudah ke `audit_mutasi` (tanpa memutus slug atau progres baca siswa).

| Jenis konten | Langkah baca hemat konteks | Tool edit granular |
| --- | --- | --- |
| **Artikel (1 paragraf / blok)** | `article.list` -> `article.get_outline` -> `article.get_block` | `article.patch_block` dengan `replaceText: { find, replace }` atau `partId` + `partMarkdown` |
| **Artikel (bagian / metadata / visual)** | `article.get_outline` | `article.upsert_section` atau `article.upsert` |
| **Diktat** | `diktat.list` -> `diktat.get` | `diktat.patch` dengan `replaceText: { find, replace }` |
| **Flashcard** | `flashcard.list_sets` -> `flashcard.get_set` | `flashcard.upsert_card` (bisa `replaceFront`/`replaceBack` atau `remove: true`) |
| **Pembahasan mandiri** | `solution.list` -> `solution.get` (`outlineOnly: true` lalu `itemId`) | `solution.patch_item` (`itemId`, opsional `stepId`, `replaceText`, atau `item` penuh) |
| **Idea** | `idea.list` -> `idea.get` | `idea.upsert`, `idea.upsert_relation`, `idea.upsert_section` |

### Contoh edit 1 paragraf di Artikel

```json
{
  "articleId": "art-123",
  "expectedRevision": "a1b2c3d4e5f6g7h8i9j0k1l2",
  "blockId": "blk-456",
  "replaceText": {
    "find": "turunan parsial terhadap waktu",
    "replace": "turunan parsial terhadap posisi"
  },
  "reason": "Perbaiki variabel turunan pada paragraf 2"
}
```

Aturan keamanan `replaceText`:
- Jika `find` tidak ditemukan -> `TEXT_TARGET_NOT_FOUND`.
- Jika `find` cocok lebih dari satu kali -> `TEXT_TARGET_AMBIGUOUS` (berikan konteks kalimat lebih panjang atau set `replaceAll: true`).
- Untuk blok V4/V5 yang memiliki `parts`, server otomatis mempertahankan payload visual/worked example/formative check dan memvalidasi ulang `parts` dengan `articlePartsSchema`.

Untuk pedoman penulisan dan visual saat merevisi, tetap ikuti [bahasa-ajar](../bahasa-ajar/SKILL.md), [instructional-language](../instructional-language/SKILL.md), [visual-teknik](../visual-teknik/SKILL.md), dan [zyx-product-bundle-mcp](../zyx-product-bundle-mcp/SKILL.md).

## Migrasi konten dan draft bundle lama

1. **Konten published lama** (Idea, Artikel, Diktat, Flashcard, Pembahasan) sudah berada di tabel relasional database dan langsung siap diedit dengan tool di atas.
2. **Draft bundle lama yang belum terbit**:
   - Panggil `content.migration_status` (opsional `courseId`) untuk melihat daftar `pendingBundleDrafts`.
   - Panggil `content.migrate_bundle_draft` dengan `importId` untuk mematerialisasi isi draft ZIP menjadi entitas draft non-bundle dan menandai import lama sebagai `withdrawn`.
3. Tool pembuatan bundle baru (`authoring.create_idea_draft`, `authoring.submit_idea_bundle`, `authoring.create_product_draft`, `authoring.submit_product_bundle`) sudah dinonaktifkan (`BUNDLE_AUTHORING_DISABLED`). Tool baca arsip (`authoring.list_imports`, `authoring.get_import`) tetap tersedia secara read-only untuk histori.
