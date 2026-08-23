export const PANEL_V41_MODE = Object.freeze({
  IDLE: "idle",
  PRESSED_ON_PANEL: "pressed-on-panel",
  PRESSED_ON_MAP: "pressed-on-map",
  DRAGGING_PANELS: "dragging-panels",
  DRAWING_SELECTION_RECTANGLE: "drawing-selection-rectangle"
});

export const PANEL_V41_GESTURE_THRESHOLD_PX = 4;

export function createPanelInteractionStateV41() {
  return {
    mode: PANEL_V41_MODE.IDLE,
    pointerId: null,
    origin: null,
    startClientPoint: null,
    currentClientPoint: null,
    moved: false,
    dragThresholdPassed: false,
    hitPanelId: null,
    dragPanelIds: [],
    dragSnapshot: [],
    rectangleStartPoint: null,
    rectangleCurrentPoint: null,
    suppressNextClick: false,
    mapDraggingWasEnabled: false,
    animationFrameId: null,
    latestPointerMove: null
  };
}

export function cloneLatLngV41(value) {
  if (!value) {
    return null;
  }

  const lat = Number(value.lat ?? value[0]);
  const lng = Number(value.lng ?? value[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }

  return { lat, lng };
}

export function normalizePanelGeometryV41(geometry) {
  if (!Array.isArray(geometry)) {
    return [];
  }

  const ring = Array.isArray(geometry[0]) ? geometry[0] : geometry;
  return ring.map((point) => cloneLatLngV41(point)).filter(Boolean);
}

export function clonePanelGeometryV41(geometry) {
  return normalizePanelGeometryV41(geometry).map((point) => ({ lat: point.lat, lng: point.lng }));
}

export function hasPointerCrossedThresholdV41(startClientPoint, currentClientPoint, thresholdPx = PANEL_V41_GESTURE_THRESHOLD_PX) {
  if (!startClientPoint || !currentClientPoint) {
    return false;
  }

  const dx = Number(currentClientPoint.x) - Number(startClientPoint.x);
  const dy = Number(currentClientPoint.y) - Number(startClientPoint.y);
  return Math.hypot(dx, dy) >= Number(thresholdPx);
}

export function buildTranslatedGeometryV41({ geometry, deltaX, deltaY, map }) {
  const normalized = normalizePanelGeometryV41(geometry);
  if (!normalized.length || !map?.latLngToLayerPoint || !map?.layerPointToLatLng || !window?.L?.point) {
    return [];
  }

  const center = getGeometryCenterV41(normalized);
  if (!center) {
    return [];
  }

  const sourceCenter = map.latLngToLayerPoint(center);
  const translatedCenterPoint = window.L.point(
    Number(sourceCenter.x) + Number(deltaX),
    Number(sourceCenter.y) + Number(deltaY)
  );
  const translatedCenter = map.layerPointToLatLng(translatedCenterPoint);
  const deltaLat = Number(translatedCenter.lat) - Number(center.lat);
  const deltaLng = Number(translatedCenter.lng) - Number(center.lng);

  return normalized.map((point) => {
    return {
      lat: Number(point.lat) + deltaLat,
      lng: Number(point.lng) + deltaLng
    };
  });
}

export function getGeometryCenterV41(geometry) {
  const normalized = normalizePanelGeometryV41(geometry);
  if (!normalized.length) {
    return null;
  }

  const sum = normalized.reduce((acc, point) => {
    acc.lat += Number(point.lat);
    acc.lng += Number(point.lng);
    return acc;
  }, { lat: 0, lng: 0 });

  return {
    lat: sum.lat / normalized.length,
    lng: sum.lng / normalized.length
  };
}

export function buildDragSnapshotV41({ dragPanelIds, getPanelById }) {
  const ids = Array.isArray(dragPanelIds) ? [...dragPanelIds] : [];
  const snapshot = ids
    .map((panelId) => {
      const panel = getPanelById?.(panelId);
      if (!panel) {
        return null;
      }

      const geometry = clonePanelGeometryV41(panel.geometry ?? panel.latLngs ?? panel.corners ?? panel.polygon ?? []);
      const center = cloneLatLngV41(panel.center ?? panel.latLng);
      if (!geometry.length || !center) {
        return null;
      }

      return {
        panelId: String(panel.id),
        roofId: panel.roofId == null ? null : String(panel.roofId),
        orientation: panel.orientation,
        rotation: Number(panel.rotationDeg ?? panel.rotation ?? 0),
        geometry,
        center
      };
    })
    .filter(Boolean);

  return {
    dragPanelIds: ids.map(String),
    dragSnapshot: snapshot
  };
}

export function assertPanelsInvariantV41({ context, beforePanels, afterPanels, allowDeletion = false }) {
  const beforeList = Array.isArray(beforePanels) ? beforePanels : [];
  const afterList = Array.isArray(afterPanels) ? afterPanels : [];

  const beforeIds = new Set(beforeList.map((panel) => String(panel?.id)));
  const afterIds = new Set(afterList.map((panel) => String(panel?.id)));

  if (!allowDeletion && afterList.length < beforeList.length) {
    throw new Error(`[PANEL_V41] ${context}: panel count cannot decrease`);
  }

  if (!allowDeletion) {
    for (const panel of beforeList) {
      const id = String(panel?.id);
      if (!afterIds.has(id)) {
        throw new Error(`[PANEL_V41] ${context}: implicit deletion forbidden for panel ${id}`);
      }
    }
  }

  const beforeRoofById = new Map(beforeList.map((panel) => [String(panel?.id), String(panel?.roofId ?? "")]));
  for (const panel of afterList) {
    const id = String(panel?.id);
    if (!beforeRoofById.has(id)) {
      continue;
    }
    const beforeRoofId = beforeRoofById.get(id);
    const afterRoofId = String(panel?.roofId ?? "");
    if (beforeRoofId !== afterRoofId) {
      throw new Error(`[PANEL_V41] ${context}: roofId mutation forbidden for panel ${id}`);
    }
  }
}

export function applyPanelUpdatesToAllPanelsV41({ allPanels, updatesById }) {
  const list = Array.isArray(allPanels) ? allPanels : [];
  const updatesMap = updatesById instanceof Map ? updatesById : new Map();

  return list.map((panel) => {
    const update = updatesMap.get(String(panel?.id));
    if (!update) {
      return panel;
    }

    return {
      ...panel,
      ...update,
      id: panel.id,
      roofId: panel.roofId
    };
  });
}
