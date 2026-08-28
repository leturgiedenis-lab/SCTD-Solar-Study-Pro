import test from "node:test";
import assert from "node:assert/strict";

import {
  SIMULATION_RESOLUTION_V1,
  buildAnnualProductionSeriesV1,
  buildAnnualConsumptionSeriesV1,
  normalizeBatterySpecV1,
  simulateAnnualEnergyV1,
  runAnnualEnergyScenariosV1
} from "../AnnualEnergySimulationV1.js";
import { buildStandardDailyProfileV1, STANDARD_PROFILE_TYPES_V1 } from "../StandardConsumptionProfilesV1.js";

// Projet de reference (non-regression): Jacques Desroches.
const ANNUAL_PRODUCTION_KWH = 13158.618;
const MONTHLY_PRODUCTION_KWH = [660.583, 776.479, 1159.796, 1318.273, 1343.012, 1458.765, 1549.9, 1434.345, 1249.204, 959.332, 658.867, 590.073];
const ANNUAL_CONSUMPTION_KWH = 20000;
const BATTERY = {
  capacityKwh: 15.36,
  depthOfDischargePercent: 95,
  maxChargePowerKw: 5,
  maxDischargePowerKw: 5,
  roundTripEfficiency: 0.95
};

const dailyProfileHours = buildStandardDailyProfileV1(
  ANNUAL_CONSUMPTION_KWH,
  STANDARD_PROFILE_TYPES_V1.FAMILLE,
  {}
).hours;

const scenarios = runAnnualEnergyScenariosV1({
  annualProductionKwh: ANNUAL_PRODUCTION_KWH,
  monthlyProductionKwh: MONTHLY_PRODUCTION_KWH,
  annualConsumptionKwh: ANNUAL_CONSUMPTION_KWH,
  dailyProfileHours,
  battery: BATTERY
});

const withoutBattery = scenarios.withoutBattery;
const withBattery = scenarios.withBattery;
const spec = normalizeBatterySpecV1(BATTERY);

function assertBalanceClosed(result) {
  const tolerance = 1e-6 * Math.max(1, result.annualProductionKwh);
  assert.ok(
    Math.abs((result.directSelfConsumptionKwh + result.batteryChargeInputKwh + result.gridExportKwh + result.curtailedKwh) - result.annualProductionKwh) < tolerance,
    "PV != direct + entree batterie + injection + bridage"
  );
  assert.ok(
    Math.abs((result.directSelfConsumptionKwh + result.batteryDischargeOutputKwh + result.gridImportKwh) - result.annualConsumptionKwh) < tolerance,
    "Consommation != direct + restitue + reseau"
  );
  assert.ok(
    Math.abs(result.batteryChargeInputKwh - result.batteryDischargeOutputKwh - result.batteryLossesKwh - result.socVariationKwh) < tolerance,
    "Bilan batterie non ferme"
  );
}

test("TEST 1 - conservation energie sans batterie", () => {
  assertBalanceClosed(withoutBattery);
});

test("TEST 2 - conservation energie avec batterie", () => {
  assertBalanceClosed(withBattery);
  assert.ok(withBattery.batteryLossesKwh > 0, "les pertes batterie doivent etre non nulles");
});

test("TEST 3 - le moteur technique injecte un surplus sans plafond reseau", () => {
  const exported = simulateAnnualEnergyV1({
    productionSeries: Float64Array.from([2]),
    consumptionSeries: Float64Array.from([0])
  });
  assert.equal(exported.gridExportKwh, 2);
  assert.equal(exported.curtailedKwh, 0);
  assertBalanceClosed(exported);
});

test("TEST 4 - la politique annuelle SCTD bride tout surplus", () => {
  assert.equal(withoutBattery.gridExportKwh, 0);
  assert.ok(withoutBattery.curtailedKwh > 0);
  assert.equal(withBattery.gridExportKwh, 0);
  assert.ok(withBattery.curtailedKwh > 0);
});

test("TEST 5 - un plafond reseau transforme seulement son excedent en bridage", () => {
  const limited = simulateAnnualEnergyV1({
    productionSeries: scenarios.productionSeries,
    consumptionSeries: scenarios.consumptionSeries,
    maxGridExportPowerKw: 0
  });
  assert.equal(limited.gridExportKwh, 0);
  assert.ok(limited.curtailedKwh > 0);
  assertBalanceClosed(limited);
});

test("TEST 4 - SOC jamais inferieur au minimum", () => {
  assert.ok(withBattery.socMinPercent >= spec.socMinPercent - 1e-6, `${withBattery.socMinPercent} < ${spec.socMinPercent}`);
});

test("TEST 5 - SOC jamais superieur au maximum", () => {
  assert.ok(withBattery.socMaxPercent <= spec.socMaxPercent + 1e-6, `${withBattery.socMaxPercent} > ${spec.socMaxPercent}`);
});

test("TEST 6 - charge jamais superieure a la puissance max", () => {
  assert.ok(withBattery.maxObservedChargeKw <= spec.maxChargePowerKw + 1e-9);
});

test("TEST 7 - decharge jamais superieure a la puissance max", () => {
  assert.ok(withBattery.maxObservedDischargeKw <= spec.maxDischargePowerKw + 1e-9);
});

test("TEST 8 - autonomie avec batterie >= sans batterie", () => {
  assert.ok(withBattery.autonomyRate >= withoutBattery.autonomyRate);
});

test("TEST 9 - achat reseau avec batterie <= sans batterie", () => {
  assert.ok(withBattery.gridImportKwh <= withoutBattery.gridImportKwh);
});

