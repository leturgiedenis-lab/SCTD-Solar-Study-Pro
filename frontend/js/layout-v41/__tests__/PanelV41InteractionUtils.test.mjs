import test from "node:test";
import assert from "node:assert/strict";

import {
  PANEL_V41_MODE,
  createPanelInteractionStateV41,
  clonePanelGeometryV41,
  buildDragSnapshotV41,
  buildTranslatedGeometryV41,
  getGeometryCenterV41,
  assertPanelsInvariantV41,
  applyPanelUpdatesToAllPanelsV41
} from "../PanelV41InteractionUtils.js";

globalThis.window = globalThis.window || {};
window.L = window.L || {
  point(x, y) {
    return { x, y };
  }
};

function createLinearMap() {
  return {
    latLngToContainerPoint(latLng) {
      return {
        x: Number(latLng.lng) * 100,
        y: Number(latLng.lat) * 100
      };
    },
    containerPointToLatLng(point) {
      return {
        lat: Number(point.y) / 100,
        lng: Number(point.x) / 100
      };
    }
  };
}

function makePanel(id, roofId, geometry, orientation = "portrait", rotation = 0) {
  return {
    id,
    roofId,
    orientation,
    rotationDeg: rotation,
    geometry,
    center: getGeometryCenterV41(geometry)
  };
}

test("initial state factory returns IDLE mode", () => {
  const state = createPanelInteractionStateV41();
  assert.equal(state.mode, PANEL_V41_MODE.IDLE);
  assert.deepEqual(state.dragPanelIds, []);
  assert.deepEqual(state.dragSnapshot, []);
});

test("snapshot for one panel", () => {
  const panel = makePanel("p1", "r1", [
    { lat: 1, lng: 1 },
    { lat: 1, lng: 2 },
    { lat: 2, lng: 2 },
    { lat: 2, lng: 1 }
  ]);

  const snapshot = buildDragSnapshotV41({
    dragPanelIds: ["p1"],
    getPanelById: (id) => (id === "p1" ? panel : null)
  });

  assert.equal(snapshot.dragPanelIds.length, 1);
  assert.equal(snapshot.dragSnapshot.length, 1);
  assert.equal(snapshot.dragSnapshot[0].panelId, "p1");
});

test("snapshot for three panels", () => {
  const panels = [
    makePanel("p1", "r1", [{ lat: 0, lng: 0 }, { lat: 0, lng: 1 }, { lat: 1, lng: 1 }, { lat: 1, lng: 0 }]),
    makePanel("p2", "r1", [{ lat: 0, lng: 2 }, { lat: 0, lng: 3 }, { lat: 1, lng: 3 }, { lat: 1, lng: 2 }]),
    makePanel("p3", "r1", [{ lat: 0, lng: 4 }, { lat: 0, lng: 5 }, { lat: 1, lng: 5 }, { lat: 1, lng: 4 }])
  ];

  const byId = new Map(panels.map((panel) => [panel.id, panel]));
  const snapshot = buildDragSnapshotV41({
    dragPanelIds: ["p1", "p2", "p3"],
    getPanelById: (id) => byId.get(id) || null
  });

  assert.equal(snapshot.dragPanelIds.length, 3);
  assert.equal(snapshot.dragSnapshot.length, 3);
});

test("geometry translation applies identical delta", () => {
  const map = createLinearMap();
  const geometryA = clonePanelGeometryV41([
    { lat: 1, lng: 1 },
    { lat: 1, lng: 2 },
    { lat: 2, lng: 2 },
    { lat: 2, lng: 1 }
  ]);
  const geometryB = clonePanelGeometryV41([
    { lat: 3, lng: 3 },
    { lat: 3, lng: 4 },
    { lat: 4, lng: 4 },
    { lat: 4, lng: 3 }
  ]);

  const movedA = buildTranslatedGeometryV41({ geometry: geometryA, deltaX: 50, deltaY: -30, map });
  const movedB = buildTranslatedGeometryV41({ geometry: geometryB, deltaX: 50, deltaY: -30, map });

  assert.ok(Math.abs((movedA[0].lng - geometryA[0].lng) - 0.5) < 1e-9);
  assert.ok(Math.abs((movedA[0].lat - geometryA[0].lat) - (-0.3)) < 1e-9);
  assert.ok(Math.abs((movedB[0].lng - geometryB[0].lng) - 0.5) < 1e-9);
  assert.ok(Math.abs((movedB[0].lat - geometryB[0].lat) - (-0.3)) < 1e-9);
});

