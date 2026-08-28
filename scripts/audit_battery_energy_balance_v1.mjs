// Tableau de validation du moteur energetique annuel 8760 h (lecture seule).
// Compare: sans batterie / DeLong LVM15 reelle / batterie ideale (diagnostic).

import { buildStandardDailyProfileV1, STANDARD_PROFILE_TYPES_V1 } from "../frontend/js/client-profile/StandardConsumptionProfilesV1.js";
import {
  runAnnualEnergyScenariosV1,
  simulateAnnualEnergyV1,
  normalizeBatterySpecV1
} from "../frontend/js/client-profile/AnnualEnergySimulationV1.js";

const PROJECT = {
  annualProductionKwh: 13158.618,
  monthlyProductionKwh: [660.583, 776.479, 1159.796, 1318.273, 1343.012, 1458.765, 1549.9, 1434.345, 1249.204, 959.332, 658.867, 590.073],
  annualConsumptionKwh: 20000,
  standardProfileType: STANDARD_PROFILE_TYPES_V1.FAMILLE,
  battery: {
    designation: "DeLong LVM15",
    capacityKwh: 15.36,
    depthOfDischargePercent: 95,
    maxChargePowerKw: 5,
    maxDischargePowerKw: 5,
    roundTripEfficiency: 0.95
  }
};

const dailyProfileHours = buildStandardDailyProfileV1(
  PROJECT.annualConsumptionKwh,
  PROJECT.standardProfileType,
  {}
).hours;

const scenarios = runAnnualEnergyScenariosV1({
  annualProductionKwh: PROJECT.annualProductionKwh,
  monthlyProductionKwh: PROJECT.monthlyProductionKwh,
  annualConsumptionKwh: PROJECT.annualConsumptionKwh,
  dailyProfileHours,
  battery: PROJECT.battery,
  maxGridExportPowerKw: 0
});

// Scenario de diagnostic uniquement: jamais propose au client.
const ideal = simulateAnnualEnergyV1({
  productionSeries: scenarios.productionSeries,
  consumptionSeries: scenarios.consumptionSeries,
  battery: {
    capacityKwh: PROJECT.battery.capacityKwh,
    depthOfDischargePercent: 100,
    socMinPercent: 0,
    socMaxPercent: 100,
    maxChargePowerKw: 1e6,
    maxDischargePowerKw: 1e6,
    roundTripEfficiency: 1
  },
  maxGridExportPowerKw: 0
});

const columns = [
  { label: "SANS BAT.", data: scenarios.withoutBattery },
  { label: "DELONG 15,36", data: scenarios.withBattery },
  { label: "IDEALE", data: ideal }
];

const fmt = (value, digits = 0) => Number(value).toLocaleString("fr-FR", {
  minimumFractionDigits: digits,
  maximumFractionDigits: digits
});

const rows = [
  ["Production", (r) => fmt(r.annualProductionKwh) + " kWh"],
  ["Consommation", (r) => fmt(r.annualConsumptionKwh) + " kWh"],
  ["Direct PV", (r) => fmt(r.directSelfConsumptionKwh) + " kWh"],
  ["Surplus", (r) => fmt(r.pvSurplusKwh) + " kWh"],
  ["Charge batterie", (r) => fmt(r.batteryChargeInputKwh) + " kWh"],
  ["Stockee", (r) => fmt(r.batteryStoredKwh) + " kWh"],
  ["Restituee", (r) => fmt(r.batteryDischargeOutputKwh) + " kWh"],
  ["Pertes", (r) => fmt(r.batteryLossesKwh) + " kWh"],
  ["Bridage", (r) => fmt(r.curtailedKwh) + " kWh"],
  ["Reseau", (r) => fmt(r.gridImportKwh) + " kWh"],
  ["Autoconsommation %", (r) => fmt(r.selfConsumptionRate, 1) + " %"],
  ["Autonomie %", (r) => fmt(r.autonomyRate, 1) + " %"],
  ["Cycles", (r) => fmt(r.batteryCyclesEquivalent, 1) + "/an"],
  ["SOC moyen", (r) => fmt(r.socAveragePercent, 1) + " %"],
  ["SOC min / max", (r) => `${fmt(r.socMinPercent, 1)} / ${fmt(r.socMaxPercent, 1)} %`],
  ["Heures pleine", (r) => fmt(r.batteryFullHours) + " h"],
  ["Heures vide", (r) => fmt(r.batteryEmptyHours) + " h"],
  ["P max charge", (r) => fmt(r.maxObservedChargeKw, 2) + " kW"],
  ["P max decharge", (r) => fmt(r.maxObservedDischargeKw, 2) + " kW"],
  ["gridExport", (r) => fmt(r.gridExportKwh) + " kWh"]
];

const width = 16;
console.log(`Moteur: simulation chronologique ${scenarios.withBattery.stepCount} pas de ${scenarios.withBattery.stepHours} h`);
console.log(`Batterie simulee: ${JSON.stringify(normalizeBatterySpecV1(PROJECT.battery))}\n`);
console.log("".padEnd(22) + columns.map((c) => c.label.padStart(width)).join(""));
rows.forEach(([label, render]) => {
  console.log(label.padEnd(22) + columns.map((c) => render(c.data).padStart(width)).join(""));
});

console.log(`\nPlafond autonomie theorique = ${fmt(scenarios.theoreticalAutonomyCeiling, 1)} %`);

const closed = columns.every(({ data }) => {
  const tolerance = 1e-6 * Math.max(1, data.annualProductionKwh);
  return Math.abs((data.directSelfConsumptionKwh + data.batteryChargeInputKwh + data.gridExportKwh + data.curtailedKwh) - data.annualProductionKwh) < tolerance
    && Math.abs((data.directSelfConsumptionKwh + data.batteryDischargeOutputKwh + data.gridImportKwh) - data.annualConsumptionKwh) < tolerance
    && Math.abs(data.batteryChargeInputKwh - data.batteryDischargeOutputKwh - data.batteryLossesKwh - data.socVariationKwh) < tolerance;
});
console.log(`Bilan energetique = ${closed ? "FERME" : "NON FERME"}`);
console.log(`gridExport = ${columns.every(({ data }) => data.gridExportKwh === 0) ? "0 sur tous les scenarios" : "NON NUL"}`);