test("TEST 10 - bridage avec batterie <= sans batterie", () => {
  assert.ok(withBattery.curtailedKwh <= withoutBattery.curtailedKwh);
});

test("TEST 11 - production annuelle exactement conservee", () => {
  const series = buildAnnualProductionSeriesV1({
    annualProductionKwh: ANNUAL_PRODUCTION_KWH,
    monthlyProductionKwh: MONTHLY_PRODUCTION_KWH
  });
  assert.equal(series.length, 8760);
  const total = series.reduce((sum, value) => sum + value, 0);
  assert.ok(Math.abs(total - ANNUAL_PRODUCTION_KWH) < 1e-6, `${total} != ${ANNUAL_PRODUCTION_KWH}`);
  assert.ok(Math.abs(withBattery.annualProductionKwh - ANNUAL_PRODUCTION_KWH) < 1e-6);
});

test("TEST 12 - consommation annuelle exactement conservee", () => {
  const series = buildAnnualConsumptionSeriesV1({
    annualConsumptionKwh: ANNUAL_CONSUMPTION_KWH,
    dailyProfileHours
  });
  assert.equal(series.length, 8760);
  const total = series.reduce((sum, value) => sum + value, 0);
  assert.ok(Math.abs(total - ANNUAL_CONSUMPTION_KWH) < 1e-6, `${total} != ${ANNUAL_CONSUMPTION_KWH}`);
  assert.ok(Math.abs(withBattery.annualConsumptionKwh - ANNUAL_CONSUMPTION_KWH) < 1e-6);
});

test("consommations mensuelles reelles respectees par chaque mois des 8760 heures", () => {
  const monthly = [1500, 1300, 900, 600, 400, 300, 300, 300, 450, 750, 1100, 1400];
  const series = buildAnnualConsumptionSeriesV1({
    annualConsumptionKwh: monthly.reduce((sum, value) => sum + value, 0),
    monthlyConsumptionKwh: monthly,
    dailyProfileHours
  });
  let offset = 0;
  const monthlyTotals = [];
  for (const days of [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]) {
    const total = series.slice(offset, offset + days * 24).reduce((sum, value) => sum + value, 0);
    monthlyTotals.push(total);
    offset += days * 24;
  }
  monthlyTotals.forEach((value, index) => assert.ok(Math.abs(value - monthly[index]) < 1e-8));
});

test("deux profils mensuels de meme total produisent des resultats differents", () => {
  const winter = [1500, 1300, 900, 600, 400, 300, 300, 300, 450, 750, 1100, 1400];
  const summer = [300, 300, 400, 600, 900, 1300, 1500, 1400, 900, 600, 400, 700];
  const total = winter.reduce((sum, value) => sum + value, 0);
  const winterResult = runAnnualEnergyScenariosV1({
    annualProductionKwh: ANNUAL_PRODUCTION_KWH,
    monthlyProductionKwh: MONTHLY_PRODUCTION_KWH,
    annualConsumptionKwh: total,
    monthlyConsumptionKwh: winter,
    dailyProfileHours,
    battery: BATTERY
  }).withBattery;
  const summerResult = runAnnualEnergyScenariosV1({
    annualProductionKwh: ANNUAL_PRODUCTION_KWH,
    monthlyProductionKwh: MONTHLY_PRODUCTION_KWH,
    annualConsumptionKwh: total,
    monthlyConsumptionKwh: summer,
    dailyProfileHours,
    battery: BATTERY
  }).withBattery;
  assert.notEqual(winterResult.gridImportKwh, summerResult.gridImportKwh);
  assert.notEqual(winterResult.batteryCyclesEquivalent, summerResult.batteryCyclesEquivalent);
});

test("autonomie plafonnee par le ratio production/consommation", () => {
  assert.ok(withBattery.autonomyRate <= scenarios.theoreticalAutonomyCeiling + 1e-9);
  assert.ok(Math.abs(scenarios.theoreticalAutonomyCeiling - 65.79309) < 0.01);
});

test("les caracteristiques reelles degradent le resultat vs batterie ideale", () => {
  const ideal = simulateAnnualEnergyV1({
    productionSeries: scenarios.productionSeries,
    consumptionSeries: scenarios.consumptionSeries,
    battery: {
      capacityKwh: BATTERY.capacityKwh,
      depthOfDischargePercent: 100,
      socMinPercent: 0,
      socMaxPercent: 100,
      maxChargePowerKw: 1e6,
      maxDischargePowerKw: 1e6,
      roundTripEfficiency: 1
    }
  });
  assert.ok(ideal.autonomyRate > withBattery.autonomyRate, "la batterie ideale doit faire mieux");
  assert.ok(ideal.autonomyRate - withBattery.autonomyRate < 5, "l'ecart reel/ideal doit rester raisonnable");
  assert.equal(ideal.batteryLossesKwh, 0);
});

test("resolution 30 min disponible et coherente", () => {
  const halfHourly = runAnnualEnergyScenariosV1({
    annualProductionKwh: ANNUAL_PRODUCTION_KWH,
    monthlyProductionKwh: MONTHLY_PRODUCTION_KWH,
    annualConsumptionKwh: ANNUAL_CONSUMPTION_KWH,
    dailyProfileHours,
    battery: BATTERY,
    stepsPerDay: SIMULATION_RESOLUTION_V1.HALF_HOURLY
  });
  assert.equal(halfHourly.withBattery.stepCount, 17520);
  assert.ok(Math.abs(halfHourly.withBattery.autonomyRate - withBattery.autonomyRate) < 2);
});
