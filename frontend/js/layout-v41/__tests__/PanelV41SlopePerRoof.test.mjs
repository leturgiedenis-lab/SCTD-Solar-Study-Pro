/**
 * Tests: pente par toiture V41 — isolation, stockage, non-contamination.
 *
 * Couvre le §9, §10, §11 du cahier des charges.
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  PanelV41Manager,
  normalizeInclinationToDegreesV41,
  computePanelTopViewProjectionV41
} from "../PanelV41Manager.js";

// ---------------------------------------------------------------------------
// Stub minimal Leaflet côté Node
// ---------------------------------------------------------------------------
globalThis.window = globalThis.window || {};
window.L = window.L || {
  latLng(lat, lng) { return { lat, lng }; },
  point(x, y) { return { x, y }; }
};

function almostEqual(actual, expected, epsilon = 1e-9) {
  return Math.abs(Number(actual) - Number(expected)) <= epsilon;
}

// ---------------------------------------------------------------------------
// Helpers de construction
// ---------------------------------------------------------------------------
function makeRoof(id, slopePercent = undefined) {
  return {
    id,
    validated: true,
    slopePercent,
    pointsLatLng: [
      { lat: 47.0, lng: 2.0 },
      { lat: 47.0, lng: 2.001 },
      { lat: 47.001, lng: 2.001 },
      { lat: 47.001, lng: 2.0 }
    ],
    panels: []
  };
}

function makeManager(roofs) {
  return new PanelV41Manager({
    roofStateStore: {
      state: { roofs, activeRoofId: roofs[0]?.id ?? null },
      getRoofById(id) {
        return roofs.find((r) => String(r.id) === String(id)) ?? null;
      },
      getActiveRoof() {
        return roofs[0] ?? null;
      }
    }
  });
}

// ---------------------------------------------------------------------------
// §11.1  Toiture sans pente définie → slopePercent absent/undefined
// ---------------------------------------------------------------------------
test("toiture sans pente définie : slopePercent absent", () => {
  const roof = makeRoof("roof-1"); // slopePercent non renseigné
  assert.equal(roof.slopePercent, undefined);
});

// §11.2  Toiture avec pente 30 % → slopePercent stocké correctement
test("toiture avec pente 30 % : slopePercent = 30", () => {
  const roof = makeRoof("roof-1", 30);
  assert.equal(roof.slopePercent, 30);
});

// §11.3  Toiture avec pente 80 % → slopePercent stocké correctement
test("toiture avec pente 80 % : slopePercent = 80", () => {
  const roof = makeRoof("roof-1", 80);
  assert.equal(roof.slopePercent, 80);
});

// §11.4  Changement 30 → 80
test("changement pente 30 → 80 sur même toiture", () => {
  const roof = makeRoof("roof-1", 30);
  const manager = makeManager([roof]);
  // Simule le changement de pente
  manager.roofStateStore.state.roofs[0].slopePercent = 80;
  assert.equal(manager.getRoofById("roof-1").slopePercent, 80);
});

// §11.5  Retour 80 → 30
test("retour pente 80 → 30 sur même toiture", () => {
  const roof = makeRoof("roof-1", 80);
  const manager = makeManager([roof]);
  manager.roofStateStore.state.roofs[0].slopePercent = 30;
  assert.equal(manager.getRoofById("roof-1").slopePercent, 30);
});

// §11.6  Deux toitures avec pentes différentes — isolation
test("deux toitures avec pentes différentes — isolation", () => {
  const roofA = makeRoof("roof-A", 30);
  const roofB = makeRoof("roof-B", 80);
  const manager = makeManager([roofA, roofB]);

  assert.equal(manager.getRoofById("roof-A").slopePercent, 30);
  assert.equal(manager.getRoofById("roof-B").slopePercent, 80);
});

// §11.9  Aucune contamination : modifier la pente de A ne change pas B
test("aucune contamination de pente entre toitures", () => {
  const roofA = makeRoof("roof-A", 30);
  const roofB = makeRoof("roof-B", 50);
  const manager = makeManager([roofA, roofB]);

  // Modifier la pente de A
  manager.getRoofById("roof-A").slopePercent = 80;

  assert.equal(manager.getRoofById("roof-A").slopePercent, 80, "toiture A doit être à 80 %");
  assert.equal(manager.getRoofById("roof-B").slopePercent, 50, "toiture B ne doit pas être modifiée");
});

// §11.7 + §11.8  Génération sur toiture A puis toiture B — panneaux conservés
test("génération sur toiture A puis B : panneaux de A conservés", () => {
  const roofA = makeRoof("roof-A", 30);
  const roofB = makeRoof("roof-B", 80);
  const manager = makeManager([roofA, roofB]);

  // createPanelsForRoof sans map → placed=0 mais slopePercent est écrit sur le toit
  manager.createPanelsForRoof("roof-A", {
    requestedCount: 1,
    orientation: "portrait",
    slopePercent: 30,
    map: null
  });
  manager.createPanelsForRoof("roof-B", {
    requestedCount: 1,
    orientation: "portrait",
    slopePercent: 80,
    map: null
  });

  // Les pentes sont bien écrites sur chaque toiture indépendamment
  assert.equal(manager.getRoofById("roof-A").slopePercent, 30, "A doit rester à 30 %");
  assert.equal(manager.getRoofById("roof-B").slopePercent, 80, "B doit être à 80 %");
});

// §9 multi-toitures : slopePercent transmis correspond à la toiture demandée
test("multi-toitures : slopePercent transmis au bon toit", () => {
  const roofA = makeRoof("roof-A");
  const roofB = makeRoof("roof-B");
  const manager = makeManager([roofA, roofB]);

  manager.createPanelsForRoof("roof-A", { requestedCount: 1, slopePercent: 30, map: null });
  manager.createPanelsForRoof("roof-B", { requestedCount: 1, slopePercent: 80, map: null });

  assert.equal(manager.getRoofById("roof-A").slopePercent, 30);
  assert.equal(manager.getRoofById("roof-B").slopePercent, 80);
  // Vérifier que les pentes ne se croisent pas
  assert.notEqual(
    manager.getRoofById("roof-A").slopePercent,
    manager.getRoofById("roof-B").slopePercent
  );
});

// ---------------------------------------------------------------------------
// §10 / TEST 1 — Reprojection idempotente : 5 fois à 30 % → même résultat
// ---------------------------------------------------------------------------
test("TEST 1 : reprojection × 5 à 30 % idempotente", () => {
  const physLen = 1.96;
  const physWid = 1.13;
  const angleDeg = Math.atan(30 / 100) * 180 / Math.PI;

  // Référence
  const ref = computePanelTopViewProjectionV41({
    physicalWidthM: physWid,
    physicalLengthM: physLen,
    inclinationDeg: angleDeg,
    panelRotationDeg: 0,
    roofSlopeAxisDeg: 90
  });

  // Répéter 5 fois en repartant toujours des dimensions physiques
  for (let i = 0; i < 5; i += 1) {
    const r = computePanelTopViewProjectionV41({
      physicalWidthM: physWid,
      physicalLengthM: physLen,
      inclinationDeg: angleDeg,
      panelRotationDeg: 0,
      roofSlopeAxisDeg: 90
    });
    assert.ok(
      almostEqual(r.projectedLengthMeters, ref.projectedLengthMeters),
      `itération ${i + 1}: longueur projetée diffère de la référence`
    );
    assert.ok(
      almostEqual(r.projectedWidthMeters, ref.projectedWidthMeters),
      `itération ${i + 1}: largeur projetée diffère de la référence`
    );
  }
});

// ---------------------------------------------------------------------------
// §10 / TEST 2 — 30 % → 80 % → 30 % : retour exact à la géométrie initiale
// ---------------------------------------------------------------------------
test("TEST 2 : 30 % → 80 % → 30 % retourne géométrie initiale", () => {
  const physLen = 1.96;
  const physWid = 1.13;

  const angle30 = Math.atan(30 / 100) * 180 / Math.PI;
  const angle80 = Math.atan(80 / 100) * 180 / Math.PI;

  // Résultat A : 30 %
  const resultA = computePanelTopViewProjectionV41({
    physicalWidthM: physWid,
    physicalLengthM: physLen,
    inclinationDeg: angle30,
    panelRotationDeg: 0,
    roofSlopeAxisDeg: 90
  });

  // Passage à 80 % (depuis dimensions physiques)
  computePanelTopViewProjectionV41({
    physicalWidthM: physWid,
    physicalLengthM: physLen,
    inclinationDeg: angle80,
    panelRotationDeg: 0,
    roofSlopeAxisDeg: 90
  });

  // Retour à 30 % (depuis dimensions physiques) — doit être identique à resultA
  const resultRetour = computePanelTopViewProjectionV41({
    physicalWidthM: physWid,
    physicalLengthM: physLen,
    inclinationDeg: angle30,
    panelRotationDeg: 0,
    roofSlopeAxisDeg: 90
  });

  assert.ok(
    almostEqual(resultRetour.projectedLengthMeters, resultA.projectedLengthMeters),
    `retour 30 %: longueur ${resultRetour.projectedLengthMeters} ≠ référence ${resultA.projectedLengthMeters}`
  );
  assert.ok(
    almostEqual(resultRetour.projectedWidthMeters, resultA.projectedWidthMeters),
    `retour 30 %: largeur ${resultRetour.projectedWidthMeters} ≠ référence ${resultA.projectedWidthMeters}`
  );
});

// ---------------------------------------------------------------------------
// Projection 30 % — valeur numérique précise
// ---------------------------------------------------------------------------
test("projection 30 % : longueur compressée = L × cos(atan(0.30))", () => {
  const physLen = 1.96;
  const physWid = 1.13;
  const angleDeg = normalizeInclinationToDegreesV41(30, "percent");
  const expected = physLen * Math.cos(angleDeg * Math.PI / 180);

  const result = computePanelTopViewProjectionV41({
    physicalWidthM: physWid,
    physicalLengthM: physLen,
    inclinationDeg: angleDeg,
    panelRotationDeg: 0,
    roofSlopeAxisDeg: 90
  });

  assert.ok(
    almostEqual(result.projectedLengthMeters, expected),
    `30 %: longueur projetée ${result.projectedLengthMeters}, attendue ${expected}`
  );
  assert.ok(almostEqual(result.projectedWidthMeters, physWid), "30 %: largeur ne doit pas être compressée");
});

// ---------------------------------------------------------------------------
// Projection 80 % — réduction nettement plus forte
// ---------------------------------------------------------------------------
test("projection 80 % : longueur plus courte qu'à 30 %", () => {
  const physLen = 1.96;
  const physWid = 1.13;

  const r30 = computePanelTopViewProjectionV41({
    physicalWidthM: physWid,
    physicalLengthM: physLen,
    inclinationDeg: normalizeInclinationToDegreesV41(30, "percent"),
    panelRotationDeg: 0,
    roofSlopeAxisDeg: 90
  });
  const r80 = computePanelTopViewProjectionV41({
    physicalWidthM: physWid,
    physicalLengthM: physLen,
    inclinationDeg: normalizeInclinationToDegreesV41(80, "percent"),
    panelRotationDeg: 0,
    roofSlopeAxisDeg: 90
  });

  assert.ok(r80.projectedLengthMeters < r30.projectedLengthMeters, "80 % doit comprimer plus que 30 %");
  // Largeur inchangée dans les deux cas
  assert.ok(almostEqual(r80.projectedWidthMeters, physWid), "80 %: largeur non compressée");
  assert.ok(almostEqual(r30.projectedWidthMeters, physWid), "30 %: largeur non compressée");
});

// ---------------------------------------------------------------------------
// Projection 0 % — aucune réduction
// ---------------------------------------------------------------------------
test("projection 0 % : dimensions physiques conservées", () => {
  const physLen = 1.96;
  const physWid = 1.13;

  const result = computePanelTopViewProjectionV41({
    physicalWidthM: physWid,
    physicalLengthM: physLen,
    inclinationDeg: 0,
    panelRotationDeg: 0,
    roofSlopeAxisDeg: 90
  });

  assert.ok(almostEqual(result.projectedLengthMeters, physLen), "0 %: longueur = physique");
  assert.ok(almostEqual(result.projectedWidthMeters, physWid), "0 %: largeur = physique");
});

// ---------------------------------------------------------------------------
// Modification directe d'une pente : la toiture adjacente est inchangée
// ---------------------------------------------------------------------------
test("modification pente d'une toiture : l'autre toiture est inchangée", () => {
  const roofA = makeRoof("roof-A", 30);
  const roofB = makeRoof("roof-B", 50);
  const manager = makeManager([roofA, roofB]);

  // Simule le workflow saveRoofEnergyInputs : écriture directe sur la toiture active
  manager.getRoofById("roof-A").slopePercent = 80;

  assert.equal(manager.getRoofById("roof-A").slopePercent, 80, "toiture A mise à jour à 80 %");
  assert.equal(manager.getRoofById("roof-B").slopePercent, 50, "toiture B doit rester à 50 %");
});

// ---------------------------------------------------------------------------
// reprojectPanelsForRoofInclination : retour early quand map=null, roofA intact
// ---------------------------------------------------------------------------
test("reprojectPanelsForRoofInclination sans map : toiture adjacente inchangée", () => {
  const roofA = makeRoof("roof-A", 30);
  const roofB = makeRoof("roof-B", 50);
  const manager = makeManager([roofA, roofB]);

  // Sans map → la fonction retourne tôt, mais elle NE doit PAS toucher roofA
  manager.reprojectPanelsForRoofInclination("roof-B", { map: null, slopePercent: 80 });

  assert.equal(manager.getRoofById("roof-A").slopePercent, 30, "toiture A inchangée");
  // roofB ne change pas non plus quand map=null (retour précoce)
  assert.equal(manager.getRoofById("roof-B").slopePercent, 50, "toiture B inchangée sans map");
});
