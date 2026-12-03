import { describe, expect, test } from "bun:test";
import { XMLValidator } from "fast-xml-parser";
import { sampleCollision } from "../../../../../lib/assessment-ui-sdk/scene-3d-collision";
import { sceneCollisionTimeline } from "../../../../../lib/assessment-ui-sdk/scene-3d-geometry";
import { add, dot, mul, norm, resolveScene, sub } from "../../../../../lib/assessment-ui-sdk/scene-3d-model";
import { scene3dSpecSchema } from "../../../../../lib/assessment-ui-sdk/scene-3d-schema";
import { renderSvgFallback } from "../../engine/svg-fallback";
import { physCollisionLab as lab } from "./index";
import { COLLISION_TIME_SEC, DURATION_SEC, collisionTime, solveCollision } from "./model";

describe("FI1101 sphere collision mechanics", () => {
  test("conserves all components of momentum and recovers the normal energy loss", () => {
    for (const restitution of [0, 0.5, 1]) {
      for (const mass2 of [1, 2, 5]) {
        for (const impactFrac of [0, 0.5, 0.8]) {
          const model = solveCollision({ restitution, mass2, impactFrac });
          const expectedLoss = 0.5 * (2 * mass2 / (2 + mass2)) * (1 - restitution ** 2) * 16 * (1 - impactFrac ** 2);
          expect(norm(sub(model.momentumInitial, model.momentumFinal))).toBeLessThan(1e-11);
          expect(Math.abs(model.energyLost - expectedLoss)).toBeLessThan(1e-11);
          expect(Math.abs(model.energyInitial - model.energyFinal - expectedLoss)).toBeLessThan(1e-11);
          const normalSeparationSpeed = dot(sub(model.outgoing[1].velocity, model.outgoing[0].velocity), model.normal);
          expect(Math.abs(normalSeparationSpeed - restitution * model.normalApproachSpeed)).toBeLessThan(1e-11);

          const centerAtStart = model.centerOfMassAt(0);
          const centerVelocity = mul(model.momentumInitial, 1 / (2 + mass2));
          for (const time of [0, 0.5, 1, 1.35, 2]) {
            const expectedCenter = add(centerAtStart, mul(centerVelocity, time));
            expect(norm(sub(model.centerOfMassAt(time), expectedCenter))).toBeLessThan(1e-12);
          }
        }
      }
    }
  });

  test("touches at t = 1 s with a true 3D offset and scatters equal elastic masses at 90 degrees", () => {
    const model = solveCollision(lab.defaults);
    const [first, second] = model.bodiesAt(COLLISION_TIME_SEC);
    const [before1, before2] = model.bodiesAt(COLLISION_TIME_SEC - 0.001);
    const delta = sub(second.position, first.position);
    expect(norm(delta)).toBeCloseTo(first.radius + second.radius, 13);
    expect(norm(sub(before2.position, before1.position))).toBeGreaterThan(first.radius + second.radius);
    expect(Math.atan2(delta[2], delta[1])).toBeCloseTo(Math.PI / 6, 13);
    expect(Math.hypot(delta[1], delta[2])).toBeCloseTo(model.impactParameter, 13);
    expect(Math.abs(model.scatteringAngle! * 180 / Math.PI - 90)).toBeLessThan(1e-9);
    expect(Math.abs(model.energyInitial - model.energyFinal)).toBeLessThan(1e-11);

    const inelastic = solveCollision({ ...lab.defaults, restitution: 0.5 });
    expect(inelastic.energyLost).toBeCloseTo(4.5, 12);
    expect(inelastic.scatteringAngle! * 180 / Math.PI).toBeCloseTo(66.59, 2);
    expect(solveCollision({ ...lab.defaults, impactFrac: 0 }).scatteringAngle).toBeNull();
  });
});

