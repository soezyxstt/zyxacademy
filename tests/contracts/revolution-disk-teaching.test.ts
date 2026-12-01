import { describe, expect, test } from "bun:test";
import { scene3dSpecSchema } from "@/lib/assessment-ui-sdk/validated-spec";
import { buildDiskPartition, buildDiskPartitionProfile, DISK_SAMPLE_RULES } from "@/lib/assessment-ui-sdk/revolution-disk-teaching";
import { renderLearningUiScene3d } from "@/lib/materials/learning-ui-static";
import fixture from "../fixtures/authoring/ma1101-bab6-disk-lesson.json";

describe("opt-in disk method", () => {
  test("same partition computes exact example geometry and numeric values", () => {
    const p = buildDiskPartition([0, 4], 4, "right", Math.sqrt)!;
    const active = p.slices[2];
    expect([p.dx, active.index, active.from, active.to, active.sample, active.radius]).toEqual([1, 3, 2, 3, 3, Math.sqrt(3)]);
    expect(active.area).toBeCloseTo(3 * Math.PI, 12);
    expect(active.volume).toBeCloseTo(3 * Math.PI, 12);
    expect(active.partialSum).toBeCloseTo(6 * Math.PI, 12);
    expect(p.sum).toBeCloseTo(10 * Math.PI, 12);
    const view = buildDiskPartitionProfile([0, 4], p.slices, active, Math.sqrt)!;
    expect(view.sampleX).toBe(view.widthRight);
    expect(view.widthLeft).toBe(view.boundaries[2]);
    expect(view.sampleY).toBeLessThan(view.y);
  });

  test("all sample rules from 3 to 24 match analytic formulas; left zero is explicit", () => {
    for (let count = 3; count <= 24; count++) {
      for (const rule of DISK_SAMPLE_RULES) {
        const partition = buildDiskPartition([0, 4], count, rule, Math.sqrt)!;
        const coefficient = rule === "left" ? -1 : rule === "right" ? 1 : 0;
        expect(partition.slices).toHaveLength(count);
        expect(partition.slices.at(-1)!.to).toBe(4);
        expect(partition.sum).toBeCloseTo(8 * Math.PI * (1 + coefficient / count), 12);
        if (rule === "left") expect(partition.slices[0].volume).toBe(0);
      }
    }
  });

  test("midpoint is not a general equality; unsupported input fails closed", () => {
    // r(x)=x gives V=π/3, but the midpoint rule misses the quadratic curvature.
    const p = buildDiskPartition([0, 1], 4, "midpoint", x => x)!;
    expect(p.sum).toBeLessThan(Math.PI / 3);
    expect(buildDiskPartition([0, 4], 25, "right", Math.sqrt)).toBeNull();
    expect(buildDiskPartition([0, 4], 4, "left", () => Number.NaN)).toBeNull();
    expect(buildDiskPartition([0, 4], 4, "left", () => -1)).toBeNull();
  });

  test("strict schema allows the lesson, rejects awkward flags, preserves regular revolutions", () => {
    const { scene } = fixture;
    const rev = scene.revolution;
    expect(scene3dSpecSchema.safeParse(scene).success).toBe(true);
    for (const patch of [
      { axis: "y" }, { method: "washer" }, { method: "shell" }, { innerFn: "0" },
      { fn: "-sqrt(x)" }, { fn: "import(x)" },
      { diskTeaching: { sampleRule: "arbitrary", activeSlice: 3 } },
      { diskTeaching: { sampleRule: "right", activeSlice: 5 } },
    ]) expect(scene3dSpecSchema.safeParse({ ...scene, revolution: { ...rev, ...patch } }).success).toBe(false);
    expect(scene3dSpecSchema.safeParse({ ...scene, objects: [{ ...rev, type: "revolution" }] }).success).toBe(false);
    expect(scene3dSpecSchema.safeParse({ ...scene, revolution: { ...rev, diskTeaching: undefined } }).success).toBe(true);
  });

  test("static PDF fallback uses the same non-midpoint initial snapshot with numeric evidence", () => {
    const html = renderLearningUiScene3d(fixture.scene);
    expect(html).toContain("Profil, partisi dan radius cakram terpilih");
    expect(html).toContain("sampel kanan");
    expect(html).toContain("Volume cakram ini");
    expect(html).toContain("9{,}4248");
    expect(html).toContain("18{,}85");
    expect(html).toContain("31{,}416");
    expect(html).toContain("<ellipse");
    expect(html).not.toContain("NaN");
  });
});
