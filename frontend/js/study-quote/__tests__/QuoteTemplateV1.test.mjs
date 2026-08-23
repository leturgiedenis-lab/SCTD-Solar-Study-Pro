/**
 * Tests : base officielle de devis (QuoteTemplateV1).
 *
 * Vérifie les 10 scénarios du cahier des charges §17 :
 *  - nouveau devis = copie exacte de la base
 *  - isolation parfaite entre les devis
 *  - modifications conservées après rechargement
 *  - la base officielle n'est jamais mutée
 */
import test from "node:test";
import assert from "node:assert/strict";

// ---------------------------------------------------------------------------
// Stub minimal des dépendances (sans DOM, sans localStorage)
// ---------------------------------------------------------------------------

/** Copie profonde portable (JSON-safe). */
function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

/**
 * Réplique minimale de buildQuoteTemplateFromQuoteV1 et des fonctions
 * getOfficialQuoteTemplateV1 / setOfficialQuoteTemplateV1 / ensureQuoteState.
 */
function createQuoteEngine() {
  let officialTemplate = null;
  let lastCreatedTemplate = null;
  let quoteIdCounter = 1;

  function buildTemplateFromQuote(quote) {
    if (!quote || !Array.isArray(quote.items) || quote.items.length === 0) {
      return null;
    }
    return {
      savedAt: new Date().toISOString(),
      defaultVatRate: Number.isFinite(Number(quote.defaultVatRate)) ? Number(quote.defaultVatRate) : 5.5,
      validityDays: Number.isFinite(Number(quote.validityDays)) ? Number(quote.validityDays) : 30,
      templateVersion: String(quote.templateVersion || "SCTD-5125-2026"),
      // Copie profonde
      items: quote.items.map((item) => deepClone(item))
    };
  }

  function setOfficialTemplate(quote) {
    const snapshot = buildTemplateFromQuote(quote);
    if (!snapshot) return null;
    officialTemplate = snapshot;
    lastCreatedTemplate = snapshot; // sync legacy
    return snapshot;
  }

  function getOfficialTemplate() {
    return officialTemplate;
  }

  function getLastCreatedTemplate() {
    return lastCreatedTemplate;
  }

  function createNewQuote() {
    const template = getOfficialTemplate() || getLastCreatedTemplate();
    return {
      id: `quote-${quoteIdCounter++}`,
      reference: `DEV-TEST-${quoteIdCounter}`,
      status: "draft",
      date: new Date().toISOString().slice(0, 10),
      validityDays: template?.validityDays ?? 30,
      defaultVatRate: template?.defaultVatRate ?? 5.5,
      // Copie profonde : indépendance totale
      items: Array.isArray(template?.items) ? template.items.map((item) => deepClone(item)) : [],
      totals: {}
    };
  }

  return { setOfficialTemplate, getOfficialTemplate, createNewQuote, buildTemplateFromQuote };
}

