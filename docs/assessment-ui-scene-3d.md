# Shared 3D scene authoring

Use a `scene_3d` block when depth, an orbit, a cross-section, or spatial motion helps explain the subject. A flat diagram or `graph` fits a purely planar concept.

## Viewer presentation

The viewer opens in the authored starting view, which defaults to 3D, and paints SVG immediately through server rendering. It always offers a 2D switch and keeps the current parameter values, slice, playback time and 3D camera between views.

In Phase 3, the always-on Three.js renderer loads lazily on the client and draws the 3D view with physically based rendering (PBR) in WebGL2. Article viewers and the Zyra sheet share one pooled WebGL2 context. A viewer falls back automatically to SVG if WebGL fails, the context is lost, or its lease passes to another viewer. Learners can also switch between WebGL and SVG.

SVG stays visible until the renderer validates new GPU resources and draws a valid frame. An allocation or upload error discards the failed renderer resources; the WebGL action can rebuild them on the existing context. If a lazy module fails to load, the same action starts one fresh load attempt. A second failed attempt offers an explicit page reload. Using the SVG controls never reloads the page.

The viewer docks parameter controls in a compact strip. The optional readout HUD opens inside the canvas and starts closed. Learners can expand it to see more readouts and toggle the legend and 3D labels independently.

Toolbar icon controls keep a 36 px hit area, localized accessible names, and the shared tooltip. The toolbar wraps at narrow widths.

The authored `Scene3dSpec` schema, MCP tools and scopes, and static print snapshot contract remain unchanged in Phase 3. Server rendering still uses SVG, and Diktat PDFs still print the static snapshot from the authored starting view.

## Generated Zyra scenes

Sheet Zyra and Article Inline Zyra use validated `scene_3d` blocks in `uiSpec`. The `data-ui` stream and eligible conversation history carry the complete spec. Planar plots use CanvasSpec. The existing text-only Free policy and protected assessment scaffolds still apply.

For an explicit visual request with no retrieved references, eligible study chats can generate a validated UI SDK visual from the learner's information or a clearly labeled teaching example. The response uses general knowledge and carries no course citations. When a visual is unavailable, Zyra gives a textual response and explains how to narrow the request.

Tryout and Kuis Pembahasan render authored `explanationUi` alongside the separate Inline Zyra helper. The server loads the released question, answer key, explanation, and any submitted answer from the authorized review for each request. The selection and anchor identify the learner’s focus. The helper uses the same scene and CanvasSpec validation before applying each update. An incomplete or rejected update, including a patch with a missing anchor, leaves the last valid UI available.

Explicit visual requests, including follow-ups, start with the internal `render_helper_ui` tool. A visual has to add something to the published explanation and the helper's existing display. A missing authored visual does not block generation. If the tool cannot make a valid new visual, Zyra keeps the explanation visible and gives a next step. This behavior stays within the learner's released review session.

## Spec fields

Wrap the scene in `{ "type": "scene_3d", "id": "...", "title": "...", "spec": { ... } }`. The shared learning UI validates the spec in articles, Diktat, assessments, and supported Zyra tools. `summary: string` is required. Existing `points`, `vectors`, `segments`, `objects`, `revolution`, `surface` and `showAxes` retain their shapes.

