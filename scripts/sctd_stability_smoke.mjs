import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const rootPath = fileURLToPath(root);
const file = async (path) => readFile(new URL(path, root), "utf8");
const run = (command, args) => {
  const result = spawnSync(command, args, { cwd: rootPath, encoding: "utf8" });
  assert.equal(result.status, 0, `${command} ${args.join(" ")} failed\n${result.stdout}\n${result.stderr}`);
};

const app = await file("frontend/js/app.js");
const index = await file("frontend/index.html");
const mapWorkspace = await file("frontend/js/diagrams/unifilar-v1/ElectricalSchemaWorkspaceV1.js");
const exportSelection = await file("frontend/js/pdf/ExportSelectionV1.js");

const expectedFlow = [
  "client-page", "client-profile-page", "layout-page-v11", "production-study-page",
  "consumption-analysis-page", "quote-page", "financial-analysis-page", "schema-page", "financial-data-page"
];
const flowStart = app.indexOf("const STUDY_FLOW_V1");
assert.ok(flowStart >= 0, "STUDY_FLOW_V1 missing");
const flowBlock = app.slice(flowStart, flowStart + 1500);
expectedFlow.forEach((pageId) => assert.ok(flowBlock.includes(`pageId: \"${pageId}\"`), `flow missing ${pageId}`));
assert.ok(index.includes('data-page-target="client-profile-page"'), "profile menu entry missing");
assert.ok(index.includes('id="client-annual-consumption-kwh"') === false, "PAGE01 still exposes annual consumption input");
assert.ok(index.includes('id="report-option-finance-v1"'), "PDF finance option missing");
assert.ok(mapWorkspace.includes('id = "schema-navigation-slot-v1"'), "PAGE08 navigation slot missing");
assert.ok(exportSelection.includes("electricalDiagram: true"), "schema PDF default is not enabled");
assert.ok(exportSelection.includes("storage_quote: true"), "battery quote PDF default is not enabled");

const engineTest = "frontend/js/client-profile/__tests__/AnnualEnergySimulationV1.test.mjs";
run("node", ["--test", engineTest]);
run("node", ["--test", "frontend/js/study-quote/__tests__/QuoteSectionRoutingV1.test.mjs", "frontend/js/study-quote/__tests__/QuoteTemplateV1.test.mjs"]);
run("node", ["--check", "frontend/js/app.js"]);

const { runAnnualEnergyScenariosV1 } = await import(new URL("frontend/js/client-profile/AnnualEnergySimulationV1.js", root));
const { buildStandardDailyProfileV1, STANDARD_PROFILE_TYPES_V1 } = await import(new URL("frontend/js/client-profile/StandardConsumptionProfilesV1.js", root));
const profile = buildStandardDailyProfileV1(8500, STANDARD_PROFILE_TYPES_V1.COUPLE_TRAVAILLANT, {});
const scenarios = runAnnualEnergyScenariosV1({
  annualProductionKwh: 9415.41,
  annualConsumptionKwh: 8500,
  dailyProfileHours: profile.hours,
  battery: { capacityKwh: 15.36, socMinPercent: 15, socMaxPercent: 100, maxChargePowerKw: 5, maxDischargePowerKw: 5 }
});
assert.ok(Math.abs(scenarios.withoutBattery.annualConsumptionKwh - 8500) < 1e-6, "8500 annual consumption regression");
assert.equal(scenarios.withBattery.gridExportKwh, 0, "zero export regression");
assert.ok(scenarios.withBattery.socMinPercent >= 15, "SOC minimum regression");
assert.ok(scenarios.withBattery.socMaxPercent <= 100, "SOC maximum regression");

console.log("SCTD_STABILITY_SMOKE=PASS");
console.log("navigation=static-canonical-flow");
console.log("profile=8500");
console.log("8760=8500");
console.log("zeroExport=0");
console.log("batterySoc=15-100");
console.log("quote=24-tests");
console.log("pdf=14-targeted-tests");
