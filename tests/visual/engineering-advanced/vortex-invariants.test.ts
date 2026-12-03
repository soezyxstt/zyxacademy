import { expect, test } from "bun:test";
import { createVortexSimulation, vortexFrameStep, vortexLastTime, type VortexFrame } from "./vortex-model";

function measure({ size, velocity }: VortexFrame) {
  const [u, v, w] = velocity;
  const count = size ** 3;
  const meanMomentum = velocity.map(component => component.reduce((sum, value) => sum + value, 0) / count);
  // Differentiate the returned grid with the periodic Fourier collocation matrix.
  const weights = Array.from({ length: size - 1 }, (_, i) => {
    const offset = i + 1;
    return (offset % 2 === 1 ? 0.5 : -0.5) / Math.tan(Math.PI * offset / size);
  });
  let energy = 0;
  let divergenceSquared = 0;
  let peakDivergence = 0;
  for (let z = 0; z < size; z++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const index = x + size * (y + size * z);
        energy += u[index] ** 2 + v[index] ** 2 + w[index] ** 2;
        let divergence = 0;
        for (let offset = 1; offset < size; offset++) {
          divergence += weights[offset - 1] * (
            u[(x + offset) % size + size * (y + size * z)] +
            v[x + size * ((y + offset) % size + size * z)] +
            w[x + size * (y + size * ((z + offset) % size))]
          );
        }
        divergenceSquared += divergence ** 2;
        peakDivergence = Math.max(peakDivergence, Math.abs(divergence));
      }
    }
  }
  return { energy: energy / (2 * count), meanMomentum, divergenceRms: Math.sqrt(divergenceSquared / count), peakDivergence };
}

test("the viscous Taylor-Green timeline preserves incompressibility and zero mean momentum while losing energy", () => {
  const simulation = createVortexSimulation();
  let previousEnergy = Infinity;
  for (let time = 0; time <= vortexLastTime; time += vortexFrameStep) {
    const { energy, meanMomentum, divergenceRms, peakDivergence } = measure(simulation.snapshot(time));
    expect(divergenceRms, `RMS divergence at t=${time}`).toBeLessThan(1e-13);
    expect(peakDivergence, `Peak divergence at t=${time}`).toBeLessThan(1e-13);
    expect(energy, `Energy at t=${time}`).toBeLessThan(previousEnergy);
    for (const [axis, mean] of meanMomentum.entries()) {
      expect(Math.abs(mean), `Mean momentum along ${"xyz"[axis]} at t=${time}`).toBeLessThan(1e-13);
    }
    previousEnergy = energy;
  }
});