| Field in `spec` | Type and behavior |
| --- | --- |
| `defaultView?` | `"3d" \| "2d"`. Default `"3d"`. |
| `view2d?` | `{ plane?: "xy" \| "xz" \| "yz" \| "profile"; title?: string; caption?: string; showSliceControl?: boolean; annotations?: { position: Vec3; label: string; color?: Color }[] }`. Defaults to a revolution or heat profile when available, otherwise XY. The learner can switch projection planes. |
| `parameters?` | Up to 12 sliders. Each has `{ id: string; label: string; symbol?: string; unit?: string; min: number; max: number; step: number; defaultValue: number }`. IDs are unique identifiers such as `massA`. |
| `animation?` | `{ min: number; max: number; durationSec: number; loop?: boolean }`. The time starts at `min` and advances to `max` in `durationSec` real seconds. Playback starts paused. |
| `readouts?` | Up to 12 fields of the form `{ label: string; expression: string; unit?: string; format?: "decimal" \| "integer" \| "scientific"; digits?: number }`. `digits` is 0 to 6. |
| `spheres?` | Up to 48 objects of the form `{ id?: string; position: Vec3; radius: Scalar; opacity?: number; velocity?: Vec3; trail?: boolean; label?: string; color?: Color }`. Radius is positive and opacity is 0.05 to 1. `velocity` draws an arrow. `trail` samples the position back to the animation start. |
| `bonds?` | Up to 64 objects of the form `{ from: Vec3 \| string; to: Vec3 \| string; style?: "single" \| "double" \| "triple" \| "spring" \| "rod"; label?: string; color?: Color }`. A string endpoint references a sphere ID. |
| `thermalFields?` | 1 to 3 objects of the form `{ mode?: "conduction" \| "convection" \| "radiation"; shape?: "slab" \| "rod" \| "surface"; center?: Vec3; axis?: "x" \| "y" \| "z"; hot: Scalar; cold: Scalar; thickness: Scalar; conductivity?: Scalar; coefficient?: Scalar; emissivity?: Scalar; area?: Scalar; temperatureUnit?: "K" \| "°C"; label?: string; color?: Color }`. |
| `collision?` | `{ bodies: { position: Vec3; velocity: Vec3; radius: Scalar; mass: Scalar; label?: string; color?: Color }[]; restitution: Scalar; vectors?: "velocity" \| "momentum" \| "both" \| "none"; trails?: boolean }`. Supports 2 to 6 initially disjoint hard spheres, restitution from 0 to 1, both arrow types by default, and trails on by default. Include `animation` to advance a collision. |

`Scalar` is a finite number or an arithmetic expression of up to 180 characters. `Vec3` is a tuple of three scalars. `Color` is `"primary" | "secondary" | "success" | "warning" | "error" | "muted"`. Use `$...$` to typeset math in authored labels and summaries.

- Expressions accept declared parameters, `pi`, `e`, arithmetic operators and `abs`, `cos`, `exp`, `log`, `max`, `min`, `sin`, `sqrt` and `tan`. Multiply explicitly, for example `2*x`. Outside collision initial conditions, `time` and `t` refer to animation time. Without animation they are zero, except that legacy revolution functions continue to bind `t` to the curve coordinate.
- A revolution uses `{ fn: string; innerFn?: string; axis: "x" | "y"; method: "disk" | "washer" | "shell"; range?: [Scalar, Scalar]; from?: Scalar; to?: Scalar; slices?: number | string; sampleRule?: "left" | "midpoint" | "right"; diskTeaching?: { sampleRule: "left" | "midpoint" | "right"; activeSlice: number }; label?: string; color?: Color }`. Supply `range` or both `from` and `to`. Slice counts are 3 to 24, with a default of 8. The default sample rule is midpoint. Both `x` and `y` name the curve coordinate inside `fn` and `innerFn`. Disk and washer functions return radii at an axial position. Shell functions return axial endpoints at a signed radial position. The shell height is the difference between the outer and inner values. `diskTeaching` remains available for one top-level disk about x.
- Surface `fn` receives `x`, `y` and parameters. Its `xRange` and `yRange` can contain expressions. Existing points, vectors, segments, 2D annotations, box centers and sizes, and cylinder positions and dimensions accept scalar expressions.
- Heat defaults to conduction in a slab, along x, with area 1 m² and temperatures in kelvin. Conduction uses `conductivity` in W/(m K), `thickness` in metres, and a steady linear profile. Convection requires `coefficient` in W/(m² K). Radiation uses `emissivity` from 0 to 1, defaulting to 1, and absolute temperatures in its calculation. Every supplied thermal expression must resolve within its field's bounds. The convection and radiation profile plots boundary temperatures. Heat flux arrows show the sign of the heat transfer.
- Collision initial conditions use parameters only. Position offsets and vector components can encode an impact parameter or entry angle. The engine computes frictionless impacts along the contact normal. Restitution 0 removes relative normal velocity at contact. Simultaneous contacts resolve in authored body order.
- Readout expressions can use `volume` for the first revolution, `heatRate` and `heatFlux` for the first thermal field, and `px`, `py`, `pz`, `momentum`, `kineticEnergy`, `initialKineticEnergy` and `energyLost` for collision. These names are reserved, as are `x`, `y`, `z`, `t`, `time`, `pi` and `e`.
- Diktat uses the authored starting view, parameter defaults and initial time. It adds temperature profiles and initial metrics as applicable. Review the canonical PDF within the existing A4 page budget.

