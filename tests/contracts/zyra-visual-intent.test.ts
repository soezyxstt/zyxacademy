import { describe, expect, test } from "bun:test";
import { declinesZyraVisual, requestsZyraVisual } from "@/lib/zyra/visual-intent";

describe("Zyra visual intent", () => {
  test.each([
    "Jangan buat visualisasi, jelaskan dengan teks saja",
    "Tidak perlu grafik. Jelaskan konsepnya.",
    "Tanpa diagram, cukup jelaskan hubungan variabelnya.",
    "Jangan gambarkan ulang soal ini.",
    "Hanya gunakan teks untuk menjelaskan grafik ini.",
    "Do not draw a graph, use text only.",
    "Don't make a new visual. Explain the result.",
    "No need for diagrams, please.",
    "Without any visual aids, explain the concept.",
    "Just use words to explain the graph.",
    "Please explain in plain text only.",
  ])("honors explicit visual opt-out: %s", (text) => {
    expect(declinesZyraVisual(text)).toBe(true);
    expect(requestsZyraVisual(text)).toBe(false);
  });

  test.each([
    "Buat grafik y = x^2",
    "Buat fungsi y = 0.5x sebagai grafik",
    "Tolong gambarkan grafik fungsi ini",
    "Gambarkan diagram benda bebas",
    "Bisa kamu gambarkan hubungan kedua variabel?",
    "visualisasikan",
    "visual interaktif",
    "Plot y = x^2",
    "Graph y = sin(x)",
    "Can you plot the heat exchanger temperature profile?",
    "Could you please graph this function?",
    "Show y = 0.5x in a graph.",
    "Don't just explain; plot y = x^2",
    "Jangan cuma jelaskan, tolong gambarkan hubungan ini.",
    "Don't use only text, draw a graph.",
    "Jangan gunakan teks saja, buat grafiknya.",
  ])("recognizes an explicit visual request: %s", (text) => {
    expect(declinesZyraVisual(text)).toBe(false);
    expect(requestsZyraVisual(text)).toBe(true);
  });

  test.each([
    "What does this graph mean?",
    "I don't understand this plot.",
    "Jelaskan gambar ini.",
    "Mengapa volume berubah?",
    "Please explain the plot in this question.",
  ])("does not treat a reference to a visual as a new request: %s", (text) => {
    expect(declinesZyraVisual(text)).toBe(false);
    expect(requestsZyraVisual(text)).toBe(false);
  });
});
