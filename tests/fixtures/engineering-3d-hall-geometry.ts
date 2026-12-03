import type { SceneFrame } from "@/lib/assessment-ui-sdk/scene-3d-geometry";
import { add, cross, dot, mul, type Vec3 } from "@/lib/assessment-ui-sdk/scene-3d-model";
import { fieldMicrotesla, wireFrame, wireProbe } from "@/tests/visual/engineering-3d-prototype/lessons";

import type { HallOrientation } from "./engineering-3d-hall-review";

const sampleAngle = 0;
const wireAxis: Vec3 = [0, 1, 0];
const normalLabel = "\\hat n";

function sensorAxis(tangent: Vec3, alongWire: boolean, orientation: HallOrientation) {
  return alongWire ? wireAxis : mul(tangent, orientation === "reverse" ? -1 : 1);
}

export function signedHallMicrotesla(radius: number, reversed: boolean, alongWire: boolean, orientation: HallOrientation) {
  const { tangent } = wireProbe(radius, false, sampleAngle);
  const field = mul(tangent, (reversed ? -1 : 1) * fieldMicrotesla(radius));
  return dot(field, sensorAxis(tangent, alongWire, orientation));
}

export function hallProbeFrame(
  radius: number, reversed: boolean, flat: boolean, alongWire: boolean, orientation: HallOrientation, geometryOnly = false,
): SceneFrame {
  const frame = wireFrame(radius, reversed, flat, { angle: sampleAngle, geometryOnly });
  const { point, radial, tangent } = wireProbe(radius, flat, sampleAngle);
  const normal = sensorAxis(tangent, alongWire, orientation);
  const origin = geometryOnly ? point : add(point, mul(radial, 0.29));

  if (geometryOnly) {
    const axisOrigin: Vec3 = [-1.8, -1.57, 0.7];
    const axes: { tip: Vec3; label: string }[] = [
      { tip: add(axisOrigin, [0.90, 0, 0]), label: "+x" },
      // The scene projector reflects z. This arrow identifies the physical positive z direction.
      { tip: add(axisOrigin, [0, 0, -0.94]), label: "+z" },
      { tip: add(axisOrigin, [0, 0.93, 0]), label: "+y" },
    ];
    for (const { tip, label } of axes) {
      frame.marks.push(
        { kind: "line", points: [axisOrigin, tip], paint: "muted", width: 1.4, arrow: true },
        { kind: "text", position: tip, label, paint: "muted" },
      );
    }
    frame.marks.push({ kind: "line", points: [[0, point[1], 0], point], paint: "muted", width: 1.6 });
  }

  if (!flat) {
    const side = cross(normal, radial);
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([dx, dy]) =>
      add(point, add(mul(radial, 0.12 * dx), mul(side, 0.15 * dy))),
    );
    frame.marks.push({ kind: "face", points: corners, paint: "success", opacity: 0.8 });
  }

  if (flat && alongWire) {
    frame.marks.push({ kind: "text", position: origin, label: normalLabel + "\\,\\odot", paint: "success" });
  } else {
    const tip = add(origin, mul(normal, geometryOnly ? 1.2 : 0.83));
    frame.marks.push(
      { kind: "line", points: [origin, tip], paint: "success", width: 2.7, arrow: true },
      { kind: "text", position: tip, label: normalLabel, paint: "success" },
    );
  }
  return frame;
}
