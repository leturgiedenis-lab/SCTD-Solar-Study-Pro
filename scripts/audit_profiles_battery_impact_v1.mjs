// Test metier comparatif: meme production, meme consommation, meme batterie,
// seul le profil horaire de foyer change (lecture seule, aucun effet de bord).

import { buildStandardDailyProfileV1, STANDARD_PROFILE_TYPES_V1 } from "../frontend/js/client-profile/StandardConsumptionProfilesV1.js";
import { runAnnualEnergyScenariosV1, normalizeBatterySpecV1 } from "../frontend/js/client-profile/AnnualEnergySimulationV1.js";

const PROJECT = {
  annualProductionKwh: 13158.618,
  monthlyProductionKwh: [660.583, 776.479, 1159.796, 1318.273, 1343.012, 1458.765, 1549.9, 1434.345, 1249.204, 959.332, 658.867, 590.073],
  annualConsumptionKwh: 20000,
  battery: {
    designation: "DeLong LVM15",
    capacityKwh: 15.36,
    depthOfDischargePercent: 95,
    maxChargePowerKw: 5,
    maxDischargePowerKw: 5,
    roundTripEfficiency: 0.95
  }
};

const PROFILES = [
  { key: STANDARD_PROFILE_TYPES_V1.COUPLE_TRAVAILLANT, label: "Couple travaillant" },
  { key: STANDARD_PROFILE_TYPES_V1.FAMILLE, label: "Famille enfants" },
  { key: STANDARD_PROFILE_TYPES_V1.RETRAITES, label: "Retraites journee" },
  { key: STANDARD_PROFILE_TYPES_V1.TELETRAVAIL, label: "Teletravail" }
];

const spec = normalizeBatterySpecV1(PROJECT.battery);
const fmt = (value, digits = 0) => Number(value).toLocaleString("fr-FR", {
  minimumFractionDigits: digits,
  maximumFractionDigits: digits
});

const results = PROFILES.map((profile) => {
  const dailyProfileHours = buildStandardDailyProfileV1(PROJECT.annualConsumptionKwh, profile.key, {}).hours;
  const scenarios = runAnnualEnergyScenariosV1({
    annualProductionKwh: PROJECT.annualProductionKwh,
    monthlyProductionKwh: PROJECT.monthlyProductionKwh,
    annualConsumptionKwh: PROJECT.annualConsumptionKwh,
    dailyProfileHours,
    battery: PROJECT.battery
  });
  return { profile, ...scenarios };
});

function checkIntegrity({ withoutBattery, withBattery }) {
  const problems = [];
  [withoutBattery, withBattery].forEach((r, index) => {
    const scenarioName = index === 0 ? "sans batterie" : "avec batterie";
    const tolerance = 1e-6 * Math.max(1, r.annualProductionKwh);
    if (Math.abs(r.annualProductionKwh - PROJECT.annualProductionKwh) > 1e-6) {
      problems.push(`${scenarioName}: production ${r.annualProductionKwh}`);
    }
    if (Math.abs(r.annualConsumptionKwh - PROJECT.annualConsumptionKwh) > 1e-6) {
      problems.push(`${scenarioName}: consommation ${r.annualConsumptionKwh}`);
    }
    if (Math.abs((r.directSelfConsumptionKwh + r.batteryChargeInputKwh + r.curtailedKwh) - r.annualProductionKwh) > tolerance) {
      problems.push(`${scenarioName}: bilan PV non ferme`);
    }
    if (Math.abs((r.directSelfConsumptionKwh + r.batteryDischargeOutputKwh + r.gridImportKwh) - r.annualConsumptionKwh) > tolerance) {
      problems.push(`${scenarioName}: bilan consommation non ferme`);
    }
    if (Math.abs(r.batteryChargeInputKwh - r.batteryDischargeOutputKwh - r.batteryLossesKwh - r.socVariationKwh) > tolerance) {
      problems.push(`${scenarioName}: bilan batterie non ferme`);
    }
    if (r.gridExportKwh !== 0) {
      problems.push(`${scenarioName}: gridExport ${r.gridExportKwh}`);
    }
  });
  if (withBattery.socMinPercent < spec.socMinPercent - 1e-6) {
    problems.push(`SOC min ${withBattery.socMinPercent} < ${spec.socMinPercent}`);
  }
  if (withBattery.socMaxPercent > spec.socMaxPercent + 1e-6) {
    problems.push(`SOC max ${withBattery.socMaxPercent} > ${spec.socMaxPercent}`);
  }
  if (withBattery.maxObservedChargeKw > spec.maxChargePowerKw + 1e-9) {
    problems.push(`charge ${withBattery.maxObservedChargeKw} kW`);
  }
  if (withBattery.maxObservedDischargeKw > spec.maxDischargePowerKw + 1e-9) {
    problems.push(`decharge ${withBattery.maxObservedDischargeKw} kW`);
  }
  return problems;
}

