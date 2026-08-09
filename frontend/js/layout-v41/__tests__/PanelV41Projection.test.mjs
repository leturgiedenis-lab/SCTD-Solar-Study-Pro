import test from "node:test";
import assert from "node:assert/strict";

import {
  PanelV41Manager,
  normalizeInclinationToDegreesV41,
  computePanelTopViewProjectionV41
} from "../PanelV41Manager.js";

globalThis.window = globalThis.window || {};
window.L = window.L || {
  latLng(lat, lng) {
    return { lat, lng };
  }
};

function almostEqual(actual, expected, epsilon = 1e-9) {
  return Math.abs(Number(actual) - Number(expected)) <= epsilon;
}

test("normalizeInclinationToDegreesV41 converts percent to degrees", () => {
  const deg = normalizeInclinationToDegreesV41(30, "percent");
  assert.ok(almostEqual(deg, 16.69924423399362, 1e-9));
});

test("normalizeInclinationToDegreesV41 keeps explicit degrees", () => {
  const deg = normalizeInclinationToDegreesV41(35, "deg");
  assert.equal(deg, 35);
});

test("normalizeInclinationToDegreesV41 clamps high degrees", () => {
  const deg = normalizeInclinationToDegreesV41(120, "degrees");
  assert.equal(deg, 89.9);
});

test("normalizeInclinationToDegreesV41 returns safe zero for unknown unit", () => {
  const deg = normalizeInclinationToDegreesV41(30, "unknown-unit");
  assert.equal(deg, 0);
});

test("projection at 0 degree keeps dimensions", () => {
  const result = computePanelTopViewProjectionV41({
    physicalWidthM: 1.13,
    physicalLengthM: 1.96,
    inclinationDeg: 0,
    panelRotationDeg: 0,
    roofSlopeAxisDeg: 90
  });

  assert.ok(almostEqual(result.projectedWidthMeters, 1.13));
  assert.ok(almostEqual(result.projectedLengthMeters, 1.96));
  assert.ok(almostEqual(result.footprintSpanXMeters, 1.13));
  assert.ok(almostEqual(result.footprintSpanYMeters, 1.96));
});

test("projection aligns compression on slope axis", () => {
  const result = computePanelTopViewProjectionV41({
    physicalWidthM: 1.13,
    physicalLengthM: 1.96,
    inclinationDeg: 30,
    panelRotationDeg: 0,
    roofSlopeAxisDeg: 90
  });

  assert.ok(almostEqual(result.projectedWidthMeters, 1.13, 1e-9));
  assert.ok(almostEqual(result.projectedLengthMeters, 1.96 * Math.cos(Math.PI / 6), 1e-9));
});

test("projection swaps compression when panel rotated 90 degrees", () => {
  const result = computePanelTopViewProjectionV41({
    physicalWidthM: 1.13,
    physicalLengthM: 1.96,
    inclinationDeg: 30,
    panelRotationDeg: 90,
    roofSlopeAxisDeg: 90
  });

  assert.ok(almostEqual(result.projectedWidthMeters, 1.13 * Math.cos(Math.PI / 6), 1e-9));
  assert.ok(almostEqual(result.projectedLengthMeters, 1.96, 1e-9));
});

test("projection at 45 degrees yields mixed compression", () => {
  const result = computePanelTopViewProjectionV41({
    physicalWidthM: 2,
    physicalLengthM: 2,
    inclinationDeg: 30,
    panelRotationDeg: 45,
    roofSlopeAxisDeg: 90
  });

  const expectedScale = Math.sqrt(0.5 + 0.5 * Math.cos(Math.PI / 6) ** 2);
  assert.ok(almostEqual(result.projectedWidthMeters, 2 * expectedScale, 1e-9));
  assert.ok(almostEqual(result.projectedLengthMeters, 2 * expectedScale, 1e-9));
});

test("projection supports custom slope axis", () => {
  const result = computePanelTopViewProjectionV41({
    physicalWidthM: 1,
    physicalLengthM: 2,
    inclinationDeg: 30,
    panelRotationDeg: 0,
    roofSlopeAxisDeg: 0
  });

  assert.ok(almostEqual(result.projectedWidthMeters, Math.cos(Math.PI / 6), 1e-9));
  assert.ok(almostEqual(result.projectedLengthMeters, 2, 1e-9));
});

