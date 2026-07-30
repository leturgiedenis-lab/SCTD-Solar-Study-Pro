import test from "node:test";
import assert from "node:assert/strict";

import {
  PanelV41Controller,
  consumeSuppressNextClickV41,
  resetPanelInteractionAfterCommitV41
} from "../PanelV41Controller.js";
import { PANEL_V41_MODE } from "../PanelV41InteractionUtils.js";

function createFakeClassList() {
  return {
    add() {},
    remove() {}
  };
}

function createFakeMap() {
  const container = {
    classList: createFakeClassList()
  };

  let draggingEnabled = true;

  return {
    dragging: {
      enabled() {
        return draggingEnabled;
      },
      disable() {
        draggingEnabled = false;
      },
      enable() {
        draggingEnabled = true;
      }
    },
    getContainer() {
      return container;
    },
    mouseEventToContainerPoint(event) {
      return {
        x: Number(event.clientX) - 100,
        y: Number(event.clientY) - 50
      };
    },
    containerPointToLatLng(point) {
      return {
        lat: Number(point.y) / 10,
        lng: Number(point.x) / 10
      };
    },
    hasLayer() {
      return true;
    },
    removeLayer() {},
    on() {},
    off() {}
  };
}

function createFakeControllerWithPanel(panelOverrides = {}) {
  const map = createFakeMap();
  const roof = { id: "roof-1", validated: true, pointsLatLng: [{ lat: 0, lng: 0 }, { lat: 0, lng: 1 }, { lat: 1, lng: 1 }] };
  const panel = {
    id: "panel-1",
    roofId: "roof-1",
    selected: true,
    locked: false,
    geometry: [
      { lat: 1, lng: 1 },
      { lat: 1, lng: 2 },
      { lat: 2, lng: 2 },
      { lat: 2, lng: 1 }
    ],
    latLngs: [
      { lat: 10, lng: 10 },
      { lat: 10, lng: 11 },
      { lat: 11, lng: 11 },
      { lat: 11, lng: 10 }
    ],
    latLng: { lat: 10.5, lng: 10.5 },
    ...panelOverrides
  };

  const panelManager = {
    getPanelById(id) {
      return String(id) === panel.id ? panel : null;
    },
    getPanelOwnerRoof(id) {
      return String(id) === panel.id ? roof : null;
    },
    getPanelsByRoofId(roofId) {
      return String(roofId) === roof.id ? [panel] : [];
    },
    getSelectedPanels() {
      return panel.selected ? [panel] : [];
    },
    getAllPanels() {
      return [panel];
    },
    deselectAll() {
      panel.selected = false;
      return true;
    },
    validatePanelGeometry() {
      return { valid: true };
    },
    updatePanelGeometries() {
      return [panel.id];
    }
  };

  const panelRenderer = {
    getLayerByPanelId() {
      return {
        getBounds() {
          return {
            getCenter() {
              return { lat: 0, lng: 0 };
            },
            contains() {
              return true;
            }
          };
        }
      };
    },
    setPanelGeometryPreview() {
      return 1;
    },
    renderAll() {
      return true;
    },
    renderPanelsForRoof() {
      return 1;
    }
  };

  const controller = new PanelV41Controller({
    map,
    roofStateStore: { state: { roofs: [roof], drawing: false, activeRoofId: roof.id } },
    roofManager: {
      getActiveRoof() {
        return roof;
      }
    },
    panelManager,
    panelRenderer,
    onUiUpdate() {}
  });

  return { controller, panel, map };
}

globalThis.window = globalThis.window || {};
globalThis.document = globalThis.document || {
  getElementById() {
    return null;
  },
  querySelector() {
    return null;
  },
  querySelectorAll() {
    return [];
  },
  addEventListener() {},
  removeEventListener() {}
};
window.cancelAnimationFrame = window.cancelAnimationFrame || (() => {});
window.requestAnimationFrame = window.requestAnimationFrame || ((callback) => {
  callback();
  return 1;
});
window.L = window.L || {};
window.L.point = window.L.point || ((x, y) => ({ x, y }));
window.L.latLngBounds = window.L.latLngBounds || ((a, b) => ({
  a,
  b,
  intersects() {
    return true;
  },
  contains() {
    return true;
  },
  getCenter() {
    return {
      lat: (Number(a.lat) + Number(b.lat)) / 2,
      lng: (Number(a.lng) + Number(b.lng)) / 2
    };
  }
}));
window.L.rectangle = window.L.rectangle || ((bounds) => ({
  bounds,
  addTo() {
    return this;
  },
  setBounds(next) {
    this.bounds = next;
  }
}));

