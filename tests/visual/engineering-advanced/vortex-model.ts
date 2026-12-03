const period = 2 * Math.PI;
export const vortexViscosity = 1 / 20;
export const vortexLastTime = 4;
export const vortexFrameStep = 1 / 4;
export const vortexGrid = 16;

type GridSize = 8 | 16 | 32;
type Axis = 0 | 1 | 2;
const axes = [0, 1, 2] as const;
type Triplet<T> = [T, T, T];
type Spectrum = { real: Float64Array; imag: Float64Array };
type VectorSpectrum = Triplet<Spectrum>;

export type VortexFrame = {
  size: GridSize;
  time: number;
  velocity: Triplet<Float64Array>;
  vorticity: Triplet<Float64Array>;
  stretching: Float64Array;
  energy: number;
  enstrophy: number;
  divergenceRms: number;
};

export function vortexIndex(size: number, x: number, y: number, z: number) {
  // Inputs are integer sample indices. Bitmasking wraps across the periodic cuts.
  const mask = size - 1;
  return (x & mask) + size * ((y & mask) + size * (z & mask));
}

function spectrum(length: number): Spectrum {
  return { real: new Float64Array(length), imag: new Float64Array(length) };
}

function vectorSpectrum(length: number): VectorSpectrum {
  return [spectrum(length), spectrum(length), spectrum(length)];
}

function copySpectrum(target: Spectrum, source: Spectrum) {
  target.real.set(source.real);
  target.imag.set(source.imag);
}

// Separable radix-2 FFT on a cube. Forward coefficients use the unnormalised
// convention. Each inverse 1D transform divides by N, giving 1/N³ overall.
function cubeTransform(size: number) {
  const bits = Math.log2(size);
  const reversal = Array.from({ length: size }, (_, i) => {
    let reversed = 0;
    for (let bit = 0; bit < bits; bit++) reversed = (reversed << 1) | ((i >> bit) & 1);
    return reversed;
  });
  const cos = Array.from({ length: size / 2 }, (_, i) => Math.cos(period * i / size));
  const sin = Array.from({ length: size / 2 }, (_, i) => Math.sin(period * i / size));

  function line(real: Float64Array, imag: Float64Array, start: number, stride: number, inverse: boolean) {
    for (let i = 0; i < size; i++) {
      const j = reversal[i];
      if (i >= j) continue;
      const a = start + i * stride;
      const b = start + j * stride;
      const oldReal = real[a];
      const oldImag = imag[a];
      real[a] = real[b];
      imag[a] = imag[b];
      real[b] = oldReal;
      imag[b] = oldImag;
    }
    const sign = inverse ? 1 : -1;
    for (let span = 2; span <= size; span *= 2) {
      const half = span / 2;
      const phaseStep = size / span;
      for (let block = 0; block < size; block += span) {
        for (let offset = 0; offset < half; offset++) {
          const a = start + (block + offset) * stride;
          const b = a + half * stride;
          const phase = offset * phaseStep;
          const wr = cos[phase];
          const wi = sin[phase] * sign;
          const tr = wr * real[b] - wi * imag[b];
          const ti = wr * imag[b] + wi * real[b];
          real[b] = real[a] - tr;
          imag[b] = imag[a] - ti;
          real[a] += tr;
          imag[a] += ti;
        }
      }
    }
    if (inverse) {
      for (let i = start, end = start + size * stride; i < end; i += stride) {
        real[i] /= size;
        imag[i] /= size;
      }
    }
  }

  return ({ real, imag }: Spectrum, inverse: boolean) => {
    for (let b = 0; b < size; b++) {
      for (let a = 0; a < size; a++) line(real, imag, size * (a + size * b), 1, inverse);
    }
    for (let b = 0; b < size; b++) {
      for (let a = 0; a < size; a++) line(real, imag, a + size * size * b, size, inverse);
    }
    for (let b = 0; b < size; b++) {
      for (let a = 0; a < size; a++) line(real, imag, a + size * b, size * size, inverse);
    }
  };
}