describe("FI1101 campus lab scenes", () => {
  test("samples finite geometry and validates both SVG panels and the baseline across slider extremes", () => {
    for (const mass2 of [1, 6]) {
      for (const restitution of [0, 1]) {
        for (const impactFrac of [0, 0.85]) {
          for (const timeSec of [0, COLLISION_TIME_SEC, DURATION_SEC]) {
            const state = { mass2, restitution, impactFrac, timeSec };
            const scene = lab.sample(state, 0);
            JSON.stringify(scene, (_key, value: unknown) => {
              if (typeof value === "number" && !Number.isFinite(value)) throw new Error("Non-finite scene value");
              return value;
            });
            expect(XMLValidator.validate(scene.linked2d.svg)).toBe(true);
            expect(scene.linked2d.svg).toContain("Momentum setelah tumbukan");
            expect(scene.linked2d.svg).toContain("Energi kinetik (J)");
            expect(scene.linked2d.svg).not.toMatch(/NaN|Infinity|undefined/);
            const baseline = scene3dSpecSchema.parse(lab.buildBaselineSpec(state, 0));
            expect(baseline.collision?.bodies).toEqual(solveCollision(state).bodiesAt(timeSec));
          }
        }
      }
    }
  });

  test("keeps playback, momentum vectors and the native collision primitive aligned", () => {
    const phase = Math.PI / 10;
    const time = collisionTime(lab.defaults, phase);
    expect(time).toBeCloseTo(1.45, 12);
    expect(collisionTime({ ...lab.defaults, timeSec: 1.95 }, phase)).toBeCloseTo(0.05, 12);
    const before = lab.sample({ ...lab.defaults, timeSec: 0.95 }, 0);
    const scene = lab.sample(lab.defaults, phase);
    expect(before.angleArcs).toHaveLength(0);
    expect(before.vectorFields[0].vectors[1].length).toBe(0);
    expect(scene.angleArcs[0].angleRad).toBeCloseTo(Math.PI / 2, 12);
    expect(scene.curves.map(curve => curve.id)).toEqual([
      "incoming-0", "outgoing-0", "outgoing-1", "angle-ray-1", "angle-ray-2", "center-of-mass-path",
    ]);
    expect(scene.curves.at(-1)?.dashed).toBe(true);
    expect(scene.solids.filter(solid => solid.id.startsWith("contact-ghost"))).toEqual(
      before.solids.filter(solid => solid.id.startsWith("contact-ghost")),
    );

    const primitiveStart = lab.buildBaselineSpec({ ...lab.defaults, timeSec: 0 }, 0);
    const resolved = resolveScene(primitiveStart, {}, 0);
    const timeline = sceneCollisionTimeline(primitiveStart, resolved)!;
    expect(timeline.events[1].time).toBeCloseTo(COLLISION_TIME_SEC, 12);
    const nativeFrame = sampleCollision(timeline, time);
    const comparison = lab.buildBaselineSpec(lab.defaults, phase);
    const comparedBodies = resolveScene(comparison, {}, 0).collision!.bodies;
    nativeFrame.bodies.forEach((body, i) => {
      expect(norm(sub(body.position, scene.vectorFields[0].vectors[i].origin))).toBeLessThan(1e-12);
      expect(norm(sub(body.velocity, comparedBodies[i].velocity))).toBeLessThan(1e-12);
    });
  });

  test("the default campus scene projects the scattering angle with finite SVG geometry in both themes", () => {
    const scene = lab.sample(lab.defaults, 0);
    for (const theme of ["light", "dark"] as const) {
      for (const [width, height] of [[350, 285], [934, 475]]) {
        const svg = renderSvgFallback(scene, lab.camera, { width, height, theme });
        expect(svg).toContain(">90,0°</text>");
        expect(svg).toContain(">\\mathbf p_1</text>");
        expect(svg).toContain(">\\mathbf p_2</text>");
        expect(XMLValidator.validate(svg)).toBe(true);
        expect(svg).not.toMatch(/NaN|Infinity/);
      }
    }
  });
});
