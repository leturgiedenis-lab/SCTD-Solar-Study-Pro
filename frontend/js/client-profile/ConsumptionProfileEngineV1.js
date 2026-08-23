// Orchestrateur central: resout la courbe de consommation source de verite
// (Enedis reel > profil standard, jamais de melange) puis lance la simulation
// chronologique annuelle 8760 h ZERO EXPORT (source unique de verite pour
// l'autoconsommation, l'autonomie, le reseau, le bridage et la batterie).

import { buildStandardDailyProfileV1, STANDARD_PROFILE_TYPES_V1 } from "./StandardConsumptionProfilesV1.js";
import {
  runAnnualEnergyScenariosV1,
  SIMULATION_RESOLUTION_V1
} from "./AnnualEnergySimulationV1.js";

export const CONSUMPTION_SOURCE_V1 = Object.freeze({
  ENEDIS_REAL: "ENEDIS_REAL",
  STANDARD_PROFILE: "STANDARD_PROFILE"
});

function isValidEnedisCurve(enedisState) {
  return Boolean(
    enedisState?.status === "READY"
    && Array.isArray(enedisState?.hourlyKwh)
    && enedisState.hourlyKwh.length === 24
  );
}

// Regle centrale (rule 26): Enedis reel prioritaire, jamais de melange avec
// le profil standard qui ne sert que de fallback.
export function resolveConsumptionCurveV1(input = {}) {
  if (isValidEnedisCurve(input.enedisState)) {
    return {
      hours: input.enedisState.hourlyKwh.map((value) => Math.max(0, Number(value) || 0)),
      consumptionSource: CONSUMPTION_SOURCE_V1.ENEDIS_REAL,
      sourceLabel: "LINKY / ENEDIS — DONNÉES RÉELLES",
      profileLabel: null
    };
  }

  const standard = buildStandardDailyProfileV1(
    input.annualConsumptionKwh,
    input.standardProfileType || STANDARD_PROFILE_TYPES_V1.COUPLE_TRAVAILLANT,
    input.equipment || {}
  );
  return {
    hours: standard.hours,
    consumptionSource: CONSUMPTION_SOURCE_V1.STANDARD_PROFILE,
    sourceLabel: `PROFIL STANDARD — ${standard.profileLabel.toUpperCase()}`,
    profileLabel: standard.profileLabel,
    meta: standard.meta
  };
}

// Vue "scenario" retro-compatible avec les adaptateurs page 05 / page 06 / PDF.
function toScenarioViewV1(simulation) {
  return {
    hasBattery: simulation.battery.enabled,
    batteryCapacityKwh: simulation.battery.capacityKwh,
    batteryUsableCapacityKwh: simulation.battery.usableCapacityKwh,
    directSelfConsumptionKwh: simulation.directSelfConsumptionKwh,
    batteryDeliveredKwh: simulation.batteryDischargeOutputKwh,
    batteryChargeInputKwh: simulation.batteryChargeInputKwh,
    batteryStoredKwh: simulation.batteryStoredKwh,
    batteryLossesKwh: simulation.batteryLossesKwh,
    usedSolarKwh: simulation.usedSolarKwh,
    pvSurplusKwh: simulation.pvSurplusKwh,
    selfConsumptionPercent: simulation.selfConsumptionRate,
    autonomyPercent: simulation.autonomyRate,
    gridPurchaseKwh: simulation.gridImportKwh,
    curtailedKwh: simulation.curtailedKwh,
    gridExportKwh: 0,
    batteryCyclesEquivalent: simulation.batteryCyclesEquivalent,
    socAveragePercent: simulation.socAveragePercent,
    socMinPercent: simulation.socMinPercent,
    socMaxPercent: simulation.socMaxPercent,
    batteryFullHours: simulation.batteryFullHours,
    batteryEmptyHours: simulation.batteryEmptyHours,
    maxObservedChargeKw: simulation.maxObservedChargeKw,
    maxObservedDischargeKw: simulation.maxObservedDischargeKw
  };
}

