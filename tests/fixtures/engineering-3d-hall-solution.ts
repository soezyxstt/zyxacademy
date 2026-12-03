import type { AssessmentUiSpec } from "@/lib/assessment-ui-sdk/schema";
import { hallInspectionBlockId } from "./engineering-3d-hall-review";

export type HallReviewSolution = { correctIndex: number; explanation: AssessmentUiSpec };


export const hallSolution: HallReviewSolution = {
  correctIndex: 1,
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
              content: "Point your right thumb along the current. Your fingers curl in the direction of the field. The probe measures the component $\\vec B \\cdot \\hat n$ along its positive axis $\\hat n$. When you reverse the supply, the field points opposite that axis, so you get a negative reading.",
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
              content: "The probe reads **−20 µT**. A reading of +20 µT accounts for the probe's move but keeps the original field direction. A reading of −40 µT accounts for the reversed current but leaves the probe at 5 cm.",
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
