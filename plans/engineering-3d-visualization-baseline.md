# Phase 1 engineering 3D baseline

The baseline uses local fixture content and the existing SVG projector, Article Parts reader and Diktat renderer. The MCP compatibility review found fixture and test changes only.

## Engineering cases

- **Mechanical engineering.** The selected source is `Chapter-08-Viscous-Flow-in-Pipes.pdf`, Chapter 8, *Viscous Flow in Pipes*. The original example uses a horizontal circular pipe with radius 2 cm and assumes steady, fully developed laminar flow. The arrows point downstream and their lengths are proportional to $u(r)=u_{\max}(1-r^2/R^2)$. With $u_{\max}=4\,\mathrm{m/s}$, the centerline, half-radius, wall and area-mean speeds are 4, 3, 0 and 2 m/s. The half-radius samples on opposite sides agree. The plane through the pipe diameter retains the same readings as the 3D view.
- **Electrical engineering.** The original example uses a long straight wire with current 3 A along +z. At 2 and 4 cm the field magnitudes are 30 and 15 μT from $B\approx\mu_0\lvert I\rvert/(2\pi r)$. Looking from +z in the linked XY view, the field turns counterclockwise, so at +x it points along +y. The four cardinal arrows on each ring are tangent in world coordinates. Reversing the current reverses the arrows and preserves the magnitudes. At zero current the field arrows have zero length. The 3D SVG retains the existing camera convention. [OpenStax University Physics Volume 2, §12.2](https://openstax.org/books/university-physics-volume-2/pages/12-2-magnetic-field-due-to-a-thin-straight-wire)

## Fixed depth probes

The opaque primary box measures 6 × 2 × 2 and the opaque secondary box 2 × 3 × 6. Both are centered at the origin. The SVG viewBox is 520 × 330 with yaw 0.65 rad, pitch −0.48 rad, zoom 1 and axes off. The ray distances below are forward distances in the camera frame. The reproduction script calculates both entry distances from ray-box intersections.

| ViewBox point | Primary entry | Secondary entry | Nearest solid | Front SVG face |
| --- | ---: | ---: | --- | --- |
| (187, 154) | 28.336 | 30.781 | Primary | Secondary |
| (285, 180) | 29.301 | 27.464 | Secondary | Primary |

The SVG sorts whole faces by mean camera depth. At both probes a face from the farther solid is painted last. The Playwright specification checks the actual painted polygon at each probe and captures the current image.

## Authored initial state

The script writes full snapshot identities, summaries of the 3D and linked 2D projections with label positions and readouts, and the static HTML under `artifacts/visual-quality/engineering-3d-baseline/`. The identities below are the first 12 characters of the SHA-256 values. All seven fixtures use renderer `zyx-learning-ui-static-v4` and time 0.

| Fixture | Initial view and readouts | Print output | Visual / state hashes |
| --- | --- | --- | --- |
| Older vector | 3D with XY linked view, $P$ and one vector | 3D SVG and math label | `312a370c9c07` / `294887c8ab1a` |
| Disk | 3D with linked profile, four right-endpoint slices, slice 3 at $x=3$ with $r=\sqrt3$, slice volume $3\pi$, partial sum $6\pi$, total estimate $10\pi$ | Two static diagrams and disk readouts | `7e1cca108aaa` / `fdd96d0b72c8` |
| Thermal | 2D profile from 373 K to 273 K over 2 m, rate 100 W, flux 200 W/m² | Temperature profile and readout table | `4f1b15ad6d46` / `f7184605ed72` |
| Animated ball | 3D with XY linked view, $P(t)$ at (0, 0, 0), horizontal position and height 0 m | Initial 3D SVG, math label and readout table | `32c272c56057` / `79017e5044bc` |
| Intersecting boxes | 3D with XY linked view, 12 opaque faces and $h_A$ | 3D SVG with the same face order and math label | `bf85b83768de` / `227bd05efeb1` |
| Laminar pipe | 3D and XY diameter profile, 4, 3, 0 and 2 m/s | 3D SVG with wall label and readout table | `a788606291d7` / `f7237420df38` |
| Straight wire | 3D and XY end view, 30 and 15 μT | 3D SVG with current label and readout table | `5d98d9ce8fba` / `43e2183916fd` |

## Reproduce

Use Bun 1.4.5, the frozen repository dependencies and Chromium. The four existing suites ran separately, with one Playwright worker.

```sh
bun test tests/contracts/scene-3d-engine.test.ts
bun test tests/contracts/zyra-3d-ui.test.ts
bun test tests/contracts/diktat-static-visual.test.ts
bun run test:visual tests/visual/scene-3d-controls.spec.ts --workers=1
bun run test:visual tests/visual/engineering-3d-baseline.spec.ts --workers=1
bun scripts/engineering-3d-baseline.ts
```

Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/google-chrome` to use the system Chrome. Set `PLAYWRIGHT_BASE_URL` only if a development server is already running. The recorded server used loopback and fixture-only settings. The fixture route is available only in development.

```sh
SKIP_ENV_VALIDATION=1 DATABASE_URL=postgresql://fixture:fixture@127.0.0.1:1/fixture \
  PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/google-chrome \
  bun scripts/engineering-3d-baseline.ts --authoring
```

The authoring benchmark opens a local browser and uses a synthetic Article V5 draft with an existing linked Diktat. The Article patch selects `visuals[limit-scene]`. The assessment update calls the modular explanation handler with an in-memory question store. The local database URL only initializes the imported adapter. The previews check static HTML in Chromium after successful edits. Article inspection uses the canonical learner read model. Web viewer interaction is exercised separately by Playwright.

## Observed timings

The host was the tangerine x86_64 KVM VM with an AMD EPYC 7R13 CPU, four vCPUs and 15 GiB RAM. The browser was headless Chrome 155.0.8059.39 with reduced motion. The timing scene is the two boxes. SVG is visible on load. After a keyboard and reset round trip confirmed hydration, the script measured one warm first interaction and 20 alternating arrow-key orbit updates. Each sample runs from dispatch through the changed SVG geometry and two animation frames. The p95 is the 19th of 20 sorted samples.

| Viewport | Warm first input | Orbit median | Orbit p95 |
| --- | ---: | ---: | ---: |
| 380 × 844 | 24.2 ms | 25.8 ms | 43.1 ms |
| 1536 × 864 | 36.2 ms | 27.4 ms | 39.4 ms |

The local target was orbit p95 at or below 100 ms. The single first-input sample at each width carries no percentile. The captures show the depth error and the engineering cases after their slider changes, with dark mode at 380 px and light mode at 1536 px.

| Repeat edit | Setup | Time to valid preview | Review assertions | PDF | Requests / operations / retries |
| --- | ---: | ---: | ---: | ---: | --- |
| Article V5 figure | 86.74 ms | 63.54 ms | 0.20 ms | 86.75 ms | 1 / 1 / 0 |
| Quiz explanation | 40.77 ms | 38.45 ms | 0.02 ms | N/A | 1 / 1 / 0 |

Article setup also had a separate 145.27 ms browser preview warm-up. The table reports one scripted local repeat edit per workflow. Timing starts with prepared input and uses automated review assertions. Human input and review time are outside these measurements. The Article figure kept its ID and its output moved from 11 to 13. The revision invalidated Article review at entity level, identified the linked Diktat unit `local-summary` for derived review and required fresh print evidence. The quiz preview moved from 30 to 40 μT at 2 cm and isolated the edit to block `field-scene` while retaining its ID. The assertions compared the prompt, options and answer index with the original question.

The existing 3D engine, Zyra UI and Diktat static suites passed 27, 6 and 12 tests. The existing scene control test initially failed at all four cases because its reset-button locator used older Indonesian copy. With the locator aligned to the current accessible name, all four cases passed. The engineering browser suite passed all four cases.
