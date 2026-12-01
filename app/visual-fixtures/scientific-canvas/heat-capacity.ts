import { FunctionPlotCanvasSchema } from "@/lib/zyra/canvas/contracts";

// Regression from a calorimetry exercise: at 0.64 g, changing C from 5.4 to 2.7
// raises the endpoint from about 23.2 to 24.3 °C, outside the old default fit.
export const heatCapacityCanvas = FunctionPlotCanvasSchema.parse({
  version: "zyra-learning-canvas-v1",
  type: "function_plot",
  title: "Uji pengaruh kapasitas kalor",
  purpose: "Pada massa belerang tetap, bandingkan suhu akhir untuk beberapa kapasitas kalor total.",
  altText: "Suhu akhir naik terhadap massa belerang; kenaikannya lebih besar jika kapasitas kalor lebih kecil.",
  domain: { min: 0, max: 0.64, unit: "g", sampleCount: 100 },
  yRange: { min: 22, max: 24.5 },
  variables: [{ id: "C", min: 2.7, max: 10.8, unit: "kJ/°C", label: "Kapasitas kalor total", defaultValue: 5.4 }],
  controls: [{ variableId: "C", min: 2.7, max: 10.8, step: 0.1, unit: "kJ/°C", label: "Kapasitas kalor total", presets: [2.7, 5.4, 10.8] }],
  series: [{ id: "temp", label: "Suhu akhir", expression: "22.1+297.6*x/(32.06*C)", unit: "°C" }],
  fallback: {
    summary: "Dengan 0,64 g belerang, suhu akhir untuk kapasitas kalor 5,4 kJ/°C sekitar 23,2 °C.",
    columns: [{ id: "x", label: "Massa belerang", unit: "g" }, { id: "temp", label: "Suhu akhir", unit: "°C" }],
    rows: [["0", "22.1"], ["0.64", "23.2"]],
  },
});
