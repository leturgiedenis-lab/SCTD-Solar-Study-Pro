/**
 * Tests : inclinaison en degrés (slopeDegrees) — §13-§15 du cahier des charges.
 *
 * Vérifie que :
 *  - la projection utilise cos(angleDeg) directement ;
 *  - la migration slopePercent → slopeDegrees est correcte ;
 *  - 35° signifie réellement 35°, pas 35 % ;
 *  - le test non-cumulatif 20° → 35° → 20° est idempotent.
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  PanelV41Manager,
  normalizeInclinationToDegreesV41,
  computePanelTopViewProjectionV41,
  getRoofSlopeDegreesV41
} from "../PanelV41Manager.js";

globalThis.window = globalThis.window || {};
window.L = window.L || {
  latLng(lat, lng) { return { lat, lng }; },
  point(x, y) { return { x, y }; }
};

const PHYS_LEN = 1.96;
const PHYS_WID = 1.13;
const EPS = 1e-9;

function project(angleDeg) {
  return computePanelTopViewProjectionV41({
    physicalWidthM: PHYS_WID,
    physicalLengthM: PHYS_LEN,
    inclinationDeg: angleDeg,
    panelRotationDeg: 0,
    roofSlopeAxisDeg: 90
  });
}

function almostEqual(a, b, eps = EPS) {
  return Math.abs(Number(a) - Number(b)) <= eps;
}

// ---------------------------------------------------------------------------
// §13 — Facteurs de projection pour les angles canoniques
// ---------------------------------------------------------------------------
test("0° : facteur = 1, dimensions physiques conservées", () => {
  const r = project(0);
  assert.ok(almostEqual(r.projectedLengthMeters, PHYS_LEN), `longueur attendue ${PHYS_LEN}, obtenue ${r.projectedLengthMeters}`);
  assert.ok(almostEqual(r.projectedWidthMeters, PHYS_WID), "largeur doit rester physique à 0°");
});

test("30° : facteur ≈ 0.8660254", () => {
  const expected = PHYS_LEN * Math.cos(30 * Math.PI / 180);
  const r = project(30);
  assert.ok(almostEqual(r.projectedLengthMeters, expected), `30° : ${r.projectedLengthMeters} ≠ ${expected}`);
  const factor = r.projectedLengthMeters / PHYS_LEN;
  assert.ok(almostEqual(factor, Math.cos(30 * Math.PI / 180), 1e-9), `facteur 30° = ${factor}`);
});

test("35° : facteur ≈ 0.8191520", () => {
  const expected = PHYS_LEN * Math.cos(35 * Math.PI / 180);
  const r = project(35);
  assert.ok(almostEqual(r.projectedLengthMeters, expected), `35° : ${r.projectedLengthMeters} ≠ ${expected}`);
  const factor = r.projectedLengthMeters / PHYS_LEN;
  assert.ok(almostEqual(factor, Math.cos(35 * Math.PI / 180), 1e-9), `facteur 35° = ${factor}`);
});

test("45° : facteur ≈ 0.7071068", () => {
  const expected = PHYS_LEN * Math.cos(45 * Math.PI / 180);
  const r = project(45);
  assert.ok(almostEqual(r.projectedLengthMeters, expected), `45° : ${r.projectedLengthMeters} ≠ ${expected}`);
  const factor = r.projectedLengthMeters / PHYS_LEN;
  assert.ok(almostEqual(factor, Math.SQRT1_2, 1e-9), `facteur 45° = ${factor}`);
});

test("80° : facteur ≈ 0.1736482", () => {
  const expected = PHYS_LEN * Math.cos(80 * Math.PI / 180);
  const r = project(80);
  assert.ok(almostEqual(r.projectedLengthMeters, expected), `80° : ${r.projectedLengthMeters} ≠ ${expected}`);
  const factor = r.projectedLengthMeters / PHYS_LEN;
  assert.ok(almostEqual(factor, Math.cos(80 * Math.PI / 180), 1e-9), `facteur 80° = ${factor}`);
});

test("35° comprime plus que 30°", () => {
  assert.ok(project(35).projectedLengthMeters < project(30).projectedLengthMeters);
});

test("45° comprime plus que 35°", () => {
  assert.ok(project(45).projectedLengthMeters < project(35).projectedLengthMeters);
});

// ---------------------------------------------------------------------------
// §13 — 35 degrés ≠ 35 % : vérification explicite
// ---------------------------------------------------------------------------
test("35° est différent de la projection qui utiliserait 35 % (ancien comportement)", () => {
  const old35pct_angleDeg = Math.atan(35 / 100) * 180 / Math.PI; // ≈ 19.29°
  const proj35deg = project(35);
  const proj35pctLegacy = project(old35pct_angleDeg);

  // 35° doit donner une projection PLUS courte que "35 % converti"
  assert.ok(
    proj35deg.projectedLengthMeters < proj35pctLegacy.projectedLengthMeters,
    `35° (${proj35deg.projectedLengthMeters.toFixed(4)} m) doit être plus court que 35 % legacy (${proj35pctLegacy.projectedLengthMeters.toFixed(4)} m)`
  );
});

// ---------------------------------------------------------------------------
// §14 TEST A — 35° répété 5 fois : idempotent
// ---------------------------------------------------------------------------
test("TEST A : reprojection ×5 à 35° idempotente (non cumulative)", () => {
  const ref = project(35);
  for (let i = 0; i < 5; i += 1) {
    const r = project(35);
    assert.ok(almostEqual(r.projectedLengthMeters, ref.projectedLengthMeters), `itération ${i + 1}: longueur diffère`);
    assert.ok(almostEqual(r.projectedWidthMeters, ref.projectedWidthMeters), `itération ${i + 1}: largeur diffère`);
  }
});

// ---------------------------------------------------------------------------
// §14 TEST B — 20° → 35° → 20° : retour exact
// ---------------------------------------------------------------------------
test("TEST B : 20° → 35° → 20° retourne exactement la géométrie initiale", () => {
  const ref20 = project(20);
  project(35); // passage intermédiaire
  const ret20 = project(20);

  assert.ok(almostEqual(ret20.projectedLengthMeters, ref20.projectedLengthMeters), "retour 20° : longueur diffère");
  assert.ok(almostEqual(ret20.projectedWidthMeters, ref20.projectedWidthMeters), "retour 20° : largeur diffère");
});

// ---------------------------------------------------------------------------
// §15 — Migration slopePercent → slopeDegrees
// ---------------------------------------------------------------------------
test("migration : slopePercent=30 → slopeDegrees ≈ 16.699°", () => {
  const roof = { slopePercent: 30 };
  const deg = getRoofSlopeDegreesV41(roof);
  const expected = Math.atan(30 / 100) * 180 / Math.PI;
  assert.ok(almostEqual(deg, expected, 1e-6), `slopePercent=30 → ${deg}°, attendu ${expected}°`);
  // Confirmer que ce n'est PAS 30°
  assert.ok(Math.abs(deg - 30) > 0.1, "30 % ne doit pas valoir 30°");
});

test("migration : slopePercent=70 → slopeDegrees ≈ 34.992°", () => {
  const roof = { slopePercent: 70 };
  const deg = getRoofSlopeDegreesV41(roof);
  const expected = Math.atan(70 / 100) * 180 / Math.PI;
  assert.ok(almostEqual(deg, expected, 1e-6), `slopePercent=70 → ${deg}°, attendu ${expected}°`);
  assert.ok(Math.abs(deg - 70) > 0.5, "70 % ne doit pas valoir 70°");
});

test("migration : slopeDegrees=35 est retourné directement sans conversion", () => {
  const roof = { slopeDegrees: 35, slopePercent: 30 };
  const deg = getRoofSlopeDegreesV41(roof);
  assert.equal(deg, 35, "slopeDegrees=35 doit être retourné tel quel, sans utiliser slopePercent");
});

test("migration : toiture sans aucune pente → slopeDegrees = 0°", () => {
  const roof = {};
  const deg = getRoofSlopeDegreesV41(roof);
  assert.ok(almostEqual(deg, 0), `toiture vide → 0°, obtenu ${deg}`);
});

// ---------------------------------------------------------------------------
// §12 Multi-toitures : chaque toit a sa propre inclinaison en degrés
// ---------------------------------------------------------------------------
test("multi-toitures : A=20°, B=35°, C=45° — isolation parfaite", () => {
  const roofA = { id: "A", slopeDegrees: 20 };
  const roofB = { id: "B", slopeDegrees: 35 };
  const roofC = { id: "C", slopeDegrees: 45 };

  assert.equal(getRoofSlopeDegreesV41(roofA), 20);
  assert.equal(getRoofSlopeDegreesV41(roofB), 35);
  assert.equal(getRoofSlopeDegreesV41(roofC), 45);

  // Modification de A ne touche pas B ni C
  roofA.slopeDegrees = 10;
  assert.equal(getRoofSlopeDegreesV41(roofA), 10);
  assert.equal(getRoofSlopeDegreesV41(roofB), 35, "B inchangé");
  assert.equal(getRoofSlopeDegreesV41(roofC), 45, "C inchangé");
});

test("createPanelsForRoof utilise slopeDegrees sur la toiture", () => {
  const roof = {
    id: "roof-deg-test",
    validated: true,
    slopeDegrees: 35,
    slopePercent: 0,
    pointsLatLng: [
      { lat: 47.0, lng: 2.0 }, { lat: 47.0, lng: 2.001 },
      { lat: 47.001, lng: 2.001 }, { lat: 47.001, lng: 2.0 }
    ],
    panels: []
  };

  const manager = new PanelV41Manager({
    roofStateStore: {
      state: { roofs: [roof], activeRoofId: roof.id },
      getRoofById(id) { return String(id) === String(roof.id) ? roof : null; },
      getActiveRoof() { return roof; }
    }
  });

  manager.createPanelsForRoof(roof.id, {
    requestedCount: 1,
    orientation: "portrait",
    slopeDegrees: 35,
    map: null
  });

  assert.equal(roof.slopeDegrees, 35, "roof.slopeDegrees doit rester 35°");
  const computedPercent = Math.tan(35 * Math.PI / 180) * 100;
  assert.ok(
    almostEqual(roof.slopePercent, computedPercent, 0.001),
    `roof.slopePercent dérivé doit ≈ ${computedPercent.toFixed(2)} %, obtenu ${roof.slopePercent}`
  );
});
