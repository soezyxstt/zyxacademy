import { describe, expect, spyOn, test } from "bun:test";
import katex from "katex";
import { Color, InstancedMesh, Matrix4, Vector3 } from "three";
import type { CampusSceneData, ColormapName, SolidPrimitive, SurfacePrimitive } from "../contract";
import { colormapHex, colormapStops, normalizeScalar, sampleColormap } from "./colormaps";
import { projectCampusPoint, renderLabelTex } from "./labels";
import {
  buildCylinderGeometry, buildSolid, buildSurfaceGeometry, buildVectorField, CampusMaterialCache, disposePrimitive,
  resolveClipPlanes,
} from "./primitives";
import { renderSvgFallback } from "./svg-fallback";
import { createCampusCamera } from "./webgl-engine";

const maps: [ColormapName, string, string][] = [
  ["coolwarm", "#3b4cc0", "#b40426"],
  ["viridis", "#440154", "#fde725"],
  ["inferno", "#000004", "#fcffa4"],
  ["turbo", "#30123b", "#7a0403"],
];

const luminance = ({ r, g, b }: Color) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const ramp = (name: ColormapName) => Array.from({ length: 101 }, (_, i) => luminance(sampleColormap(name, i / 100)));

describe("Engineering colormaps", () => {
  for (const [name, first, last] of maps) {
    test(`${name} retains its endpoints over a fixed scalar range`, () => {
      expect(colormapHex(name, -100, [10, 20])).toBe(first);
      expect(colormapHex(name, 100, [10, 20])).toBe(last);
      expect(sampleColormap(name, 10, [10, 20]).getHexString()).toBe(first.slice(1));
      expect(sampleColormap(name, 20, [10, 20]).getHexString()).toBe(last.slice(1));
      expect(colormapStops(name).every(({ offset }, i, stops) => i === 0 || offset > stops[i - 1].offset)).toBe(true);
    });
  }

  test("sequential lightness rises and diverging lightness peaks near the center", () => {
    const isAscending = (values: number[]) => values.every((value, index) => index === 0 || value >= values[index - 1] - 0.001);
    for (const name of ["viridis", "inferno"] as const) expect(isAscending(ramp(name))).toBe(true);
    for (const name of ["coolwarm", "turbo"] as const) {
      const curve = ramp(name);
      const peak = curve.indexOf(Math.max(...curve));
      expect(peak).toBeGreaterThanOrEqual(45);
      expect(peak).toBeLessThanOrEqual(55);
      expect(isAscending(curve.slice(0, peak + 1))).toBe(true);
      expect(isAscending(curve.slice(peak).reverse())).toBe(true);
    }
    expect([0, 1, 2, 3, 4].map((value) => normalizeScalar(value, [0, 4]))).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(normalizeScalar(5, [5, 5])).toBe(0.5);
  });
});

