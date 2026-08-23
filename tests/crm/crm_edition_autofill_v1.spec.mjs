import assert from "node:assert/strict";
import {
  analyzeEditionRawTextV1,
  mergeEditionFormWithAnalysisV1,
} from "../../frontend/js/crm/edition/CrmEditionAutofillV1.js";

function run(name, fn) {
  try {
    fn();
    console.log(`OK - ${name}`);
  } catch (error) {
    console.error(`KO - ${name}`);
    throw error;
  }
}

run("TEST 1 - extraction complète identité et contact", () => {
  const result = analyzeEditionRawTextV1(`Jean Dupont\n12 rue des Lilas\n75015 Paris\n06 12 34 56 78\njean.dupont@email.fr`);
  assert.equal(result.parsed.firstName, "Jean");
  assert.equal(result.parsed.lastName, "Dupont");
  assert.equal(result.parsed.address, "12 rue des Lilas");
  assert.equal(result.parsed.postalCode, "75015");
  assert.equal(result.parsed.city, "Paris");
  assert.equal(result.parsed.phone, "0612345678");
  assert.equal(result.parsed.email, "jean.dupont@email.fr");
});

run("TEST 2 - prénom + téléphone partiels non bloquants", () => {
  const merged = mergeEditionFormWithAnalysisV1({}, "Jean 0612345678");
  assert.equal(merged.form.firstName, "Jean");
  assert.equal(merged.form.phone, "0612345678");
});

run("TEST 3 - notes conservées avec texte libre", () => {
  const merged = mergeEditionFormWithAnalysisV1({ notes: "Ancienne note" }, "Client à rappeler vendredi, intéressé par 9 kWc");
  assert.match(merged.form.notes, /Ancienne note/);
  assert.match(merged.form.notes, /intéressé par 9 kWc/i);
});

run("TEST 4 - téléphone seul", () => {
  const merged = mergeEditionFormWithAnalysisV1({}, "06 12 34 56 78");
  assert.equal(merged.form.phone, "0612345678");
  assert.equal(merged.form.firstName || "", "");
  assert.equal(merged.form.email || "", "");
});

run("TEST 5 - ne pas écraser une valeur existante par vide", () => {
  const merged = mergeEditionFormWithAnalysisV1(
    { email: "manuel@email.fr", address: "Adresse manuelle", notes: "Note manuelle" },
    "Jean 0612345678"
  );
  assert.equal(merged.form.email, "manuel@email.fr");
  assert.equal(merged.form.address, "Adresse manuelle");
  assert.equal(merged.form.phone, "0612345678");
});

console.log("crm_edition_autofill_v1.spec.mjs completed");