test("resetPanelInteractionAfterCommitV41 clears interaction state", () => {
  const state = {
    mode: PANEL_V41_MODE.DRAGGING_PANELS,
    pointerId: 11,
    origin: "panel",
    startClientPoint: { x: 1, y: 2 },
    currentClientPoint: { x: 3, y: 4 },
    moved: true,
    dragThresholdPassed: true,
    hitPanelId: "p1",
    dragPanelIds: ["p1"],
    dragSnapshot: [{ panelId: "p1" }],
    rectangleStartPoint: { x: 1, y: 1 },
    rectangleCurrentPoint: { x: 2, y: 2 },
    latestPointerMove: { clientX: 1, clientY: 1 },
    animationFrameId: 7,
    mapDraggingWasEnabled: true
  };

  resetPanelInteractionAfterCommitV41(state);
  assert.equal(state.mode, PANEL_V41_MODE.IDLE);
  assert.equal(state.pointerId, null);
  assert.equal(state.startClientPoint, null);
  assert.equal(state.currentClientPoint, null);
  assert.deepEqual(state.dragPanelIds, []);
  assert.deepEqual(state.dragSnapshot, []);
  assert.equal(state.animationFrameId, null);
});

test("consumeSuppressNextClickV41 resets flag after one use", () => {
  const state = { suppressNextClick: true };
  let prevented = false;
  const event = {
    preventDefault() {
      prevented = true;
    },
    stopPropagation() {}
  };

  const consumed = consumeSuppressNextClickV41(state, event);
  assert.equal(consumed, true);
  assert.equal(state.suppressNextClick, false);
  assert.equal(prevented, true);

  const consumedSecond = consumeSuppressNextClickV41(state, event);
  assert.equal(consumedSecond, false);
});

test("second snapshot uses current committed geometry (latLngs priority)", () => {
  const { controller } = createFakeControllerWithPanel();

  controller.beginPanelInteraction({
    panelId: "panel-1",
    nativeEvent: {
      button: 0,
      clientX: 200,
      clientY: 120,
      pointerId: 1,
      target: {}
    },
    leafletEvent: null
  });

  const firstPoint = controller.panelInteractionState.dragSnapshot[0].geometry[0];
  assert.equal(firstPoint.lat, 10);
  assert.equal(firstPoint.lng, 10);
});

test("rectangle start point is map container coordinates", () => {
  const { controller } = createFakeControllerWithPanel();

  controller.beginMapInteraction({
    originalEvent: {
      button: 0,
      clientX: 250,
      clientY: 170,
      preventDefault() {},
      stopPropagation() {},
      target: { closest: () => null }
    }
  });

  assert.deepEqual(controller.panelInteractionState.rectangleStartPoint, { x: 150, y: 120 });
});

test("rectangle current point tracks map container coordinates", () => {
  const { controller } = createFakeControllerWithPanel();

  controller.beginMapInteraction({
    originalEvent: {
      button: 0,
      clientX: 220,
      clientY: 160,
      preventDefault() {},
      stopPropagation() {},
      target: { closest: () => null }
    }
  });

  controller.panelInteractionState.mode = PANEL_V41_MODE.DRAWING_SELECTION_RECTANGLE;
  controller.panelInteractionState.latestPointerMove = { clientX: 260, clientY: 190 };
  controller.processInteractionFrame();

  assert.deepEqual(controller.panelInteractionState.rectangleCurrentPoint, { x: 160, y: 140 });
});

test("selection bounds are computed from rectangle container points", () => {
  const { controller, map } = createFakeControllerWithPanel();
  const observedPoints = [];

  map.containerPointToLatLng = (point) => {
    observedPoints.push({ x: point.x, y: point.y });
    return { lat: point.y / 10, lng: point.x / 10 };
  };

  controller.panelInteractionState.rectangleStartPoint = { x: 10, y: 20 };
  controller.panelInteractionState.rectangleCurrentPoint = { x: 40, y: 80 };
  controller.finishRectangleSelectionV41({});

  assert.equal(observedPoints.length >= 2, true);
  assert.deepEqual(observedPoints[0], { x: 10, y: 20 });
  assert.deepEqual(observedPoints[1], { x: 40, y: 80 });
});
