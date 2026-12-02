import type { Scene3dSpec } from "@/lib/assessment-ui-sdk/scene-3d-schema";

export const zyraSceneExamples = {
  washer: {
    summary: "Geser batas atas dan amati perubahan volume cincin.",
    defaultView: "3d",
    view2d: { plane: "profile", title: "Daerah pembentuk", showSliceControl: true },
    parameters: [{ id: "b", label: "Batas atas", symbol: "$b$", min: 1, max: 4, step: 0.25, defaultValue: 3 }],
    revolution: { axis: "x", method: "washer", fn: "sqrt(x)", innerFn: "x/2", range: [0, "b"], slices: 8 },
    readouts: [{ label: "Volume eksak", expression: "pi*(b^2/2-b^3/12)", unit: "m³", digits: 2 }],
  },
  surface: {
    summary: "Geser koefisien dan lihat perubahan kelengkungan.",
    defaultView: "3d",
    view2d: { plane: "xz", title: "Proyeksi permukaan" },
    parameters: [{ id: "a", label: "Kelengkungan", min: 0.25, max: 2, step: 0.25, defaultValue: 1 }],
    surface: { fn: "a*(x^2+y^2)", xRange: [-2, 2], yRange: [-2, 2], steps: 10 },
  },
  collision: {
    summary: "Geser lintasan bola A lalu putar simulasi untuk melihat arah pantulnya.",
    defaultView: "3d",
    view2d: { plane: "xy", title: "Lintasan dari atas" },
    parameters: [{ id: "offset", label: "Pergeseran awal", unit: "m", min: -1, max: 1, step: 0.1, defaultValue: 0.4 }],
    animation: { min: 0, max: 4, durationSec: 6, loop: false },
    collision: {
      restitution: 0.8,
      vectors: "both",
      trails: true,
      bodies: [
        { label: "Bola A", position: [-2, "offset", 0], velocity: [1, 0, 0], radius: 0.5, mass: 2, color: "primary" },
        { label: "Bola B", position: [2, 0, 0], velocity: [-1, 0, 0], radius: 0.5, mass: 1, color: "secondary" },
      ],
    },
    readouts: [{ label: "Momentum arah x", expression: "px", unit: "kg m/s", digits: 2 }],
  },
  heat: {
    summary: "Geser ketebalan batang dan bandingkan laju kalor.",
    defaultView: "3d",
    view2d: { plane: "profile", title: "Profil suhu" },
    parameters: [{ id: "L", label: "Ketebalan", unit: "m", min: 0.5, max: 4, step: 0.1, defaultValue: 2 }],
    thermalFields: [{ mode: "conduction", shape: "rod", axis: "x", hot: 373, cold: 273, thickness: "L", conductivity: 4, area: 0.5 }],
    readouts: [{ label: "Hambatan termal", expression: "L/(4*0.5)", unit: "K/W", digits: 1 }],
  },
  molecule: {
    summary: "Putar model untuk melihat empat ikatan metana yang mengarah ke sudut tetrahedron.",
    defaultView: "3d",
    view2d: { plane: "xy", title: "Proyeksi ikatan" },
    spheres: [
      { id: "C", position: [0, 0, 0], radius: 0.35, label: "C", color: "primary" },
      { id: "H1", position: [1, 1, 1], radius: 0.2, label: "H" },
      { id: "H2", position: [1, -1, -1], radius: 0.2, label: "H" },
      { id: "H3", position: [-1, 1, -1], radius: 0.2, label: "H" },
      { id: "H4", position: [-1, -1, 1], radius: 0.2, label: "H" },
    ],
    bonds: [
      { from: "C", to: "H1", style: "single" },
      { from: "C", to: "H2", style: "single" },
      { from: "C", to: "H3", style: "single" },
      { from: "C", to: "H4", style: "single" },
    ],
  },
} satisfies Record<string, Scene3dSpec>;

export const ZYRA_SCENE_3D_GUIDE = `INTERACTIVE SCENES:
Use a scene_3d block when depth, cross sections, or spatial motion helps: solids of revolution, surfaces, 3D geometry and vectors, motion and collisions, heat transfer, or molecular bonds and VSEPR. Open in 3D with defaultView: "3d" and supply view2d for the most useful profile or projection (plane: "profile" for heat or revolution, otherwise "xy", "xz", or "yz"). A flat graph is appropriate for a purely planar relationship.
Every scene needs spec.summary. Explain what to change or observe in one short sentence. Use the requested response language for labels, summary, captions, and prose. In Indonesian use kamu or kita, with no em/en dashes or exclamation marks.
Use parameters for meaningful sliders and animation for real changes over time. The viewer shows volume, heat rate and flux, total momentum, kinetic energy, and energy lost for the corresponding scenes. Add readouts with units for other useful quantities. Scalar expressions use declared parameter IDs, explicit multiplication, safe arithmetic, and functions abs, cos, exp, log, max, min, sin, sqrt, tan. In motion expressions use time (or t), including sphere positions, velocities, and trails. Use spheres with stable IDs and bonds referring to IDs for molecular structure. Use points, vectors, segments, and box or cylinder objects for 3D geometry.
Use top-level revolution with methods "disk", "washer", or "shell". Supply fn, axis, and range (or from and to); washer adds innerFn. For disk and washer the functions give radii, for shell they give axial endpoints. Use 3 to 24 slices. Surface uses fn of x and y with xRange and yRange. Both features can use expressions referencing parameters. Use volume for the first solid's readout.
For collision use initially separate spheres and parameter-only initial conditions, restitution from 0 to 1, and animation to advance the simulation. Use momentum, px, py, pz, kineticEnergy, initialKineticEnergy, or energyLost as needed. For thermalFields use conduction with conductivity, convection with coefficient, or radiation with emissivity; heatRate and heatFlux refer to the first field.
The following JSON blocks are format examples. Use the current evidence for geometry, formulas, units, and measurements.
${Object.entries(zyraSceneExamples).map(([id, spec]) => JSON.stringify({ type: "scene_3d", id, spec })).join("\n")}`;
