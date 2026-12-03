import type { AssessmentUiSpec } from "@/lib/assessment-ui-sdk/schema";
import { hallInspectionBlockId, type HallOrientation } from "./engineering-3d-hall-review";

export type HallReviewSolution = { correctIndex: number; explanation: AssessmentUiSpec };

export function resolveHallSolution(orientation: HallOrientation): HallReviewSolution {
  const axisAlongPositiveZ = orientation === "reverse";
  const sign = axisAlongPositiveZ ? "+" : "−";
  const otherSign = axisAlongPositiveZ ? "−" : "+";
  return {
    correctIndex: axisAlongPositiveZ ? 0 : 1,
    explanation: {
      version: 1,
      blocks: [
        {
          id: "hall-reasoning",
          type: "steps",
          steps: [
            {
              id: "hall-sign",
              title: "Track the sign",
              blocks: [{
                id: "hall-sign-reason",
                type: "markdown",
                content: `Point your right thumb down with the final current. At the probe on the $+x$ side, your fingers curl toward $+z$. The probe measures the component along its positive axis, which points along ${axisAlongPositiveZ ? "$+z$" : "$-z$"}. The field points ${axisAlongPositiveZ ? "along" : "opposite"} that axis, so you get a ${axisAlongPositiveZ ? "positive" : "negative"} reading.`,
              }],
            },
            {
              id: "hall-magnitude",
              title: "Work out the magnitude",
              blocks: [{
                id: "hall-magnitude-reason",
                type: "markdown",
                content: "We can use the long-wire model away from the wire ends and return path. At fixed current magnitude, $|B| = \\mu_0 |I|/(2\\pi r)$, where $r$ is the distance from the wire axis. The move from 5 cm to 10 cm doubles $r$, so the field magnitude drops from 40 µT to 20 µT.",
              }],
            },
            {
              id: "hall-reading",
              title: "Combine sign and magnitude",
              blocks: [{
                id: "hall-reading-reason",
                type: "markdown",
                content: `The probe reads **${sign}20 µT**. A reading of ${otherSign}20 µT accounts for the probe's move but uses the original field direction. A reading of ${sign}40 µT accounts for the reversed current but leaves the probe at 5 cm.`,
              }],
            },
          ],
        },
        {
          id: hallInspectionBlockId,
          type: "markdown",
          content: "Start at 5 cm. Reverse the supply and check the sign before you change the distance. Then move the probe to 10 cm and check what happens to the magnitude. What does it read if you turn the probe axis to line up with the wire?",
        },
        {
          id: "hall-source",
          type: "markdown",
          content: "[OpenStax University Physics, §12.2](https://openstax.org/books/university-physics-volume-2/pages/12-2-magnetic-field-due-to-a-thin-straight-wire)",
        },
      ],
    },
  };
}

export const hallSolution = resolveHallSolution("forward");