test("commit-like merge preserves non-updated panels", () => {
  const allPanels = [
    { id: "p1", roofId: "r1", foo: 1 },
    { id: "p2", roofId: "r1", foo: 2 },
    { id: "p3", roofId: "r2", foo: 3 }
  ];
  const updatesById = new Map([
    ["p2", { foo: 20 }]
  ]);

  const merged = applyPanelUpdatesToAllPanelsV41({ allPanels, updatesById });
  assert.equal(merged.length, 3);
  assert.equal(merged[1].foo, 20);
  assert.equal(merged[0].foo, 1);
  assert.equal(merged[2].foo, 3);
});

test("second commit uses updated state", () => {
  const base = [
    { id: "p1", roofId: "r1", x: 0 }
  ];

  const first = applyPanelUpdatesToAllPanelsV41({
    allPanels: base,
    updatesById: new Map([["p1", { x: 10 }]])
  });

  const second = applyPanelUpdatesToAllPanelsV41({
    allPanels: first,
    updatesById: new Map([["p1", { x: 15 }]])
  });

  assert.equal(second[0].x, 15);
});

test("implicit deletion rejected by invariant", () => {
  const beforePanels = [
    { id: "p1", roofId: "r1" },
    { id: "p2", roofId: "r1" }
  ];
  const afterPanels = [
    { id: "p1", roofId: "r1" }
  ];

  assert.throws(() => {
    assertPanelsInvariantV41({
      context: "implicit-delete",
      beforePanels,
      afterPanels,
      allowDeletion: false
    });
  });
});

test("explicit deletion allowed by invariant", () => {
  const beforePanels = [
    { id: "p1", roofId: "r1" },
    { id: "p2", roofId: "r1" }
  ];
  const afterPanels = [
    { id: "p1", roofId: "r1" }
  ];

  assert.doesNotThrow(() => {
    assertPanelsInvariantV41({
      context: "explicit-delete",
      beforePanels,
      afterPanels,
      allowDeletion: true
    });
  });
});

test("roof switch without deletion keeps all ids", () => {
  const beforePanels = [
    { id: "p1", roofId: "r1" },
    { id: "p2", roofId: "r2" }
  ];
  const afterPanels = [
    { id: "p1", roofId: "r1" },
    { id: "p2", roofId: "r2" }
  ];

  assert.doesNotThrow(() => {
    assertPanelsInvariantV41({
      context: "roof-switch",
      beforePanels,
      afterPanels,
      allowDeletion: false
    });
  });
});

test("second series append keeps first series", () => {
  const beforePanels = [
    { id: "p1", roofId: "r1", orientation: "portrait" },
    { id: "p2", roofId: "r1", orientation: "portrait" }
  ];
  const afterPanels = [
    ...beforePanels,
    { id: "p3", roofId: "r1", orientation: "landscape" }
  ];

  assert.doesNotThrow(() => {
    assertPanelsInvariantV41({
      context: "append-second-series",
      beforePanels,
      afterPanels,
      allowDeletion: false
    });
  });
});

test("reset-complete state object starts empty", () => {
  const state = createPanelInteractionStateV41();
  assert.equal(state.pointerId, null);
  assert.equal(state.origin, null);
  assert.equal(state.startClientPoint, null);
  assert.equal(state.currentClientPoint, null);
  assert.equal(state.latestPointerMove, null);
  assert.deepEqual(state.dragPanelIds, []);
  assert.deepEqual(state.dragSnapshot, []);
});
