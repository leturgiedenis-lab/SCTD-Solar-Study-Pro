import assert from "node:assert/strict";
import { parseQuickProjectDescription } from "../../frontend/js/autofill/QuickProjectParserV1.js";

function run(name, fn) {
  try {
    fn();
    console.log(`OK - ${name}`);
  } catch (error) {
    console.error(`KO - ${name}`);
    throw error;
  }
}

run("TEST 1 - Schema strict sans civilite", () => {
  const result = parseQuickProjectDescription(`Mme Claire Martin\n06 12 34 56 78\nclaire.martin@email.fr\nProjet 6 kWc`);
  assert.deepEqual(Object.keys(result).sort(), ["client", "confidence", "project", "roof", "warnings"]);
  assert.equal(result.client.firstName, "Claire");
  assert.equal(result.client.lastName, "Martin");
  assert.equal(result.client.civility, undefined);
  assert.equal(result.client.address?.postcode, undefined);
  assert.equal(result.project.installationType, undefined);
});

run("TEST 2 - Adresse complete normalisee", () => {
  const result = parseQuickProjectDescription(`Jean Dupont\n12 bis rue des Lilas\n69000 Lyon`);
  assert.equal(result.client.address.streetNumber, "12 bis");
  assert.equal(result.client.address.streetName, "rue des Lilas");
  assert.equal(result.client.address.postalCode, "69000");
  assert.equal(result.client.address.city, "Lyon");
  assert.equal(result.client.address.addressLine, "12 bis rue des Lilas");
});

run("TEST 3 - Toiture tuile et phase mono", () => {
  const result = parseQuickProjectDescription(`Toiture tuile mecanique\nMonophase\nProjet 6 kWc\nConsommation 7800 kWh`);
  assert.equal(result.roof.coveringType, "tile");
  assert.equal(result.roof.coveringSubtype, "mechanical_tile");
  assert.equal(result.project.electricalPhase, "single_phase");
  assert.equal(result.project.pvPowerKwc, 6);
  assert.equal(result.project.annualConsumptionKwh, 7800);
});

run("TEST 4 - Toiture ardoise et phase tri", () => {
  const result = parseQuickProjectDescription(`Ardoise naturelle\nTriphase\n9 kWc`);
  assert.equal(result.roof.coveringType, "slate");
  assert.equal(result.roof.coveringSubtype, "natural_slate");
  assert.equal(result.project.electricalPhase, "three_phase");
  assert.equal(result.project.pvPowerKwc, 9);
});

run("TEST 5 - Batterie negation prioritaire", () => {
  const result = parseQuickProjectDescription(`Projet 9 kWc\nAvec batterie 10 kWh\nSans batterie`);
  assert.equal(result.project.batteryRequired, false);
  assert.equal(result.project.batteryCapacityKwh, 10);
  assert.ok(result.warnings.some((item) => /contradictoire batterie/i.test(item)));
});

run("TEST 6 - Informations manquantes non bloquantes", () => {
  const result = parseQuickProjectDescription(`Monophase`);
  assert.equal(result.project.electricalPhase, "single_phase");
  assert.equal(result.project.pvPowerKwc, null);
  assert.equal(result.project.annualConsumptionKwh, null);
  assert.equal(result.project.batteryRequired, null);
  assert.equal(result.client.firstName, null);
  assert.equal(result.client.lastName, null);
  assert.ok(Array.isArray(result.warnings));
});

run("TEST 7 - Valeurs unites et confiance", () => {
  const result = parseQuickProjectDescription(`M. Paul Durand\n11 500 kWh/an\n6000 Wc\nBatterie`);
  assert.equal(result.client.firstName, "Paul");
  assert.equal(result.client.lastName, "Durand");
  assert.equal(result.project.annualConsumptionKwh, 11500);
  assert.equal(result.project.pvPowerKwc, 6);
  assert.equal(result.project.batteryRequired, null);
  assert.equal(result.project.batteryCapacityKwh, null);
  assert.ok(result.warnings.some((item) => /batterie a confirmer/i.test(item)));
  assert.ok(result.confidence["project.pvPowerKwc"]);
  assert.ok(result.confidence["project.annualConsumptionKwh"]);
});

run("TEST 8 - STOP ADRESSE sur vocabulaire projet", () => {
  const result = parseQuickProjectDescription(`Thomas Chaussin,
monophasé,
thomas_chaussin@hotmail.com,
21 Rue de la Perrière,
58000 Saint-Éloi,
consommation 11000,
9 kWc,
tuile,
0660522327`);

  assert.equal(result.client.firstName, "Thomas");
  assert.equal(result.client.lastName, "Chaussin");
  assert.equal(result.client.email, "thomas_chaussin@hotmail.com");
  assert.equal(result.client.phone, "0660522327");
  assert.equal(result.client.address.addressLine, "21 Rue de la Perrière");
  assert.equal(result.client.address.postalCode, "58000");
  assert.equal(result.client.address.city, "Saint-Éloi");
  assert.equal(result.project.annualConsumptionKwh, 11000);
  assert.equal(result.project.pvPowerKwc, 9);
  assert.equal(result.project.electricalPhase, "single_phase");
  assert.equal(result.roof.coveringType, "tile");
  assert.ok(!/consommation|kwh|kwc|tuile|mono/i.test(String(result.client.address.city || "")));
});

run("TEST 9 - Adresse simple sans contamination projet", () => {
  const result = parseQuickProjectDescription(`12 rue des Lilas
69000 Lyon
6 kWc
8000 kWh
tuile`);

  assert.equal(result.client.address.addressLine, "12 rue des Lilas");
  assert.equal(result.client.address.postalCode, "69000");
  assert.equal(result.client.address.city, "Lyon");
  assert.equal(result.project.annualConsumptionKwh, 8000);
  assert.equal(result.project.pvPowerKwc, 6);
  assert.equal(result.roof.coveringType, "tile");
});

console.log("quick_project_parser_v1.spec.mjs completed");