export function runConsumptionProfileEngineV1(input = {}) {
  const resolvedCurve = resolveConsumptionCurveV1(input);
  const annualProductionKwh = Math.max(0, Number(input.annualProductionKwh) || 0);
  const annualConsumptionKwh = Math.max(0, Number(input.annualConsumptionKwh) || 0);
  const batteryEnabled = input.batteryEnabled === true;
  const batterySpec = batteryEnabled
    ? {
      capacityKwh: Math.max(0, Number(input.batteryCapacityKwh) || 0),
      depthOfDischargePercent: input.batteryDepthOfDischargePercent,
      socMinPercent: input.batterySocMinPercent,
      socMaxPercent: input.batterySocMaxPercent,
      maxChargePowerKw: input.batteryMaxChargePowerKw,
      maxDischargePowerKw: input.batteryMaxDischargePowerKw,
      chargeEfficiency: input.batteryChargeEfficiency,
      dischargeEfficiency: input.batteryDischargeEfficiency,
      roundTripEfficiency: input.batteryRoundTripEfficiency,
      productId: input.batteryProductId,
      designation: input.batteryModel
    }
    : {};

  const scenarios = runAnnualEnergyScenariosV1({
    annualProductionKwh,
    monthlyProductionKwh: input.monthlyProductionKwh || null,
    annualConsumptionKwh,
    dailyProfileHours: resolvedCurve.hours,
    battery: batterySpec,
    stepsPerDay: input.stepsPerDay || SIMULATION_RESOLUTION_V1.HOURLY
  });

  const active = batteryEnabled && scenarios.withBattery.battery.enabled
    ? scenarios.withBattery
    : scenarios.withoutBattery;
  const representative = active.capturedDay || scenarios.withoutBattery.capturedDay;

  return {
    consumptionSource: resolvedCurve.consumptionSource,
    sourceLabel: resolvedCurve.sourceLabel,
    profileLabel: resolvedCurve.profileLabel,

    // Indicateurs annuels issus de la simulation 8760 h (source unique).
    annualProductionKwh: active.annualProductionKwh,
    annualConsumptionKwh: active.annualConsumptionKwh,
    directSelfConsumptionKwh: active.directSelfConsumptionKwh,
    pvSurplusKwh: active.pvSurplusKwh,
    batteryChargeInputKwh: active.batteryChargeInputKwh,
    batteryStoredKwh: active.batteryStoredKwh,
    batteryDischargeOutputKwh: active.batteryDischargeOutputKwh,
    batteryLossesKwh: active.batteryLossesKwh,
    curtailedKwh: active.curtailedKwh,
    gridImportKwh: active.gridImportKwh,
    gridExportKwh: 0,
    selfConsumptionRate: active.selfConsumptionRate,
    autonomyRate: active.autonomyRate,
    batteryCyclesEquivalent: active.batteryCyclesEquivalent,
    socAveragePercent: active.socAveragePercent,
    socMinPercent: active.socMinPercent,
    socMaxPercent: active.socMaxPercent,
    batteryFullHours: active.batteryFullHours,
    batteryEmptyHours: active.batteryEmptyHours,
    maxObservedChargeKw: active.maxObservedChargeKw,
    maxObservedDischargeKw: active.maxObservedDischargeKw,
    theoreticalAutonomyCeiling: scenarios.theoreticalAutonomyCeiling,
    simulationResolution: `${active.stepCount} pas de ${active.stepHours} h`,

    // Courbes d'illustration: journee representative extraite de la simulation.
    representativeDayIndex: scenarios.representativeDayIndex,
    consumptionCurveHours: representative?.consumptionKwh || [],
    productionCurveHours: representative?.productionKwh || [],
    socSeries: active.capturedDay?.socPercent || [],

    // Champs conserves pour les adaptateurs page 05 / page 06 / PDF.
    batteryEnabled: active.battery.enabled,
    batteryCapacityKwh: active.battery.capacityKwh,
    batteryUsableCapacityKwh: active.battery.usableCapacityKwh,
    batteryChargedKwh: active.batteryChargeInputKwh,
    cyclesPerYear: Math.round(active.batteryCyclesEquivalent),
    activeScenario: toScenarioViewV1(active),
    comparison: {
      withoutBattery: toScenarioViewV1(scenarios.withoutBattery),
      withBattery: toScenarioViewV1(scenarios.withBattery)
    }
  };
}