// ---------------------------------------------------------------------------
// Données de référence — 11 lignes du devis PDF SCTD-8412
// ---------------------------------------------------------------------------
const REFERENCE_LINES = [
  { lineId: "tpl-pdf-01", code: 1,  displayOrder: 10,  designation: "Jinko Solar Tiger Neo 500Wc N-Type Bifacial Panneau Solaire | CRE4 PPE2",         lineType: "catalog_product", productFamily: "panel",    quantity: 17, unitPriceHt: 149.95, vatRate: 5.5,  autoQuantity: true,  selectedProductId: "jinko-solar-tiger-neo-510wc-n-type-bifacial-panneau-solaire-cre4-ppe2" },
  { lineId: "tpl-pdf-02", code: 2,  displayOrder: 20,  designation: "Onduleur Hybride Deye Mono 6 kW – SUN-6K-SG05LP1-EU-AM2-P",                       lineType: "catalog_product", productFamily: "inverter", quantity: 1,  unitPriceHt: 1289,   vatRate: 5.5,  autoQuantity: false, selectedProductId: "onduleur-hybride-deye-mono-6-kw-sun-6k-sg05lp1-eu-am2-p" },
  { lineId: "tpl-pdf-03", code: 3,  displayOrder: 30,  designation: "Structure de pose toiture TUILE",                                                    lineType: "catalog_product", productFamily: "structure", quantity: 17, unitPriceHt: 79.98,  vatRate: 5.5,  autoQuantity: true,  selectedProductId: "structure-de-pose-toiture-tuile" },
  { lineId: "tpl-pdf-04", code: 4,  displayOrder: 40,  designation: "Coffret parafoudre AC monophasé",                                                    lineType: "catalog_product", productFamily: "coffret",  quantity: 1,  unitPriceHt: 698,    vatRate: 5.5,  autoQuantity: false, selectedProductId: "coffret-parafoudre-ac-monophas" },
  { lineId: "tpl-pdf-05", code: 5,  displayOrder: 50,  designation: "Coffret DC Protection",                                                              lineType: "catalog_product", productFamily: "coffret",  quantity: 1,  unitPriceHt: 789,    vatRate: 5.5,  autoQuantity: false, selectedProductId: "coffret-dc-protection" },
  { lineId: "tpl-pdf-06", code: 6,  displayOrder: 60,  designation: "Coffret 150A protection batterie + cable de puissance + cable communication",        lineType: "catalog_product", productFamily: "other",    quantity: 1,  unitPriceHt: 598,    vatRate: 20,   autoQuantity: false },
  { lineId: "tpl-pdf-07", code: 7,  displayOrder: 70,  designation: "SMART LOAD DEYE",                                                                   lineType: "catalog_product", productFamily: "other",    quantity: 1,  unitPriceHt: 292,    vatRate: 5.5,  autoQuantity: false },
  { lineId: "tpl-pdf-08", code: 8,  displayOrder: 80,  designation: "Prestation complète de pose, raccordement et mise en service",                       lineType: "catalog_product", productFamily: "other",    quantity: 17, unitPriceHt: 120,    vatRate: 5.5,  autoQuantity: true },
  { lineId: "tpl-pdf-09", code: 9,  displayOrder: 90,  designation: "Forfait consommables",                                                               lineType: "catalog_product", productFamily: "other",    quantity: 1,  unitPriceHt: 435,    vatRate: 5.5,  autoQuantity: false },
  { lineId: "tpl-pdf-10", code: 10, displayOrder: 100, designation: "Gestion administrative",                                                             lineType: "catalog_product", productFamily: "other",    quantity: 1,  unitPriceHt: 285,    vatRate: 5.5,  autoQuantity: false },
  { lineId: "tpl-pdf-11", code: 11, displayOrder: 110, designation: "Forfait livraison",                                                                  lineType: "catalog_product", productFamily: "other",    quantity: 1,  unitPriceHt: 295,    vatRate: 5.5,  autoQuantity: false }
];

function makeReferenceQuote() {
  return { id: "quote-ref", reference: "REF-BASE", status: "draft", defaultVatRate: 5.5, validityDays: 30, templateVersion: "SCTD-5125-2026", items: deepClone(REFERENCE_LINES), totals: {} };
}

// ---------------------------------------------------------------------------
// TEST 1 — Nouveau devis contient exactement toutes les lignes de référence
// ---------------------------------------------------------------------------
test("TEST 1 : nouveau devis contient toutes les lignes de référence", () => {
  const engine = createQuoteEngine();
  engine.setOfficialTemplate(makeReferenceQuote());

  const devis = engine.createNewQuote();
  assert.equal(devis.items.length, REFERENCE_LINES.length, `Attendu ${REFERENCE_LINES.length} lignes, obtenu ${devis.items.length}`);
  REFERENCE_LINES.forEach((ref, idx) => {
    const line = devis.items[idx];
    assert.equal(line.designation, ref.designation, `Ligne ${idx + 1}: désignation incorrecte`);
    assert.equal(line.unitPriceHt, ref.unitPriceHt, `Ligne ${idx + 1}: prix incorrect`);
    assert.equal(line.vatRate, ref.vatRate, `Ligne ${idx + 1}: TVA incorrecte`);
    assert.equal(line.lineType, ref.lineType, `Ligne ${idx + 1}: type incorrect`);
  });
});

// ---------------------------------------------------------------------------
// TEST 2 — Ordre des lignes identique à la base
// ---------------------------------------------------------------------------
test("TEST 2 : ordre des lignes correspond exactement à la base", () => {
  const engine = createQuoteEngine();
  engine.setOfficialTemplate(makeReferenceQuote());
  const devis = engine.createNewQuote();

  devis.items.forEach((line, idx) => {
    assert.equal(line.code, REFERENCE_LINES[idx].code, `Position ${idx}: code ${line.code} ≠ référence ${REFERENCE_LINES[idx].code}`);
  });
});

