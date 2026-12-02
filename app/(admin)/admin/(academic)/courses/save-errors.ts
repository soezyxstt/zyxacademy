// Keep the server action's existing error strings for older clients.
export const courseSaveErrors = {
  invalidSlug: "ID Mata Kuliah harus alfanumerik huruf kecil dan strip (slug)",
  missingTitle: "Nama mata kuliah tidak boleh kosong",
  missingCategory: "Kategori tidak boleh kosong",
  lockedMetadata: "Kategori dan deskripsi belum dapat diubah untuk mata kuliah ini.",
  invalidCategory: "Kategori tidak valid. Pilih dari daftar yang tersedia.",
  invalidPricing: "Pilih kategori akses yang valid dan pastikan waktu akhir setelah waktu mulai.",
  alreadyExists: "ID Mata Kuliah sudah terdaftar",
  saveFailed: "Terjadi kesalahan saat menyimpan mata kuliah",
} as const;

export const courseSaveErrorKeys = new Map<string, string>([
  [courseSaveErrors.invalidSlug, "courses.validation.id"],
  [courseSaveErrors.missingTitle, "courses.validation.title"],
  [courseSaveErrors.missingCategory, "courses.validation.category"],
  [courseSaveErrors.lockedMetadata, "courses.errors.lockedMetadata"],
  [courseSaveErrors.invalidCategory, "courses.errors.invalidCategory"],
  [courseSaveErrors.invalidPricing, "courses.pricing.invalidAccess"],
  [courseSaveErrors.alreadyExists, "courses.errors.alreadyExists"],
]);
