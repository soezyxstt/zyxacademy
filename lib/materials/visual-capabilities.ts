import type { VisualSpec } from "./visual-contract";

/** Application capabilities, not an author-supplied claim of verification. */
export const VISUAL_CAPABILITIES = {
  epsilon_delta_graph: { web: "jsxgraph", print: "application-svg", interactive: true, models: ["constant", "linear", "quadratic"] },
  learning_canvas: { web: "application-svg", print: "application-svg", interactiveModels: ["function_plot", "data_plot"], animation: "Optional time-based playback over a declared variable or primary slider control.", models: ["function_plot", "data_plot", "derivation", "table", "flowchart", "concept_map", "vector_diagram", "free_body", "chemistry_reaction"] },
  learning_ui: {
    web: "shared-assessment-ui-sdk", print: "application-svg-default-state", interactive: true,
    blocks: ["markdown", "formula_card", "callout", "steps", "collapsible", "graph", "scene_3d", "interactive_visual"],
    simulations: ["vibration", "kinematics", "statics", "thermo"], requiresStaticFallback: true,
    scene_3d: {
      defaultView: ["3d", "2d"],
      view2d: ["xy", "xz", "yz", "profile"],
      parameters: "Bounded controls with authored default values.",
      animation: "Bounded time range with duration and optional looping.",
      readouts: "Numeric values from bounded expressions.",
      spheres: "Spheres with optional IDs for bond endpoints.",
      bonds: "Connect sphere IDs or explicit points.",
      thermalFields: "Temperature planes with linked 2D profiles.",
      collision: "Collisions of two to six bodies with restitution and momentum readouts.",
    },
  },
  geometry_2d: { web: "application-svg", print: "application-svg", interactive: false, maxPoints: 100, maxSegments: 100, maxCircles: 30, maxPolygons: 30, maxPolygonVertices: 300, equalAxisUnits: true },
  source_figure: { web: "scoped-source-asset", print: "verified-source-asset", interactive: false, requiresAssetManifest: true },
  interactive_scene: { web: "application-svg", print: "application-svg", interactive: true, maxShapes: 100, maxParameters: 16, animation: "Optional time playback with rate and loop over a range parameter, plus default sweep playback for range controls." },
  interactive_document: { web: "scoped-sandboxed-document", print: "verified-png", interactive: true, requiresAssetManifest: true },
} as const;

export const UNSUPPORTED_VISUAL_CAPABILITIES = ["implicit_plot", "parametric_plot", "arbitrary_3d_code", "custom_executable_simulation"] as const;

export function visualCapabilityFor(spec: VisualSpec) {
  return VISUAL_CAPABILITIES[spec.kind];
}
