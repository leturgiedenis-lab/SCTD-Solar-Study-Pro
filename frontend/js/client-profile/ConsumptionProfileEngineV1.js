// Orchestrateur central: resout la courbe de consommation source de verite
// (Enedis reel > profil standard, jamais de melange) puis lance la
// simulation zero-export (sans batterie ET avec batterie).

import { buildStandardDailyProfileV1, STANDARD_PROFILE_TYPES_V1 } from "./StandardConsumptionProfilesV1.js";
import {
  buildRepresentativeDailyProductionV1,
  simulateDailyZeroExportV1,
  computeBatteryComparisonV1,
  estimateAnnualCyclesV1
} from "./BatterySelfConsumptionEngineV1.js";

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

export function runConsumptionProfileEngineV1(input = {}) {
  const resolvedCurve = resolveConsumptionCurveV1(input);
  const annualProductionKwh = Math.max(0, Number(input.annualProductionKwh) || 0);
  const annualConsumptionKwh = Math.max(0, Number(input.annualConsumptionKwh) || 0);
  const batteryEnabled = input.batteryEnabled === true;
  const batteryCapacityKwh = batteryEnabled ? Math.max(0, Number(input.batteryCapacityKwh) || 0) : 0;
  const minimumSocPercent = Number.isFinite(Number(input.minimumSocPercent)) ? Number(input.minimumSocPercent) : 15;

  const productionHours = buildRepresentativeDailyProductionV1(annualProductionKwh);
  const daily = simulateDailyZeroExportV1({
    productionHours,
    consumptionHours: resolvedCurve.hours,
    batteryCapacityKwh,
    minimumSocPercent
  });

  const comparison = computeBatteryComparisonV1({
    annualProductionKwh,
    annualConsumptionKwh,
    batteryCapacityKwh
  });

  const activeScenario = batteryEnabled ? comparison.withBattery : comparison.withoutBattery;
  const cyclesPerYear = batteryEnabled ? estimateAnnualCyclesV1(daily.chargedKwh, batteryCapacityKwh) : 0;

  return {
    consumptionSource: resolvedCurve.consumptionSource,
    sourceLabel: resolvedCurve.sourceLabel,
    profileLabel: resolvedCurve.profileLabel,
    consumptionCurveHours: resolvedCurve.hours,
    productionCurveHours: productionHours,
    socSeries: daily.soc,
    batteryEnabled,
    batteryCapacityKwh,
    activeScenario,
    comparison,
    cyclesPerYear,
    gridExportKwh: 0
  };
}