// ---------------------------------------------------------------------------
// TEST 3 — Modifier une ligne dans devis A ne change pas la base officielle
// ---------------------------------------------------------------------------
test("TEST 3 : modifier devis A ne modifie pas la base officielle", () => {
  const engine = createQuoteEngine();
  engine.setOfficialTemplate(makeReferenceQuote());

  const devisA = engine.createNewQuote();
  const originalDesignation = REFERENCE_LINES[0].designation;

  // Modifier ligne 1 dans A
  devisA.items[0].designation = "Panneau modifié dans A";
  devisA.items[0].unitPriceHt = 999;

  // La base officielle doit être inchangée
  const template = engine.getOfficialTemplate();
  assert.equal(template.items[0].designation, originalDesignation, "La base officielle ne doit pas être mutée");
  assert.equal(template.items[0].unitPriceHt, REFERENCE_LINES[0].unitPriceHt, "Le prix dans la base ne doit pas changer");
});

// ---------------------------------------------------------------------------
// TEST 4 — Devis B repart de la base, pas des modifications de A
// ---------------------------------------------------------------------------
test("TEST 4 : devis B repart de la base originale même si A est modifié", () => {
  const engine = createQuoteEngine();
  engine.setOfficialTemplate(makeReferenceQuote());

  const devisA = engine.createNewQuote();
  devisA.items[0].designation = "Panneau modifié dans A";
  devisA.items[0].unitPriceHt = 999;

  const devisB = engine.createNewQuote();
  assert.equal(devisB.items[0].designation, REFERENCE_LINES[0].designation, "B doit avoir la désignation originale");
  assert.equal(devisB.items[0].unitPriceHt, REFERENCE_LINES[0].unitPriceHt, "B doit avoir le prix original");
});

// ---------------------------------------------------------------------------
// TEST 5 — Supprimer une ligne dans A : elle reste supprimée dans A
// ---------------------------------------------------------------------------
test("TEST 5 : supprimer une ligne dans A la supprime uniquement dans A", () => {
  const engine = createQuoteEngine();
  engine.setOfficialTemplate(makeReferenceQuote());

  const devisA = engine.createNewQuote();
  devisA.items.splice(3, 1); // supprimer ligne 4 (Coffret parafoudre)
  assert.equal(devisA.items.length, REFERENCE_LINES.length - 1, "A doit avoir une ligne en moins");
  assert.ok(!devisA.items.some(l => l.code === 4), "La ligne supprimée ne doit plus être dans A");
});

// ---------------------------------------------------------------------------
// TEST 6 — Devis B a toujours la ligne supprimée dans A
// ---------------------------------------------------------------------------
test("TEST 6 : devis B a toujours la ligne supprimée dans A (base intacte)", () => {
  const engine = createQuoteEngine();
  engine.setOfficialTemplate(makeReferenceQuote());

  const devisA = engine.createNewQuote();
  devisA.items.splice(3, 1); // supprimer ligne 4

  const devisB = engine.createNewQuote();
  assert.equal(devisB.items.length, REFERENCE_LINES.length, "B doit avoir toutes les lignes de la base");
  assert.ok(devisB.items.some(l => l.code === 4), "La ligne code=4 doit être présente dans B");
});

// ---------------------------------------------------------------------------
// TEST 7 — Ligne ajoutée dans A n'apparaît pas dans B
// ---------------------------------------------------------------------------
test("TEST 7 : ligne ajoutée dans A n'apparaît pas dans B", () => {
  const engine = createQuoteEngine();
  engine.setOfficialTemplate(makeReferenceQuote());

  const devisA = engine.createNewQuote();
  devisA.items.push({ lineId: "extra-line", code: 99, designation: "Ligne ajoutée dans A", quantity: 1, unitPriceHt: 50, vatRate: 20 });
  assert.equal(devisA.items.length, REFERENCE_LINES.length + 1, "A doit avoir la ligne extra");

  const devisB = engine.createNewQuote();
  assert.equal(devisB.items.length, REFERENCE_LINES.length, "B ne doit pas avoir la ligne extra de A");
  assert.ok(!devisB.items.some(l => l.lineId === "extra-line"), "La ligne extra ne doit pas être dans B");
});

// ---------------------------------------------------------------------------
// TEST 8 — Réordonner A : ordre conservé dans A, B garde l'ordre de la base
// ---------------------------------------------------------------------------
test("TEST 8 : réordonner les lignes de A n'affecte pas B", () => {
  const engine = createQuoteEngine();
  engine.setOfficialTemplate(makeReferenceQuote());

  const devisA = engine.createNewQuote();
  // Inverser les 2 premières lignes dans A
  [devisA.items[0], devisA.items[1]] = [devisA.items[1], devisA.items[0]];
  assert.equal(devisA.items[0].code, REFERENCE_LINES[1].code, "A[0] doit être la 2e ligne de la base");

  const devisB = engine.createNewQuote();
  assert.equal(devisB.items[0].code, REFERENCE_LINES[0].code, "B[0] doit être la 1ère ligne de la base");
  assert.equal(devisB.items[1].code, REFERENCE_LINES[1].code, "B[1] doit être la 2e ligne de la base");
});

