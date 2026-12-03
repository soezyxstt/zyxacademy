export type HallOrientation = "forward" | "reverse";

export function hallOrientation(value: unknown): HallOrientation {
  return value === "reverse" ? "reverse" : "forward";
}

export function oppositeHallOrientation(orientation: HallOrientation): HallOrientation {
  return orientation === "forward" ? "reverse" : "forward";
}

export const hallInspectionBlockId = "hall-compare-prediction";

export const hallQuiz = {
  id: "hall-probe-quiz",
  questionId: "hall-probe-dc-reversal",
  courseId: "engineering-electromagnetics-fixture",
  title: "Hall probe near a straight wire",
  prompt: "A long straight wire carries 10 A upward. At 5 cm from the wire axis, the magnetic field has a magnitude of 40 µT. You reverse the DC supply at the same current magnitude and move the Hall probe straight out to 10 cm without turning it. Inspect the final setup to find the probe’s positive axis. What signed reading does the probe report?",
  options: ["+20 µT", "−20 µT", "−40 µT", "+40 µT"],
};