// Unforced incompressible Navier-Stokes in [0, 2π)³. P removes the gradient
// part of u × ω (including the Bernoulli pressure): du/dt = P(u × curl u) + νΔu.
// Every RK4 stage uses the same Galerkin truncation and pressure projection.
export function createVortexSimulation({ size = vortexGrid, viscosity = vortexViscosity,
  dt = 1 / 16, initial = "taylor-green" }: {
  size?: GridSize; viscosity?: number; dt?: number; initial?: "taylor-green" | "shear";
} = {}) {
  if (![8, 16, 32].includes(size) || ![0, vortexViscosity].includes(viscosity) || ![1 / 16, 1 / 32, 1 / 64].includes(dt)) {
    throw new RangeError("Unsupported vortex grid, viscosity or time step");
  }
  const length = size ** 3;
  const transform = cubeTransform(size);
  const velocity = vectorSpectrum(length);
  const stage = vectorSpectrum(length);
  const increment = vectorSpectrum(length);
  const change = vectorSpectrum(length);
  const physical = vectorSpectrum(length);
  const curl = vectorSpectrum(length);
  const derivative = spectrum(length);
  const k = axes.map(() => new Int8Array(length)) as Triplet<Int8Array>;
  const k2 = new Int16Array(length);
  const active = new Uint8Array(length);
  const freq = Array.from({ length: size }, (_, i) => i < size / 2 ? i : i - size);
  const sin = freq.map(i => Math.sin(period * i / size));
  const cos = freq.map(i => Math.cos(period * i / size));
  let step = 0;

  for (let z = 0; z < size; z++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const index = vortexIndex(size, x, y, z);
        const kx = k[0][index] = freq[x];
        const ky = k[1][index] = freq[y];
        const kz = k[2][index] = freq[z];
        k2[index] = kx * kx + ky * ky + kz * kz;
        // Strict |k_i| < N/3 removes quadratic aliases from retained modes.
        active[index] = Math.max(Math.abs(kx), Math.abs(ky), Math.abs(kz)) * 3 < size ? 1 : 0;
        if (initial === "shear") {
          velocity[1].real[index] = sin[x] * cos[z];
        } else {
          velocity[0].real[index] = sin[x] * cos[y] * cos[z];
          velocity[1].real[index] = -cos[x] * sin[y] * cos[z];
        }
      }
    }
  }

  function project(field: VectorSpectrum, part: keyof Spectrum) {
    const [x, y, z] = field.map(component => component[part]);
    const [kx, ky, kz] = k;
    for (let i = 0; i < length; i++) {
      if (!k2[i] || !active[i]) {
        x[i] = y[i] = z[i] = 0;
        continue;
      }
      const parallel = (kx[i] * x[i] + ky[i] * y[i] + kz[i] * z[i]) / k2[i];
      x[i] -= kx[i] * parallel;
      y[i] -= ky[i] * parallel;
      z[i] -= kz[i] * parallel;
    }
  }

  for (const component of velocity) transform(component, false);
  project(velocity, "real");
  project(velocity, "imag");

  function physicalFields(field: VectorSpectrum) {
    for (const axis of axes) {
      const a = (axis + 1) % 3 as Axis;
      const b = (axis + 2) % 3 as Axis;
      const output = curl[axis];
      copySpectrum(physical[axis], field[axis]);
      transform(physical[axis], true);
      for (let i = 0; i < length; i++) {
        output.real[i] = k[b][i] * field[a].imag[i] - k[a][i] * field[b].imag[i];
        output.imag[i] = k[a][i] * field[b].real[i] - k[b][i] * field[a].real[i];
      }
      transform(output, true);
    }
  }

  function rhs(field: VectorSpectrum) {
    physicalFields(field);
    for (const axis of axes) {
      const a = (axis + 1) % 3 as Axis;
      const b = (axis + 2) % 3 as Axis;
      const output = change[axis];
      for (let i = 0; i < length; i++) {
        output.real[i] = physical[a].real[i] * curl[b].real[i] - physical[b].real[i] * curl[a].real[i];
      }
      output.imag.fill(0);
      transform(output, false);
    }
    project(change, "real");
    project(change, "imag");
    for (const axis of axes) {
      for (let i = 0; i < length; i++) {
        const diffusion = viscosity * k2[i];
        change[axis].real[i] -= diffusion * field[axis].real[i];
        change[axis].imag[i] -= diffusion * field[axis].imag[i];
      }
    }
  }

  function advance() {
    rhs(velocity);
    for (const axis of axes) copySpectrum(increment[axis], change[axis]);
    for (const [offset, weight] of [[dt / 2, 2], [dt / 2, 2], [dt, 1]]) {
      for (const axis of axes) {
        for (let i = 0; i < length; i++) {
          stage[axis].real[i] = velocity[axis].real[i] + offset * change[axis].real[i];
          stage[axis].imag[i] = velocity[axis].imag[i] + offset * change[axis].imag[i];
        }
      }
      rhs(stage);
      for (const axis of axes) {
        for (let i = 0; i < length; i++) {
          increment[axis].real[i] += weight * change[axis].real[i];
          increment[axis].imag[i] += weight * change[axis].imag[i];
        }
      }
    }
    for (const axis of axes) {
      for (let i = 0; i < length; i++) {
        velocity[axis].real[i] += dt / 6 * increment[axis].real[i];
        velocity[axis].imag[i] += dt / 6 * increment[axis].imag[i];
      }
    }
    step++;
  }

  function snapshot(time: number): VortexFrame {
    const targetStep = time / dt;
    if (!Number.isInteger(targetStep) || targetStep < step || time > vortexLastTime) {
      throw new RangeError("Vortex snapshots must be requested on forward time steps within the lab interval");
    }
    while (step < targetStep) advance();
    physicalFields(velocity);
    const stretching = new Float64Array(length);
    for (const component of axes) {
      for (const axis of axes) {
        for (let i = 0; i < length; i++) {
          derivative.real[i] = -k[axis][i] * velocity[component].imag[i];
          derivative.imag[i] = k[axis][i] * velocity[component].real[i];
        }
        transform(derivative, true);
        for (let i = 0; i < length; i++) {
          stretching[i] += curl[component].real[i] * derivative.real[i] * curl[axis].real[i];
        }
      }
    }

    let energy = 0;
    let enstrophy = 0;
    let div2 = 0;
    for (let i = 0; i < length; i++) {
      let divReal = 0;
      let divImag = 0;
      for (const axis of axes) {
        energy += physical[axis].real[i] ** 2;
        enstrophy += curl[axis].real[i] ** 2;
        divReal += k[axis][i] * velocity[axis].real[i];
        divImag += k[axis][i] * velocity[axis].imag[i];
      }
      div2 += divReal ** 2 + divImag ** 2;
    }
    return {
      size, time, stretching,
      velocity: axes.map(axis => physical[axis].real.slice()) as Triplet<Float64Array>,
      vorticity: axes.map(axis => curl[axis].real.slice()) as Triplet<Float64Array>,
      energy: 0.5 * energy / length,
      enstrophy: 0.5 * enstrophy / length,
      divergenceRms: Math.sqrt(div2) / length,
    };
  }
  return { snapshot };
}

const frames: VortexFrame[] = [];
let timeline: ReturnType<typeof createVortexSimulation> | undefined;

export function vortexSnapshot(time: number) {
  if (!Number.isFinite(time) || time < 0 || time > vortexLastTime) throw new RangeError("Vortex time is outside the lab interval");
  const target = Math.round(time / vortexFrameStep);
  if (target < frames.length) return frames[target];
  timeline ??= createVortexSimulation();
  while (frames.length <= target) frames.push(timeline.snapshot(frames.length * vortexFrameStep));
  if (target === vortexLastTime / vortexFrameStep) timeline = undefined;
  return frames[target];
}
