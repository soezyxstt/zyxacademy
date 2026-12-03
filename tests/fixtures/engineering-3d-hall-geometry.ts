import type { SceneFrame } from "@/lib/assessment-ui-sdk/scene-3d-geometry";
import { add, cross, dot, mul, type Vec3 } from "@/lib/assessment-ui-sdk/scene-3d-model";
import { fieldMicrotesla, lessons, wireProbe } from "@/tests/visual/engineering-3d-prototype/lessons";

const wireAxis: Vec3 = [0, 1, 0];
const normalLabel = "\\hat n";

function sensorAxis(tangent: Vec3, alongWire: boolean) {
  return alongWire ? wireAxis : tangent;
}

export function signedHallMicrotesla(radius: number, reversed: boolean, alongWire: boolean) {
  const { tangent } = wireProbe(radius, false);
  const field = mul(tangent, (reversed ? -1 : 1) * fieldMicrotesla(radius));
  return dot(field, sensorAxis(tangent, alongWire));
}

export function hallProbeFrame(radius: number, reversed: boolean, flat: boolean, alongWire: boolean): SceneFrame {
  const frame = lessons.wire.frame(radius, reversed, flat);
  const { point, radial, tangent } = wireProbe(radius, flat);
  const normal = sensorAxis(tangent, alongWire);
  const origin = add(point, mul(radial, 0.29));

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
    const tip = add(origin, mul(normal, 0.83));
    frame.marks.push(
      { kind: "line", points: [origin, tip], paint: "success", width: 2.7, arrow: true },
      { kind: "text", position: tip, label: normalLabel, paint: "success" },
    );
  }
  return frame;
}