## Examples

### Shell volume with a movable bound

```json
{
  "type": "scene_3d",
  "id": "shells",
  "title": "Kulit tabung",
  "spec": {
    "summary": "Lebar dan tinggi tiap kulit tabung menentukan volume.",
    "parameters": [
      { "id": "b", "label": "Batas atas", "symbol": "$b$", "min": 2, "max": 6, "step": 0.25, "defaultValue": 4 }
    ],
    "revolution": { "axis": "y", "method": "shell", "fn": "sqrt(x)", "from": 0, "to": "b", "slices": 8 },
    "view2d": { "plane": "profile", "title": "Daerah pembentuk" },
    "readouts": [{ "label": "Volume", "expression": "volume", "unit": "m³", "format": "decimal", "digits": 2 }]
  }
}
```

### Collision with an adjustable offset

```json
{
  "type": "scene_3d",
  "id": "collision",
  "spec": {
    "summary": "Geser posisi awal A dan amati perubahan arah setelah tumbukan.",
    "parameters": [
      { "id": "offset", "label": "Geser posisi A", "min": -1, "max": 1, "step": 0.1, "defaultValue": 0 },
      { "id": "restitution", "label": "Restitusi", "min": 0, "max": 1, "step": 0.05, "defaultValue": 1 }
    ],
    "animation": { "min": 0, "max": 4, "durationSec": 6 },
    "collision": {
      "restitution": "restitution",
      "bodies": [
        { "label": "Bola A", "position": [-2, "offset", 0], "velocity": [1, 0, 0], "radius": 0.5, "mass": 2 },
        { "label": "Bola B", "position": [2, 0, 0], "velocity": [-1, 0, 0], "radius": 0.5, "mass": 1 }
      ]
    }
  }
}
```

### Heat conduction

```json
{
  "type": "scene_3d",
  "id": "heat",
  "spec": {
    "summary": "Amati laju kalor saat tebal batang berubah.",
    "parameters": [{ "id": "L", "label": "Tebal", "unit": "m", "min": 0.5, "max": 4, "step": 0.1, "defaultValue": 2 }],
    "animation": { "min": 0, "max": 4, "durationSec": 4, "loop": true },
    "thermalFields": [{ "shape": "rod", "hot": 373, "cold": 273, "conductivity": 4, "thickness": "L", "area": 0.5 }]
  }
}
```

### Molecule with linked atoms

```json
{
  "type": "scene_3d",
  "id": "oxygen",
  "spec": {
    "summary": "Dua atom oksigen terhubung melalui ikatan rangkap.",
    "spheres": [
      { "id": "O1", "position": [-0.8, 0, 0], "radius": 0.45, "color": "error", "label": "O" },
      { "id": "O2", "position": [0.8, 0, 0], "radius": 0.45, "color": "error", "label": "O" }
    ],
    "bonds": [{ "from": "O1", "to": "O2", "style": "double" }]
  }
}
```