describe("Engineering mesh builders", () => {
  test("shared materials survive geometry disposal and separate themes and clipping planes", () => {
    const solid: SolidPrimitive = { id: "part", kind: "box", center: [0, 0, 0], size: [1, 1, 1], material: "primary" };
    const materials = new CampusMaterialCache();
    const plane = resolveClipPlanes([0], [{ normal: [1, 0, 0], constant: 1 }]);
    const equivalentPlane = resolveClipPlanes([0], [{ normal: [2, 0, 0], constant: 2 }]);
    const first = buildSolid(solid, "light", plane, materials)!;
    const material = first.material;
    const dispose = spyOn(material, "dispose");
    disposePrimitive(first, false);
    const same = buildSolid(solid, "light", equivalentPlane, materials)!;
    const dark = buildSolid(solid, "dark", plane, materials)!;
    const unclipped = buildSolid(solid, "light", [], materials)!;
    expect(same.material).toBe(material);
    expect(dark.material).not.toBe(material);
    expect(unclipped.material).not.toBe(material);
    expect(dispose).not.toHaveBeenCalled();
    for (const mesh of [same, dark, unclipped]) disposePrimitive(mesh, false);
    materials.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
    dispose.mockRestore();
  });

  test("a tapered cutaway has valid winding, normals, annular caps and both cut faces", () => {
    const segments = 12;
    const geometry = buildCylinderGeometry({
      height: 2, radiusTop: 0.65, radiusBottom: 1, innerRadius: 0.38,
      thetaStart: 0, thetaLength: Math.PI * 1.5, radialSegments: segments,
    });
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    const index = geometry.getIndex()!;
    expect(index.count / 3).toBe(8 * segments + 4);
    expect(position.count).toBe(normal.count);

    const a = new Vector3();
    const b = new Vector3();
    const c = new Vector3();
    const normalA = new Vector3();
    for (let i = 0; i < index.count; i += 3) {
      const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      expect(ids.every((id) => Number.isInteger(id) && id >= 0 && id < position.count)).toBe(true);
      a.fromBufferAttribute(position, ids[0]);
      b.fromBufferAttribute(position, ids[1]);
      c.fromBufferAttribute(position, ids[2]);
      expect([a, b, c].every(({ x, y, z }) => [x, y, z].every(Number.isFinite))).toBe(true);
      expect([a, b, c].every(({ x, z }) => Math.hypot(x, z) >= 0.379)).toBe(true);
      b.sub(a).cross(c.sub(a));
      expect(b.length()).toBeGreaterThan(1e-6);
      normalA.fromBufferAttribute(normal, ids[0]);
      expect(normalA.length()).toBeCloseTo(1, 6);
      expect(normalA.dot(b)).toBeGreaterThan(1e-6);
    }
    geometry.dispose();
  });

  test("open cutaway pipes retain the cut walls and carry no end caps", () => {
    const geometry = buildCylinderGeometry({
      height: 1, radiusTop: 1, innerRadius: 0.8, openEnded: true, thetaLength: Math.PI, radialSegments: 8,
    });
    expect(geometry.index?.count).toBe((8 * 4 + 4) * 3);
    geometry.dispose();
  });

  test("parametric grids share smooth normals and map vertex scalars to linear RGB", () => {
    const surface: SurfacePrimitive = {
      id: "thermal", uCount: 3, vCount: 2, colormap: "turbo", scalarRange: [-1, 1],
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 2, 0, 0.4, 0, 1, 0, 1, 1, 0, 2, 1, 0.4]),
      scalars: new Float32Array([-1, 0, 1, -1, 0, 1]),
    };
    const geometry = buildSurfaceGeometry(surface);
    const normals = geometry.getAttribute("normal");
    const colors = geometry.getAttribute("color");
    expect(geometry.index?.count).toBe(12);
    expect(geometry.getAttribute("position").count).toBe(6);
    expect(normals.getZ(0)).toBeCloseTo(1, 6);
    expect(normals.getX(1)).toBeLessThan(0);
    expect(normals.getX(1)).toBeGreaterThan(normals.getX(2));
    expect(new Color().fromBufferAttribute(colors, 0).getHexString()).toBe("30123b");
    expect(new Color().fromBufferAttribute(colors, 2).getHexString()).toBe("7a0403");
    geometry.dispose();
  });

  test("vector fields skip zero or invalid vectors and orient both instances along anti-parallel -Y", () => {
    const object = buildVectorField({
      id: "test-field", headLengthRatio: 0.25,
      vectors: [
        { origin: [1, 2, 3], dir: [0, 0, 0], length: 1 },
        { origin: [1, 2, 3], dir: [0, 1, 0], length: 0 },
        { origin: [1, 2, 3], dir: [NaN, 0, 0], length: 1 },
        { origin: [1, 2, 3], dir: [0, -1, 0], length: 2, color: "#ff0000" },
      ],
    });
    expect(object.children).toHaveLength(2);
    const centerY = [];
    for (const child of object.children) {
      expect(child).toBeInstanceOf(InstancedMesh);
      const instance = child as InstancedMesh;
      expect(instance.count).toBe(1);
      const matrix = new Matrix4();
      instance.getMatrixAt(0, matrix);
      expect(matrix.elements.every(Number.isFinite)).toBe(true);
      const arrow = new Vector3(0, 1, 0).transformDirection(matrix).toArray();
      expect(arrow.map((coordinate) => coordinate || 0)).toEqual([0, -1, 0]);
      centerY.push(new Vector3().setFromMatrixPosition(matrix).y);
      const color = new Color();
      instance.getColorAt(0, color);
      expect(color.getHexString()).toBe("ff0000");
    }
    expect(centerY).toEqual([1.25, 0.25]);
    disposePrimitive(object);
  });
});