const width = 20;
const header = (title) => {
  console.log(`\n########## ${title} ##########`);
  console.log("".padEnd(24) + results.map((r) => r.profile.label.padStart(width)).join(""));
};
const line = (label, render, source) => {
  console.log(label.padEnd(24) + results.map((r) => render(source(r)).padStart(width)).join(""));
};

console.log(`Production ${fmt(PROJECT.annualProductionKwh)} kWh | Consommation ${fmt(PROJECT.annualConsumptionKwh)} kWh | Batterie ${PROJECT.battery.designation} ${PROJECT.battery.capacityKwh} kWh`);
console.log(`Capacite utile ${fmt(spec.usableCapacityKwh, 2)} kWh | SOC ${spec.socMinPercent}-${spec.socMaxPercent} % | ${spec.maxChargePowerKw}/${spec.maxDischargePowerKw} kW | rendement AR ${fmt(spec.roundTripEfficiency * 100, 1)} %`);

header("SANS BATTERIE");
line("Autoconsommation %", (r) => fmt(r.selfConsumptionRate, 1) + " %", (x) => x.withoutBattery);
line("Autonomie %", (r) => fmt(r.autonomyRate, 1) + " %", (x) => x.withoutBattery);
line("Achat reseau", (r) => fmt(r.gridImportKwh) + " kWh", (x) => x.withoutBattery);
line("Bridage", (r) => fmt(r.curtailedKwh) + " kWh", (x) => x.withoutBattery);

header("AVEC BATTERIE");
line("Autoconsommation %", (r) => fmt(r.selfConsumptionRate, 1) + " %", (x) => x.withBattery);
line("Autonomie %", (r) => fmt(r.autonomyRate, 1) + " %", (x) => x.withBattery);
line("Achat reseau", (r) => fmt(r.gridImportKwh) + " kWh", (x) => x.withBattery);
line("Bridage", (r) => fmt(r.curtailedKwh) + " kWh", (x) => x.withBattery);
line("Entree batterie", (r) => fmt(r.batteryChargeInputKwh) + " kWh", (x) => x.withBattery);
line("Restituee", (r) => fmt(r.batteryDischargeOutputKwh) + " kWh", (x) => x.withBattery);
line("Pertes", (r) => fmt(r.batteryLossesKwh) + " kWh", (x) => x.withBattery);
line("Cycles", (r) => fmt(r.batteryCyclesEquivalent, 1) + "/an", (x) => x.withBattery);
line("SOC moyen", (r) => fmt(r.socAveragePercent, 1) + " %", (x) => x.withBattery);

header("GAIN APPORTE PAR LA BATTERIE");
line("Autonomie (points)", (r) => "+" + fmt(r.deltaPoints, 1) + " pts", (x) => ({
  deltaPoints: x.withBattery.autonomyRate - x.withoutBattery.autonomyRate
}));
line("Autonomie (relatif)", (r) => "+" + fmt(r.rel, 1) + " %", (x) => ({
  rel: ((x.withBattery.autonomyRate - x.withoutBattery.autonomyRate) / x.withoutBattery.autonomyRate) * 100
}));
line("Reseau evite", (r) => fmt(r.avoided) + " kWh", (x) => ({
  avoided: x.withoutBattery.gridImportKwh - x.withBattery.gridImportKwh
}));
line("Reseau evite (relatif)", (r) => "-" + fmt(r.rel, 1) + " %", (x) => ({
  rel: ((x.withoutBattery.gridImportKwh - x.withBattery.gridImportKwh) / x.withoutBattery.gridImportKwh) * 100
}));
line("Autoconsommation (pts)", (r) => "+" + fmt(r.deltaPoints, 1) + " pts", (x) => ({
  deltaPoints: x.withBattery.selfConsumptionRate - x.withoutBattery.selfConsumptionRate
}));
line("Bridage evite", (r) => fmt(r.avoided) + " kWh", (x) => ({
  avoided: x.withoutBattery.curtailedKwh - x.withBattery.curtailedKwh
}));

console.log("\n########## INTEGRITE ##########");
results.forEach((r) => {
  const problems = checkIntegrity(r);
  console.log(`${r.profile.label.padEnd(22)} ${problems.length === 0 ? "OK (production/consommation exactes, bilans fermes, gridExport 0, SOC et puissances respectes)" : problems.join(" | ")}`);
});

console.log("\n########## PART DE CONSOMMATION EN JOURNEE (9h-17h) ##########");
results.forEach((r) => {
  const hours = buildStandardDailyProfileV1(PROJECT.annualConsumptionKwh, r.profile.key, {}).hours;
  const total = hours.reduce((a, b) => a + b, 0);
  const daytime = hours.slice(9, 17).reduce((a, b) => a + b, 0);
  console.log(`${r.profile.label.padEnd(22)} ${fmt((daytime / total) * 100, 1)} %`);
});
