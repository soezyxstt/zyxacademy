export const heatExchangerInputs = {
  area: 28,
  overallCoefficient: 570,
  oilMassFlow: 2.5,
  oilSpecificHeat: 2100,
  waterSpecificHeat: 4175,
  oilInlet: 82,
  waterInlet: 27,
  examWaterMassFlow: 1.52051,
} as const;

export type FlowMode = "counterflow" | "parallel";

const { area, overallCoefficient, oilMassFlow, oilSpecificHeat, waterSpecificHeat, oilInlet, waterInlet } = heatExchangerInputs;
const conductance = area * overallCoefficient;
const oilCapacity = oilMassFlow * oilSpecificHeat;
const inletDifference = oilInlet - waterInlet;

// Integral of exp(-rate * x) from 0 to x, including the balanced-capacity limit.
function exponentialIntegral(rate: number, x: number) {
  return rate === 0 ? x : -Math.expm1(-rate * x) / rate;
}

export function solveHeatExchanger(waterMassFlow: number, flowMode: FlowMode) {
  const waterCapacity = waterMassFlow * waterSpecificHeat;
  const minCapacity = Math.min(oilCapacity, waterCapacity);
  const capacityRatio = minCapacity / Math.max(oilCapacity, waterCapacity);
  const ntu = conductance / minCapacity;
  const counterflow = flowMode === "counterflow";

  let effectiveness: number;
  if (counterflow) {
    const capacityDifference = 1 - capacityRatio;
    const transfer = ntu * exponentialIntegral(ntu * capacityDifference, 1);
    effectiveness = transfer / (1 + capacityRatio * transfer);
  } else {
    effectiveness = ntu * exponentialIntegral(ntu * (1 + capacityRatio), 1);
  }

  const heatRate = effectiveness * minCapacity * inletDifference;
  const oilOutlet = oilInlet - heatRate / oilCapacity;
  const waterOutlet = waterInlet + heatRate / waterCapacity;
  const initialGap = oilInlet - (counterflow ? waterOutlet : waterInlet);
  const axialDecay = conductance * (1 / oilCapacity + (counterflow ? -1 : 1) / waterCapacity);

  function at(x: number) {
    const axialHeat = conductance * initialGap * exponentialIntegral(axialDecay, x);
    const temperatureDifference = initialGap * Math.exp(-axialDecay * x);
    const oilTemperature = oilInlet - axialHeat / oilCapacity;
    const waterTemperature = counterflow ? oilTemperature - temperatureDifference : waterInlet + axialHeat / waterCapacity;

    return {
      oilTemperature,
      waterTemperature,
      temperatureDifference,
      heatFlux: overallCoefficient * temperatureDifference,
    };
  }

  return {
    flowMode, oilCapacity, waterCapacity, capacityRatio, ntu, effectiveness, heatRate, oilOutlet, waterOutlet,
    lmtd: heatRate / conductance, at,
  };
}

export type HeatExchanger = ReturnType<typeof solveHeatExchanger>;