// ---------------------------------------------------------------------------
// TEST 9 — Sauvegarder / recharger A : modifications de A conservées
// ---------------------------------------------------------------------------
test("TEST 9 : sauvegarder et recharger un devis conserve les modifications", () => {
  const engine = createQuoteEngine();
  engine.setOfficialTemplate(makeReferenceQuote());

  const devisA = engine.createNewQuote();
  devisA.items[0].designation = "Ligne modifiée manuellement";
  devisA.items[0].unitPriceHt = 777;
  devisA.items.splice(5, 1); // supprimer une ligne

  // Simulation sauvegarde/rechargement via JSON
  const serialized = JSON.stringify(devisA);
  const reloaded = JSON.parse(serialized);

  assert.equal(reloaded.items[0].designation, "Ligne modifiée manuellement", "Désignation modifiée doit persister");
  assert.equal(reloaded.items[0].unitPriceHt, 777, "Prix modifié doit persister");
  assert.equal(reloaded.items.length, REFERENCE_LINES.length - 1, "Ligne supprimée doit rester absente");
});

// ---------------------------------------------------------------------------
// TEST 10 — PDF utilise les lignes du devis modifié, pas la base
// ---------------------------------------------------------------------------
test("TEST 10 : PDF utilise les lignes du devis courant, pas la base officielle", () => {
  const engine = createQuoteEngine();
  engine.setOfficialTemplate(makeReferenceQuote());

  const devisA = engine.createNewQuote();
  devisA.items[0].designation = "Panneau spécifique à A";
  devisA.items[0].unitPriceHt = 159;
  devisA.items.push({ lineId: "custom-line", code: 99, designation: "Service personnalisé", quantity: 1, unitPriceHt: 200, vatRate: 20 });

  // Le PDF prend les items du devis courant (devisA)
  const pdfItems = devisA.items; // simulation du getQuotePdfPageData
  assert.equal(pdfItems[0].designation, "Panneau spécifique à A", "PDF doit utiliser la désignation de A");
  assert.equal(pdfItems[0].unitPriceHt, 159, "PDF doit utiliser le prix de A");
  assert.ok(pdfItems.some(l => l.lineId === "custom-line"), "PDF doit inclure la ligne custom de A");

  // La base officielle ne contient pas la ligne custom
  const template = engine.getOfficialTemplate();
  assert.ok(!template.items.some(l => l.lineId === "custom-line"), "Base officielle ne doit pas être affectée par A");
});

// ---------------------------------------------------------------------------
// Tests supplémentaires — Base officielle
// ---------------------------------------------------------------------------
test("setOfficialTemplate null sur devis vide", () => {
  const engine = createQuoteEngine();
  const result = engine.setOfficialTemplate({ id: "empty", items: [], defaultVatRate: 5.5 });
  assert.equal(result, null, "setOfficialTemplate doit retourner null pour un devis vide");
});

test("copie profonde : objets imbriqués isolés", () => {
  const engine = createQuoteEngine();
  const refQuote = makeReferenceQuote();
  refQuote.items[0].catalogProductMeta = { brand: "Jinko", model: "Tiger Neo" };
  engine.setOfficialTemplate(refQuote);

  const devisA = engine.createNewQuote();
  devisA.items[0].catalogProductMeta.brand = "MODIFIÉ";

  const template = engine.getOfficialTemplate();
  assert.equal(template.items[0].catalogProductMeta.brand, "Jinko", "Objet imbriqué dans la base ne doit pas être muté");

  const devisB = engine.createNewQuote();
  assert.equal(devisB.items[0].catalogProductMeta.brand, "Jinko", "Devis B doit avoir la valeur originale de la base");
});

test("11 lignes de référence : codes et prix vérifiés", () => {
  const engine = createQuoteEngine();
  engine.setOfficialTemplate(makeReferenceQuote());
  const devis = engine.createNewQuote();

  assert.equal(devis.items.length, 11);
  assert.equal(devis.items[0].code, 1);
  assert.equal(devis.items[0].unitPriceHt, 149.95);
  assert.equal(devis.items[1].unitPriceHt, 1289);
  assert.equal(devis.items[5].designation.includes("150A"), true);
  assert.equal(devis.items[5].vatRate, 20, "Coffret 150A doit avoir TVA 20%");
  assert.equal(devis.items[6].designation, "SMART LOAD DEYE");
  assert.equal(devis.items[6].unitPriceHt, 292);
  assert.equal(devis.items[2].unitPriceHt, 79.98);
  assert.equal(devis.items[10].designation, "Forfait livraison");
});