const scene: CampusSceneData = {
  bounds: { min: [-2, -2, -2], max: [2, 2, 2] },
  clipPlanes: [{ normal: [1, 0, 0], constant: 0.3 }],
  solids: [
    { kind: "cylinder", id: "pipe", from: [0, -1, 0], to: [0, 1, 0], radiusTop: 0.65, innerRadius: 0.4,
      thetaLength: 4, material: "copper", clipPlaneIndices: [0] },
    { kind: "box", id: "base", center: [0, -1, 0], size: [2, 0.2, 2], material: "steel" },
  ],
  curves: [{ id: "flow", kind: "tube3d", points: [[-1, 0, 0], [-0.5, 0.5, 0], [0, 0.5, 0]], arrowEnd: true, dashed: true }],
  surfaces: [{ id: "field", uCount: 2, vCount: 2, positions: [0, 0, 1, 1, 0, 1, 0, 0.7, 1, 1, 0.7, 1], scalars: [0, 0, 1, 1] }],
  vectorFields: [{ id: "vectors", vectors: [{ origin: [0, 1.1, 0], dir: [0, -1, 0], length: 0.5 }] }],
  coordFrames: [{ id: "axes", origin: [0, 0, 0], xAxis: [1, 0, 0], yAxis: [0, 1, 0], zAxis: [0, 0, 1], size: 1.4, labels: ["x", "y", "z"] }],
  angleArcs: [{ id: "torque", center: [0, 0.9, 0], normal: [0, 1, 0], startDir: [1, 0, 0], angleRad: 0.8, radius: 0.8, arrowEnd: true }],
  particles: [{ id: "jet", points: [[-1, 0, 1], [NaN, 0, 0]], radius: 0.05, color: "#2983a0" }],
  labels: [{ id: "a", position: [0, 0, 0], text: "T < 80°C & naik" }],
  readouts: [],
  linked2d: { title: "Diagram", svg: "<svg/>", ariaLabel: "Diagram" },
};

describe("Fallback and labels", () => {
  test("the SVG shares the perspective projection, clips geometry and escapes text", () => {
    const camera = createCampusCamera({ position: [3, 2, 6], target: [0, 0, 0] }, scene.bounds, 500, 300);
    const svg = renderSvgFallback(scene, camera, { width: 500, height: 300, ariaLabel: 'Lab "Mesin"' });
    expect(svg).toStartWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 300"');
    expect(svg).toEndWith("</svg>");
    expect(svg).toContain("<title>Lab &quot;Mesin&quot;</title>");
    expect(svg).toContain("<polygon ");
    expect(svg).toContain("<circle ");
    expect(svg).toContain('stroke-dasharray="4 4"');
    expect(svg).toContain('x="250.00" y="150.00"');
    expect(svg).toContain("T &lt; 80°C &amp; naik");
    expect(svg).not.toMatch(/NaN|Infinity/);
    const point = projectCampusPoint([0, 0, 0], camera, 500, 300);
    expect(point.x).toBeCloseTo(250);
    expect(point.y).toBeCloseTo(150);
    expect(point.visible).toBe(true);
    expect(projectCampusPoint([6, 4, 12], camera, 500, 300).visible).toBe(false);
  });

  test("the same TeX is parsed only once for labels", () => {
    const spy = spyOn(katex, "renderToString");
    try {
      const tex = String.raw`\Delta T_{\mathrm{min}}`;
      const html = renderLabelTex(tex);
      expect(html).toContain('class="katex-html"');
      expect(renderLabelTex(tex)).toBe(html);
      expect(renderLabelTex(tex)).toBe(html);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy).toHaveBeenCalledWith(tex, { throwOnError: false, output: "html" });
    } finally {
      spy.mockRestore();
    }
  });
});