test("projection computes footprint span on both axes", () => {
  const result = computePanelTopViewProjectionV41({
    physicalWidthM: 1,
    physicalLengthM: 1,
    inclinationDeg: 45,
    panelRotationDeg: 45,
    roofSlopeAxisDeg: 90
  });

  assert.ok(result.footprintSpanXMeters > 1);
  assert.ok(result.footprintSpanYMeters > 0.95);
  assert.ok(result.footprintSpanXMeters < 1.5);
  assert.ok(result.footprintSpanYMeters < 1.05);
});

test("createPanelsForRoof stores provided slopePercent on roof", () => {
  const roof = {
    id: "roof-test-1",
    validated: true,
    pointsLatLng: [
      { lat: 47.0, lng: 2.0 },
      { lat: 47.0, lng: 2.001 },
      { lat: 47.001, lng: 2.001 },
      { lat: 47.001, lng: 2.0 }
    ],
    panels: [],
    slopePercent: 30
  };

  const manager = new PanelV41Manager({
    roofStateStore: {
      state: {
        roofs: [roof],
        activeRoofId: roof.id
      },
      getRoofById(id) {
        return String(id) === String(roof.id) ? roof : null;
      },
      getActiveRoof() {
        return roof;
      }
    }
  });

  manager.createPanelsForRoof(roof.id, {
    requestedCount: 1,
    orientation: "portrait",
    slopePercent: 80,
    map: null
  });

  assert.equal(roof.slopePercent, 80);
});

test("repeated reprojection uses physical dimensions — no cumulative shrink", () => {
  // A panel with known physical dimensions at slope 0 (flat).
  const physLen = 1.96;
  const physWid = 1.13;

  // First projection at 30%
  const proj30 = computePanelTopViewProjectionV41({
    physicalWidthM: physWid,
    physicalLengthM: physLen,
    inclinationDeg: Math.atan(30 / 100) * 180 / Math.PI,
    panelRotationDeg: 0,
    roofSlopeAxisDeg: 90
  });

  // Second projection at 30% using the *projected* height as input (simulates the bug)
  const proj30Again_buggy = computePanelTopViewProjectionV41({
    physicalWidthM: physWid,
    physicalLengthM: proj30.projectedLengthMeters, // wrong: using projected instead of physical
    inclinationDeg: Math.atan(30 / 100) * 180 / Math.PI,
    panelRotationDeg: 0,
    roofSlopeAxisDeg: 90
  });

  // Second projection at 30% using the *physical* height as input (correct behaviour)
  const proj30Again_correct = computePanelTopViewProjectionV41({
    physicalWidthM: physWid,
    physicalLengthM: physLen, // correct: always physical
    inclinationDeg: Math.atan(30 / 100) * 180 / Math.PI,
    panelRotationDeg: 0,
    roofSlopeAxisDeg: 90
  });

  // Correct: identical result regardless of how many times reprojection runs
  assert.ok(
    Math.abs(proj30Again_correct.projectedLengthMeters - proj30.projectedLengthMeters) < 1e-9,
    "correct path: repeated reprojection must be idempotent"
  );

  // Buggy path: result is smaller (cumulative shrink)
  assert.ok(
    proj30Again_buggy.projectedLengthMeters < proj30.projectedLengthMeters - 0.01,
    "bug demonstration: using projected dims causes cumulative shrink"
  );
});

test("reprojection at different slopes produces correct compressed height from physical dims", () => {
  const physLen = 1.96;
  const physWid = 1.13;

  const slopes = [0, 15, 30, 45, 60, 80, 100];
  slopes.forEach((pct) => {
    const angleDeg = Math.atan(pct / 100) * 180 / Math.PI;
    const proj = computePanelTopViewProjectionV41({
      physicalWidthM: physWid,
      physicalLengthM: physLen,
      inclinationDeg: angleDeg,
      panelRotationDeg: 0,
      roofSlopeAxisDeg: 90
    });

    const expectedLen = physLen * Math.cos(angleDeg * Math.PI / 180);
    assert.ok(
      Math.abs(proj.projectedLengthMeters - expectedLen) < 1e-9,
      `slope ${pct}%: projected length mismatch (got ${proj.projectedLengthMeters}, expected ${expectedLen})`
    );
    // Width axis is perpendicular to slope axis → no compression
    assert.ok(
      Math.abs(proj.projectedWidthMeters - physWid) < 1e-9,
      `slope ${pct}%: width should stay uncompressed`
    );
  });
});
