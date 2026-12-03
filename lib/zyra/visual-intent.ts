const visualTerms = "visualisasi(?:nya)?|visual interaktif|elemen visual|visual elemen|unsur visual|visualizations?|visualisations?|visual aids?|visuals?|grafik(?:nya)?|gambar(?:nya)?|graphs?|plots?|diagram(?:s|nya)?|bagan|flowcharts?|adegan 3d|3d scenes?";
const visualVerbs = "visualisasikan|divisualisasikan|visualize|visualise|plot|graph|gambar(?:kan|lah)?";
const visualRequest = new RegExp(
  `\\b(?:buat(?:kan)?|bikin(?:kan)?|tambahkan|tampilkan|sertakan|bubuhkan|pakai|gunakan|create|make|draw|show|include|add|generate)\\b(?:[^.!?;\\n]|\\.(?=\\d)){0,100}\\b(?:${visualTerms})\\b|\\b(?:visualisasikan|divisualisasikan|visualize|visualise|visual interaktif|elemen visual|visual elemen|unsur visual|visual aids?)\\b|^\\s*(?:${visualTerms})(?:\\s+(?:dong|please))?[.?!]?\\s*$`,
  "i",
);
// Plot and graph can be nouns. Recognize them as commands without treating a
// question such as "What does this graph mean?" as a request for a new visual.
const directVisualRequest = new RegExp(
  `(?:^|[.!?;\\n]\\s*|\\b(?:please|tolong|coba|bisakah|bisa(?:kah)?\\s+(?:kamu|anda)|(?:can|could|would|will)\\s+you|i\\s+(?:want|need)\\s+(?:you\\s+)?to)\\s+)(?:please\\s+)?(?:${visualVerbs})\\b`,
  "i",
);
const declinedVisual = new RegExp(
  `\\b(?:jangan|tidak\\s+(?:perlu|usah|ingin|mau)|tak\\s+usah|nggak\\s+(?:perlu|usah)|tanpa|do\\s+not|don['’]t|no(?:\\s+need\\s+(?:to|for))?|without|avoid|omit|skip)\\s+(?:(?:buat(?:kan)?|bikin(?:kan)?|tampilkan|sertakan|bubuhkan|pakai|gunakan|membuat|menambahkan|menggunakan|create|make|draw|show|include|add|generate|use|using|creating|making|drawing|showing|including|adding|generating|render|a|an|the|any|new|another|more|sebuah|suatu|lagi|saya)\\s+){0,6}(?:${visualTerms}|${visualVerbs})\\b`,
  "i",
);
const textOnly = /\b(?:text|teks|words|kata(?:-kata)?)\s+(?:only|saja)\b|\b(?:hanya|cuma|cukup)\s+(?:(?:gunakan|pakai|dengan|penjelasan|jelaskan|jawab)\s+){0,3}(?:teks|kata-kata)\b|\b(?:only|just)\s+(?:(?:use|using|plain|in|explain|with|answer)\s+){0,3}(?:text|words)\b/gi;
const negatedTextOnly = /\b(?:jangan|do\s+not|don['’]t)\s+(?:(?:just|only|use|using|explain|in|with|plain|hanya|cuma|pakai|gunakan|jelaskan|jawab|dengan)\s+){0,6}$/i;

export function declinesZyraVisual(text: string): boolean {
  if (declinedVisual.test(text)) return true;
  return [...text.matchAll(textOnly)].some((match) =>
    !negatedTextOnly.test(text.slice(Math.max(0, match.index - 80), match.index)),
  );
}

export function requestsZyraVisual(text: string): boolean {
  return !declinesZyraVisual(text) && (visualRequest.test(text) || directVisualRequest.test(text.trimStart()));
}
