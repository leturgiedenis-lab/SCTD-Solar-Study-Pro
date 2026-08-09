import { PANEL_DIMENSIONS_METERS, PANEL_LAYOUT_DEFAULTS, PANEL_V41_GAP_METERS } from "./PanelV41Manager.js";
import {
  PANEL_V41_MODE,
  PANEL_V41_GESTURE_THRESHOLD_PX,
  clonePanelGeometryV41,
  cloneLatLngV41,
  hasPointerCrossedThresholdV41,
  buildTranslatedGeometryV41,
  getGeometryCenterV41,
  buildDragSnapshotV41,
  assertPanelsInvariantV41
} from "./PanelV41InteractionUtils.js";

function toFiniteNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeOrientation(value) {
  return String(value).toLowerCase() === "landscape" ? "landscape" : "portrait";
}

function isPrimaryPointerEvent(event) {
  if (!event) {
    return false;
  }

  if (typeof event.button === "number" && event.button !== 0) {
    return false;
  }

  return true;
}

function isEditableTargetV41(target) {
  if (!target) {
    return false;
  }

  const tagName = target.tagName?.toLowerCase?.() || "";
  return tagName === "input"
    || tagName === "textarea"
    || tagName === "select"
    || target.isContentEditable === true;
}

function layerIntersectsBounds(layer, selectionBounds) {
  if (!layer || !selectionBounds) {
    return false;
  }

  if (typeof layer.getBounds === "function") {
    const layerBounds = layer.getBounds();
    return (
      selectionBounds.intersects(layerBounds)
      || selectionBounds.contains(layerBounds.getCenter())
      || layerBounds.contains(selectionBounds.getCenter())
    );
  }

  if (typeof layer.getLatLng === "function") {
    return selectionBounds.contains(layer.getLatLng());
  }

  return false;
}

function isRoofV41DrawingActive(roofStateStore) {
  if (roofStateStore?.state?.drawing === true) {
    return true;
  }

  const roofController = window.__SCTD_ROOF_V41__?.controller;
  if (!roofController) {
    return false;
  }

  if (roofController.drawHandler?._enabled === true) {
    return true;
  }

  if (typeof roofController.drawHandler?.enabled === "function") {
    return roofController.drawHandler.enabled() === true;
  }

  return false;
}

function createInitialInteractionState() {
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
    latestPointerMove: null,
    rectangleLayer: null,
    captureTarget: null
  };
}

function getClientPointFromEvent(event) {
  if (!event) {
    return null;
  }

  const x = Number(event.clientX);
  const y = Number(event.clientY);
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return null;
  }

  return { x, y };
}

function consumeSuppressNextClickV41(interactionState, event = null) {
  if (!interactionState?.suppressNextClick) {
    return false;
  }

  interactionState.suppressNextClick = false;
  event?.preventDefault?.();
  event?.stopPropagation?.();
  return true;
}

function resetPanelInteractionAfterCommitV41(interactionState) {
  if (!interactionState || typeof interactionState !== "object") {
    return;
  }

  interactionState.mode = PANEL_V41_MODE.IDLE;
  interactionState.pointerId = null;
  interactionState.origin = null;
  interactionState.startClientPoint = null;
  interactionState.currentClientPoint = null;
  interactionState.moved = false;
  interactionState.dragThresholdPassed = false;
  interactionState.hitPanelId = null;
  interactionState.dragPanelIds = [];
  interactionState.dragSnapshot = [];
  interactionState.rectangleStartPoint = null;
  interactionState.rectangleCurrentPoint = null;
  interactionState.latestPointerMove = null;

  if (interactionState.animationFrameId != null) {
    window.cancelAnimationFrame?.(interactionState.animationFrameId);
  }
  interactionState.animationFrameId = null;

  interactionState.mapDraggingWasEnabled = false;
}

const panelClipboardV41 = {
  panels: [],
  copiedAt: null
};

const DUPLICATE_OFFSET_METERS_V41 = 0.35;

function structuredClonePanelV41(panel) {
  if (typeof structuredClone === "function") {
    return structuredClone(panel);
  }

  return JSON.parse(JSON.stringify(panel));
}

function offsetLatLngV41(point, eastMeters = 0, northMeters = 0) {
  if (!point) {
    return null;
  }

  const lat = Number(point.lat);
  const lng = Number(point.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }

  const earthRadius = 6378137;
  const deltaLat = Number(northMeters) / earthRadius;
  const latitudeCos = Math.cos((lat * Math.PI) / 180) || 1e-9;
  const deltaLng = Number(eastMeters) / (earthRadius * latitudeCos);

  return {
    lat: lat + ((deltaLat * 180) / Math.PI),
    lng: lng + ((deltaLng * 180) / Math.PI)
  };
}

function applyDuplicateOffsetV41(panel, offsetMeters) {
  const eastMeters = Number(offsetMeters) || 0;
  const northMeters = Number(offsetMeters) || 0;

  if (Array.isArray(panel?.latLngs)) {
    panel.latLngs = panel.latLngs
      .map((corner) => offsetLatLngV41(corner, eastMeters, northMeters))
      .filter(Boolean);
  }

  if (panel?.latLng && Number.isFinite(Number(panel.latLng.lat)) && Number.isFinite(Number(panel.latLng.lng))) {
    const shiftedCenter = offsetLatLngV41(panel.latLng, eastMeters, northMeters);
    if (shiftedCenter) {
      panel.latLng = shiftedCenter;
    }
  }
}

function resolveRotationStepDegV41(event = null) {
  // Default: precise adjustment. Use modifiers for coarse/finer increments.
  if (event?.altKey) {
    return 0.2;
  }
  if (event?.ctrlKey || event?.metaKey) {
    return 0.5;
  }
  if (event?.shiftKey) {
    return 5;
  }
  return 1;
}

export class PanelV41Controller {
  constructor({
    map,
    roofStateStore,
    roofManager,
    panelManager,
    panelRenderer,
    onStatus,
    onUiUpdate,
    onPanelsChanged,
    onNavigateBack,
    onDeleteActiveRoof
  } = {}) {
    this.map = map || null;
    this.roofStateStore = roofStateStore;
    this.roofManager = roofManager;
    this.panelManager = panelManager;
    this.panelRenderer = panelRenderer;
    this.onStatus = typeof onStatus === "function" ? onStatus : null;
    this.onUiUpdate = typeof onUiUpdate === "function" ? onUiUpdate : null;
    this.onPanelsChanged = typeof onPanelsChanged === "function" ? onPanelsChanged : null;
    this.onNavigateBack = typeof onNavigateBack === "function" ? onNavigateBack : null;
    this.onDeleteActiveRoof = typeof onDeleteActiveRoof === "function" ? onDeleteActiveRoof : null;

    this.toolbarBound = false;
    this.mapEventsBound = false;
    this.moveModeActive = false;
    this.boundMapContainer = null;

    this.panelInteractionState = createInitialInteractionState();

    this.boundHandleMapClick = this.handleMapClick.bind(this);
    this.boundHandleMapPointerDown = this.handleMapPointerDown.bind(this);
    this.boundHandleWindowPointerMove = this.handleWindowPointerMove.bind(this);
    this.boundHandleWindowPointerUp = this.handleWindowPointerUp.bind(this);
    this.boundHandleWindowPointerCancel = this.handleWindowPointerCancel.bind(this);
    this.boundHandleDocumentKeyDown = this.handleDocumentKeyDown.bind(this);
    this.boundHandleGenerateButtonClick = this.handleGenerateButtonClick.bind(this);
  }

  setMap(map) {
    if (this.map === map) {
      return;
    }

    this.unbindMapEvents();
    this.map = map || null;
    this.panelRenderer?.setMap?.(this.map);
    this.bindMapEvents();
  }

  setStatus(message, type = "info") {
    this.onStatus?.(message, type);
  }

  notifyPanelsChanged() {
    if (this.roofStateStore?.state) {
      this.roofStateStore.state.panels = this.panelManager.getAllPanels();
    }
    this.onPanelsChanged?.();
  }

  getActiveRoof() {
    return this.roofManager?.getActiveRoof?.() || null;
  }

  resolveGenerationRoof() {
    const activeRoof = this.getActiveRoof();
    if (activeRoof) {
      return activeRoof;
    }

    const roofs = Array.isArray(this.roofStateStore?.state?.roofs) ? this.roofStateStore.state.roofs : [];
    if (!roofs.length) {
      return null;
    }

    const layoutActiveRoofId = this.roofStateStore?.state?.activeRoofId ?? null;
    const activeById = layoutActiveRoofId != null
      ? roofs.find((roof) => String(roof?.id) === String(layoutActiveRoofId)) || null
      : null;

    if (activeById?.id) {
      this.roofManager?.setActiveRoof?.(activeById.id);
      return activeById;
    }

    const preferred = roofs.find((roof) => roof?.validated === true) || roofs[0] || null;
    if (preferred?.id) {
      this.roofManager?.setActiveRoof?.(preferred.id);
    }

    return preferred;
  }

  getAllPanelsSnapshot() {
    return this.panelManager.getAllPanels().map((panel) => ({
      id: String(panel?.id),
      roofId: panel?.roofId == null ? null : String(panel.roofId)
    }));
  }

  getSelectedPanelIdsV41() {
    return this.panelManager.getSelectedPanels().map((panel) => String(panel.id));
  }

  getSelectedPanelsV41() {
    return this.panelManager.getSelectedPanels();
  }

  createUniquePanelIdV41() {
    if (typeof this.panelManager?.createUniquePanelIdV41 === "function") {
      return this.panelManager.createUniquePanelIdV41();
    }

    const existingIds = new Set(this.panelManager.getAllPanels().map((panel) => String(panel?.id || "")));
    for (let attempt = 0; attempt < 128; attempt += 1) {
      const candidate = `panel-v41-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
      if (!existingIds.has(candidate)) {
        return candidate;
      }
    }

    return `panel-v41-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}-fallback`;
  }

  copySelectedPanelsV41() {
    const selectedPanels = this.getSelectedPanelsV41();
    if (!Array.isArray(selectedPanels) || selectedPanels.length === 0) {
      return false;
    }

    panelClipboardV41.panels = selectedPanels.map((panel) => structuredClonePanelV41(panel));
    panelClipboardV41.copiedAt = new Date().toISOString();

    console.info("[PANELS_V41_COPIED]", {
      count: panelClipboardV41.panels.length,
      ids: panelClipboardV41.panels.map((panel) => panel.id)
    });

    this.setStatus(
      panelClipboardV41.panels.length > 1
        ? `${panelClipboardV41.panels.length} panneaux copiés`
        : "1 panneau copié",
      "success"
    );

    return true;
  }

  duplicatePanelCollectionV41(sourcePanels, options = {}) {
    const entries = Array.isArray(sourcePanels) ? sourcePanels : [];
    if (!entries.length) {
      return [];
    }

    const created = [];
    const createdAt = new Date().toISOString();

    entries.forEach((sourcePanel) => {
      const ownerRoof = this.panelManager.getRoofById(sourcePanel?.roofId);
      if (!ownerRoof) {
        return;
      }

      ownerRoof.panels = Array.isArray(ownerRoof.panels) ? ownerRoof.panels : [];

      const duplicate = structuredClonePanelV41(sourcePanel);
      duplicate.id = this.createUniquePanelIdV41();
      duplicate.roofId = String(ownerRoof.id);
      duplicate.cloneSourceId = String(sourcePanel?.id ?? "");
      duplicate.creationMethod = options.source || "manual-duplicate";
      duplicate.createdAt = createdAt;
      duplicate.updatedAt = createdAt;
      duplicate.selected = false;

      applyDuplicateOffsetV41(duplicate, DUPLICATE_OFFSET_METERS_V41);

      ownerRoof.panels.push(duplicate);
      created.push(duplicate);
    });

    if (!created.length) {
      this.setStatus("Aucun panneau n’a pu être ajouté (espace insuffisant).", "warning");
      return [];
    }

    this.setSelectedPanelIdsV41(created.map((panel) => panel.id), { silent: true });
    this.renderAllPanels();
    this.updateToolbarUiTexts();
    this.onUiUpdate?.();
    this.notifyPanelsChanged();

    console.info("[PANELS_V41_DUPLICATED]", {
      count: created.length,
      ids: created.map((panel) => panel.id),
      source: options.source || "manual-duplicate"
    });

    return created;
  }

  duplicateSelectedPanelsV41() {
    const selectedPanels = this.getSelectedPanelsV41();
    if (!Array.isArray(selectedPanels) || selectedPanels.length === 0) {
      return [];
    }

    const duplicates = this.duplicatePanelCollectionV41(selectedPanels, {
      source: "duplicate-button"
    });

    if (duplicates.length > 0) {
      this.setStatus("Panneau dupliqué. Déplacez la copie à l’emplacement souhaité.", "success");
    }

    return duplicates;
  }

  pastePanelsV41() {
    if (!Array.isArray(panelClipboardV41.panels) || panelClipboardV41.panels.length === 0) {
      return [];
    }

    const pasted = this.duplicatePanelCollectionV41(panelClipboardV41.panels, {
      source: "keyboard-paste"
    });

    if (pasted.length > 0) {
      this.setStatus(
        pasted.length > 1
          ? `${pasted.length} panneaux ajoutés`
          : "1 panneau ajouté",
        "success"
      );
    }

    return pasted;
  }

  setSelectedPanelIdsV41(ids = [], { silent = false } = {}) {
    const nextIds = [...new Set((ids || []).map((id) => String(id)).filter(Boolean))];

    this.panelManager.deselectAll();
    nextIds.forEach((panelId) => {
      const panel = this.panelManager.getPanelById(panelId);
      if (panel) {
        panel.selected = true;
      }
    });

    if (!silent) {
      this.renderAllPanels();
      this.updateToolbarUiTexts();
      this.onUiUpdate?.();
    }

    return this.getSelectedPanelIdsV41();
  }

  clearSelectedPanelIdsV41(options = {}) {
    return this.setSelectedPanelIdsV41([], options);
  }

  toggleSelectedPanelIdV41(panelId, { silent = false } = {}) {
    const id = String(panelId || "");
    if (!id) {
      return this.getSelectedPanelIdsV41();
    }

    const selected = new Set(this.getSelectedPanelIdsV41());
    if (selected.has(id)) {
      selected.delete(id);
    } else {
      selected.add(id);
    }

    return this.setSelectedPanelIdsV41([...selected], { silent });
  }

  selectPanel(panelId, additive = false) {
    const id = String(panelId || "");
    if (!id) {
      return null;
    }

    if (additive) {
      const selected = new Set(this.getSelectedPanelIdsV41());
      selected.add(id);
      this.setSelectedPanelIdsV41([...selected]);
    } else {
      this.setSelectedPanelIdsV41([id]);
    }

    return this.panelManager.getPanelById(id);
  }

  deselectAll() {
    this.clearSelectedPanelIdsV41();
  }

  setActiveRoof(roofId) {
    const beforePanels = this.getAllPanelsSnapshot();
    const previousActiveRoofId = this.roofStateStore?.state?.activeRoofId ?? null;

    const roof = this.roofManager?.setActiveRoof?.(roofId) || null;
    this.moveModeActive = false;
    this.clearSelectedPanelIdsV41({ silent: true });
    this.refreshPanelSelectionStylesV41();

    console.info("[ROOF_CLICK] active roof switched", {
      previousActiveRoofId,
      nextActiveRoofId: this.roofStateStore?.state?.activeRoofId ?? null,
      panelCount: this.panelManager.getAllPanels().length
    });

    const afterPanels = this.getAllPanelsSnapshot();
    assertPanelsInvariantV41({
      context: "set-active-roof",
      beforePanels,
      afterPanels,
      allowDeletion: false
    });

    return roof;
  }

  readRequestedPanelCount() {
    const input = document.getElementById("requested-panel-count") || document.getElementById("desired-panel-count");
    const value = Math.floor(Number(String(input?.value ?? "").trim()) || 0);
    return Math.max(1, Number.isFinite(value) ? value : 0);
  }

  readOrientation() {
    const select = document.getElementById("panel-orientation");
    const portrait = document.getElementById("panel-orientation-portrait");
    const landscape = document.getElementById("panel-orientation-landscape");

    if (select && (select.value === "portrait" || select.value === "landscape")) {
      return normalizeOrientation(select.value);
    }

    if (landscape?.checked) {
      return "landscape";
    }

    if (portrait?.checked) {
      return "portrait";
    }

    return "portrait";
  }

  readSlopeDegrees(roof = null) {
    // roof.slopeDegrees est la source de vérité ; champ DOM en repli.
    if (roof != null && Number.isFinite(Number(roof.slopeDegrees))) {
      return Number(roof.slopeDegrees);
    }
    const input = document.getElementById("active-roof-inclination-degrees");
    return toFiniteNumber(input?.value, 0);
  }

  updatePlacementCounters(stats) {
    const requestedTarget = document.getElementById("layout-requested-panel-count");
    const installedCount = document.getElementById("installed-panel-count");
    const maxStatus = document.getElementById("desired-panel-count-status");
    const maximumInput = document.getElementById("maximum-panel-count");

    if (requestedTarget) {
      requestedTarget.textContent = String(stats.requested ?? 0);
    }

    if (installedCount) {
      installedCount.textContent = String(stats.placed ?? 0);
    }

    if (maxStatus) {
      maxStatus.textContent = `Maximum possible : ${stats.maxPossible ?? 0}`;
    }

    if (maximumInput) {
      maximumInput.readOnly = true;
      maximumInput.value = String(stats.maxPossible ?? 0);
    }
  }

  generatePanelsForActiveRoof() {
    const roof = this.resolveGenerationRoof();
    if (!roof) {
      this.setStatus("V41 panneaux: aucune toiture active.", "warning");
      return null;
    }

    if (!Array.isArray(roof.pointsLatLng) || roof.pointsLatLng.length < 3) {
      this.setStatus("V41 panneaux: toiture invalide (moins de 3 points).", "warning");
      return null;
    }

    if (roof.validated !== true) {
      this.setStatus("V41 panneaux: validez la toiture avant generation.", "warning");
      return null;
    }

    const requestedCount = this.readRequestedPanelCount();
    const orientation = this.readOrientation();
    const slopeDegrees = this.readSlopeDegrees(roof);
    const existingPanels = Array.isArray(roof?.panels) ? roof.panels : [];
    const existingOrientations = new Set(existingPanels.map((panel) => String(panel?.orientation || "portrait").toLowerCase()));
    const appendToExisting = existingPanels.length > 0 && !existingOrientations.has(orientation);

    const panelConfig = {
      lengthMeters: roof?.panelLengthMeters,
      widthMeters: roof?.panelWidthMeters
    };

    let stats = null;
    try {
      stats = this.panelManager.createPanelsForRoof(roof.id, {
        requestedCount,
        orientation,
        appendToExisting,
        slopeDegrees,
        panelConfig,
        map: this.map,
        horizontalSpacingMeters: PANEL_V41_GAP_METERS.horizontal,
        verticalSpacingMeters: PANEL_V41_GAP_METERS.vertical,
        roofInsetMeters: PANEL_LAYOUT_DEFAULTS.roofInsetMeters
      });
    } catch (error) {
      this.setStatus(`Erreur de g�n�ration : ${error?.message ?? "inconnue"}`, "error");
      return null;
    }

    this.panelRenderer?.renderPanelsForRoof?.(roof.id);
    this.updatePlacementCounters(stats);
    this.updateToolbarUiTexts();
    this.onUiUpdate?.();
    this.notifyPanelsChanged();

    this.setStatus(
      `V41 panneaux: demand�s ${stats.requested}, plac�s ${stats.placed}, maximum ${stats.maxPossible}.`,
      stats.placed > 0 ? "success" : "warning"
    );

    return stats;
  }

  renderPanelsForRoof(roofId) {
    return this.panelRenderer?.renderPanelsForRoof?.(roofId) || 0;
  }

  reprojectPanelsForRoofInclination(roofId = null, options = {}) {
    const targetRoof = roofId != null
      ? this.panelManager?.getRoofById?.(roofId)
      : this.getActiveRoof();

    if (!targetRoof?.id) {
      return {
        roofId: String(roofId ?? ""),
        requestedCount: 0,
        updatedCount: 0,
        rejectedCount: 0,
        reason: "roof-not-found"
      };
    }

    const stats = this.panelManager?.reprojectPanelsForRoofInclination?.(targetRoof.id, {
      map: this.map,
      slopeDegrees: options?.slopeDegrees,
      slopePercent: options?.slopePercent
    }) || {
      roofId: String(targetRoof.id),
      requestedCount: 0,
      updatedCount: 0,
      rejectedCount: 0,
      reason: "manager-not-available"
    };

    if ((Number(stats?.updatedCount) || 0) > 0) {
      this.renderPanelsForRoof(targetRoof.id);
      this.updateToolbarUiTexts();
      this.onUiUpdate?.();
      this.notifyPanelsChanged();
    }

    return stats;
  }

  renderAllPanels() {
    return this.panelRenderer?.renderAll?.() || false;
  }

  getPanelLayer(panelId) {
    return this.panelRenderer?.getLayerByPanelId?.(panelId) || null;
  }

  normalizePointerEvent(payloadEvent) {
    return payloadEvent?.originalEvent || payloadEvent || null;
  }

  refreshPanelSelectionStylesV41() {
    const allPanels = this.panelManager.getAllPanels();
    allPanels.forEach((panel) => {
      this.panelRenderer?.updatePanelLayer?.(panel);
    });
    this.updateToolbarUiTexts();
    this.onUiUpdate?.();
  }

  clearSelectionRectangleV41() {
    this.clearRectangleLayer();
  }

  beginPanelInteraction({ panelId, nativeEvent, leafletEvent }) {
    const roof = this.getActiveRoof();
    const panel = this.panelManager.getPanelById(panelId);
    if (!roof || !panel || String(panel.roofId) !== String(roof.id) || panel.locked === true) {
      return false;
    }

    const state = this.panelInteractionState;
    if (state.mode !== PANEL_V41_MODE.IDLE) {
      return false;
    }

    const layoutPanels = this.panelManager.getAllPanels();
    console.info("[SECOND_CLICK] pointerdown", {
      panelId: String(panel.id),
      panelExists: layoutPanels.some((candidate) => String(candidate?.id) === String(panel.id)),
      panelCount: layoutPanels.length,
      selectedIds: [...this.getSelectedPanelIdsV41()],
      suppressNextClick: state.suppressNextClick,
      mode: state.mode
    });

    const additive = Boolean(nativeEvent?.ctrlKey || nativeEvent?.metaKey || nativeEvent?.shiftKey);
    const currentSelection = new Set(this.getSelectedPanelIdsV41());
    const hitPanelId = String(panel.id);

    if (additive) {
      currentSelection.add(hitPanelId);
      this.setSelectedPanelIdsV41([...currentSelection], { silent: true });
    } else if (!currentSelection.has(hitPanelId)) {
      this.setSelectedPanelIdsV41([hitPanelId], { silent: true });
      currentSelection.clear();
      currentSelection.add(hitPanelId);
    }

    const stabilizedIds = [...new Set(this.getSelectedPanelIdsV41())];
    const snapshot = buildDragSnapshotV41({
      dragPanelIds: stabilizedIds,
      getPanelById: (id) => {
        const candidate = this.panelManager.getPanelById(id);
        if (!candidate) {
          return null;
        }

        return {
          ...candidate,
          geometry: candidate.latLngs ?? candidate.geometry ?? candidate.corners ?? candidate.polygon ?? []
        };
      }
    });

    state.mode = PANEL_V41_MODE.PRESSED_ON_PANEL;
    state.pointerId = Number.isFinite(nativeEvent?.pointerId) ? nativeEvent.pointerId : null;
    state.origin = "panel";
    state.startClientPoint = getClientPointFromEvent(nativeEvent);
    state.currentClientPoint = getClientPointFromEvent(nativeEvent);
    state.moved = false;
    state.dragThresholdPassed = false;
    state.hitPanelId = hitPanelId;
    state.dragPanelIds = snapshot.dragPanelIds;
    state.dragSnapshot = snapshot.dragSnapshot;
    state.latestPointerMove = null;
    state.suppressNextClick = false;

    console.assert(
      state.dragPanelIds.length === state.dragSnapshot.length,
      "[PANEL_V41] Snapshot group� incomplet"
    );

    state.mapDraggingWasEnabled = Boolean(this.map?.dragging?.enabled?.());
    if (state.mapDraggingWasEnabled) {
      this.map?.dragging?.disable?.();
    }

    state.captureTarget = nativeEvent?.currentTarget ?? nativeEvent?.target ?? null;
    if (state.captureTarget?.setPointerCapture && Number.isFinite(state.pointerId)) {
      try {
        state.captureTarget.setPointerCapture(state.pointerId);
      } catch {
        // Ignore capture failure.
      }
    }

    this.refreshPanelSelectionStylesV41();

    return true;
  }

  beginMapInteraction(event) {
    if (isRoofV41DrawingActive(this.roofStateStore)) {
      return;
    }

    const state = this.panelInteractionState;
    if (state.mode !== PANEL_V41_MODE.IDLE) {
      return;
    }

    const nativeEvent = event?.originalEvent ?? event;
    if (!isPrimaryPointerEvent(nativeEvent)) {
      return;
    }

    if (nativeEvent?.__panelV41Handled === true) {
      return;
    }

    const target = nativeEvent?.target;
    if (target?.closest?.(".panel-v41-layer") || target?.closest?.(".solar-panel")) {
      return;
    }

    const startClientPoint = getClientPointFromEvent(nativeEvent);
    if (!startClientPoint) {
      return;
    }

    const startContainerPoint = this.map?.mouseEventToContainerPoint?.(nativeEvent) || null;
    if (!startContainerPoint) {
      return;
    }

    nativeEvent.preventDefault?.();
    nativeEvent.stopPropagation?.();

    state.mode = PANEL_V41_MODE.PRESSED_ON_MAP;
    state.pointerId = Number.isFinite(nativeEvent?.pointerId) ? nativeEvent.pointerId : null;
    state.origin = "map";
    state.startClientPoint = startClientPoint;
    state.currentClientPoint = startClientPoint;
    state.rectangleStartPoint = {
      x: Number(startContainerPoint.x),
      y: Number(startContainerPoint.y)
    };
    state.rectangleCurrentPoint = {
      x: Number(startContainerPoint.x),
      y: Number(startContainerPoint.y)
    };
    state.moved = false;
    state.dragThresholdPassed = false;
    state.latestPointerMove = null;

    state.mapDraggingWasEnabled = Boolean(this.map?.dragging?.enabled?.());
    if (state.mapDraggingWasEnabled) {
      this.map?.dragging?.disable?.();
    }
  }

  onPanelPointerDown(payload = {}) {
    if (window.SCTD_ENABLE_PANEL_V41_DRAG === false) {
      return;
    }

    const panelId = payload.panelId;
    const originalEvent = this.normalizePointerEvent(payload.event);
    if (!panelId || !isPrimaryPointerEvent(originalEvent)) {
      return;
    }

    originalEvent.preventDefault?.();
    originalEvent.stopPropagation?.();
    originalEvent.stopImmediatePropagation?.();
    originalEvent.__panelV41Handled = true;

    this.beginPanelInteraction({
      panelId,
      nativeEvent: originalEvent,
      leafletEvent: payload.event
    });
  }

  onPanelClicked(payload = {}) {
    const panelId = String(payload.panelId || "");
    if (!panelId) {
      return;
    }

    const layoutPanels = this.panelManager.getAllPanels();
    const state = this.panelInteractionState;
    const originalEvent = this.normalizePointerEvent(payload.event);
    console.info("[SECOND_CLICK] click", {
      panelId,
      panelExists: layoutPanels.some((panel) => String(panel?.id) === panelId),
      panelCount: layoutPanels.length,
      selectedIds: [...this.getSelectedPanelIdsV41()],
      suppressNextClick: state.suppressNextClick
    });

    if (consumeSuppressNextClickV41(state, originalEvent)) {
      return;
    }

    const panel = layoutPanels.find((item) => String(item?.id) === panelId) || null;
    if (!panel) {
      console.warn("[SECOND_CLICK] panel not found", {
        panelId
      });
      return;
    }

    const beforeIds = layoutPanels.map((item) => String(item?.id));

    const additive = Boolean(originalEvent?.ctrlKey || originalEvent?.metaKey || originalEvent?.shiftKey);
    const selected = new Set(this.getSelectedPanelIdsV41());

    if (additive) {
      if (selected.has(panelId)) {
        selected.delete(panelId);
      } else {
        selected.add(panelId);
      }
      this.setSelectedPanelIdsV41([...selected], { silent: true });
      const panelsToRender = this.panelManager.getAllPanels();
      console.info("[SECOND_CLICK] before render", {
        sourcePanelCount: this.panelManager.getAllPanels().length,
        renderPanelCount: panelsToRender?.length,
        renderIds: panelsToRender?.map((entry) => entry.id)
      });
      this.refreshPanelSelectionStylesV41();
      console.info("[SECOND_CLICK] after render", {
        statePanelCount: this.panelManager.getAllPanels().length,
        layerExists: Boolean(this.panelRenderer.getLayerByPanelId?.(panelId))
      });

      const afterIds = this.panelManager.getAllPanels().map((item) => String(item?.id));
      console.assert(
        beforeIds.length === afterIds.length
        && beforeIds.every((id) => afterIds.includes(id)),
        "[SECOND_CLICK] panel disappearance forbidden"
      );
      return;
    }

    if (!selected.has(panelId)) {
      this.setSelectedPanelIdsV41([panelId], { silent: true });
      const panelsToRender = this.panelManager.getAllPanels();
      console.info("[SECOND_CLICK] before render", {
        sourcePanelCount: this.panelManager.getAllPanels().length,
        renderPanelCount: panelsToRender?.length,
        renderIds: panelsToRender?.map((entry) => entry.id)
      });
      this.refreshPanelSelectionStylesV41();
      console.info("[SECOND_CLICK] after render", {
        statePanelCount: this.panelManager.getAllPanels().length,
        layerExists: Boolean(this.panelRenderer.getLayerByPanelId?.(panelId))
      });
    }

    const afterIds = this.panelManager.getAllPanels().map((item) => String(item?.id));
    console.assert(
      beforeIds.length === afterIds.length
      && beforeIds.every((id) => afterIds.includes(id)),
      "[SECOND_CLICK] panel disappearance forbidden"
    );
  }

  ensureInteractionAnimationFrame() {
    const state = this.panelInteractionState;
    if (state.animationFrameId != null) {
      return;
    }

    state.animationFrameId = window.requestAnimationFrame(() => {
      state.animationFrameId = null;
      this.processInteractionFrame();
      if (state.latestPointerMove) {
        this.ensureInteractionAnimationFrame();
      }
    });
  }

  processInteractionFrame() {
    const state = this.panelInteractionState;
    const event = state.latestPointerMove;
    if (!event || !state.startClientPoint) {
      return;
    }

    const current = getClientPointFromEvent(event);
    if (!current) {
      return;
    }

    state.currentClientPoint = current;
    state.moved = hasPointerCrossedThresholdV41(state.startClientPoint, current, PANEL_V41_GESTURE_THRESHOLD_PX);
    state.dragThresholdPassed = state.dragThresholdPassed || state.moved;

    if (state.mode === PANEL_V41_MODE.PRESSED_ON_PANEL && state.dragThresholdPassed) {
      state.mode = PANEL_V41_MODE.DRAGGING_PANELS;
      this.map?.getContainer?.()?.classList?.add("panel-v41-dragging");
    }

    if (state.mode === PANEL_V41_MODE.PRESSED_ON_MAP && state.dragThresholdPassed) {
      state.mode = PANEL_V41_MODE.DRAWING_SELECTION_RECTANGLE;
      this.startRectangleSelectionV41();
    }

    if (state.mode === PANEL_V41_MODE.DRAGGING_PANELS) {
      const deltaX = Number(current.x) - Number(state.startClientPoint.x);
      const deltaY = Number(current.y) - Number(state.startClientPoint.y);
      this.previewPanelDragV41(deltaX, deltaY);
    }

    if (state.mode === PANEL_V41_MODE.DRAWING_SELECTION_RECTANGLE) {
      const rectanglePoint = this.map?.mouseEventToContainerPoint?.(event) || null;
      if (rectanglePoint) {
        state.rectangleCurrentPoint = {
          x: Number(rectanglePoint.x),
          y: Number(rectanglePoint.y)
        };
      }
      this.updateRectangleSelectionV41();
    }

    state.latestPointerMove = null;
  }

  previewPanelDragV41(deltaX, deltaY) {
    const state = this.panelInteractionState;
    const updates = state.dragSnapshot
      .map((entry) => {
        const geometry = buildTranslatedGeometryV41({
          geometry: entry.geometry,
          deltaX,
          deltaY,
          map: this.map
        });
        if (!geometry.length) {
          return null;
        }
        return {
          panelId: entry.panelId,
          geometry
        };
      })
      .filter(Boolean);

    return this.panelRenderer?.setPanelGeometryPreview?.(updates) || 0;
  }

  buildCommitUpdatesFromSnapshot() {
    const state = this.panelInteractionState;
    if (!state.startClientPoint || !state.currentClientPoint) {
      return [];
    }

    const deltaX = Number(state.currentClientPoint.x) - Number(state.startClientPoint.x);
    const deltaY = Number(state.currentClientPoint.y) - Number(state.startClientPoint.y);

    return state.dragSnapshot
      .map((entry) => {
        const panel = this.panelManager.getPanelById(entry.panelId);
        const roof = this.panelManager.getPanelOwnerRoof(entry.panelId);
        if (!panel || !roof || panel.locked === true) {
          return null;
        }

        const geometry = buildTranslatedGeometryV41({
          geometry: entry.geometry,
          deltaX,
          deltaY,
          map: this.map
        });
        const center = getGeometryCenterV41(geometry);
        if (!geometry.length || !center) {
          return null;
        }

        return {
          panelId: entry.panelId,
          roof,
          update: {
            panelId: entry.panelId,
            geometry,
            latLng: center
          }
        };
      })
      .filter(Boolean);
  }

  commitDragFromSnapshot() {
    const state = this.panelInteractionState;
    const beforePanels = this.getAllPanelsSnapshot();
    const candidateEntries = this.buildCommitUpdatesFromSnapshot();
    if (!candidateEntries.length) {
      return [];
    }

    const updates = candidateEntries.map((entry) => entry.update);

    for (const entry of candidateEntries) {
      const panel = this.panelManager.getPanelById(entry.panelId);
      if (!panel) {
        return [];
      }

      const ignorePanelIds = candidateEntries
        .filter((candidate) => String(candidate.roof.id) === String(entry.roof.id))
        .map((candidate) => String(candidate.panelId));

      const validation = this.panelManager.validatePanelGeometry({
        ...panel,
        latLng: entry.update.latLng,
        latLngs: entry.update.geometry
      }, entry.roof, { ignorePanelIds });

      if (!validation.valid) {
        return [];
      }
    }

    const movedPanelIds = this.panelManager.updatePanelGeometries(updates);
    console.assert(
      movedPanelIds.length === state.dragPanelIds.length,
      "[PANEL_V41] Commit group� incomplet"
    );

    const afterPanels = this.getAllPanelsSnapshot();
    assertPanelsInvariantV41({
      context: "drag-commit",
      beforePanels,
      afterPanels,
      allowDeletion: false
    });

    if (movedPanelIds.length > 0) {
      movedPanelIds.forEach((panelId) => {
        const panel = this.panelManager.getPanelById(panelId);
        if (!panel) {
          return;
        }
        panel.geometry = clonePanelGeometryV41(panel.latLngs ?? panel.geometry ?? []);
        panel.center = cloneLatLngV41(panel.latLng ?? panel.center);
      });

      const panelsBeforeRender = this.getAllPanelsSnapshot();
      this.renderAllPanels();
      const panelsAfterRender = this.getAllPanelsSnapshot();
      console.assert(
        panelsAfterRender.length === panelsBeforeRender.length,
        "[PANEL_V41] panel count changed unexpectedly"
      );
      this.updateToolbarUiTexts();
      this.onUiUpdate?.();
      this.notifyPanelsChanged();
    }

    return movedPanelIds;
  }

  startRectangleSelectionV41() {
    const state = this.panelInteractionState;
    if (!this.map || !state.rectangleStartPoint || !window?.L?.rectangle) {
      return;
    }

    if (state.rectangleLayer && this.map.hasLayer(state.rectangleLayer)) {
      this.map.removeLayer(state.rectangleLayer);
    }

    const point = window.L.point(state.rectangleStartPoint.x, state.rectangleStartPoint.y);
    const latLng = this.map.containerPointToLatLng(point);
    state.rectangleLayer = window.L.rectangle(window.L.latLngBounds(latLng, latLng), {
      pane: "overlayPane",
      interactive: false,
      color: "#0f766e",
      weight: 1,
      dashArray: "6 4",
      fillColor: "#14b8a6",
      fillOpacity: 0.12
    }).addTo(this.map);

    this.map?.getContainer?.()?.classList?.add("panel-v41-selection-ready");
  }

  updateRectangleSelectionV41() {
    const state = this.panelInteractionState;
    if (!this.map || !state.rectangleLayer || !state.rectangleStartPoint || !state.rectangleCurrentPoint) {
      return;
    }

    const minX = Math.min(state.rectangleStartPoint.x, state.rectangleCurrentPoint.x);
    const maxX = Math.max(state.rectangleStartPoint.x, state.rectangleCurrentPoint.x);
    const minY = Math.min(state.rectangleStartPoint.y, state.rectangleCurrentPoint.y);
    const maxY = Math.max(state.rectangleStartPoint.y, state.rectangleCurrentPoint.y);

    const southWest = this.map.containerPointToLatLng(window.L.point(minX, maxY));
    const northEast = this.map.containerPointToLatLng(window.L.point(maxX, minY));
    state.rectangleLayer.setBounds(window.L.latLngBounds(southWest, northEast));
  }

  finishRectangleSelectionV41(pointerEvent = null) {
    const state = this.panelInteractionState;
    if (!this.map || !state.rectangleStartPoint || !state.rectangleCurrentPoint) {
      return;
    }

    const minX = Math.min(state.rectangleStartPoint.x, state.rectangleCurrentPoint.x);
    const maxX = Math.max(state.rectangleStartPoint.x, state.rectangleCurrentPoint.x);
    const minY = Math.min(state.rectangleStartPoint.y, state.rectangleCurrentPoint.y);
    const maxY = Math.max(state.rectangleStartPoint.y, state.rectangleCurrentPoint.y);

    const northWest = this.map.containerPointToLatLng(window.L.point(minX, minY));
    const southEast = this.map.containerPointToLatLng(window.L.point(maxX, maxY));
    const selectionBounds = window.L.latLngBounds(northWest, southEast);

    const additive = Boolean(pointerEvent?.ctrlKey || pointerEvent?.metaKey || pointerEvent?.shiftKey);
    const selectedSet = additive ? new Set(this.getSelectedPanelIdsV41()) : new Set();

    const roof = this.getActiveRoof();
    const roofPanels = roof ? this.panelManager.getPanelsByRoofId(roof.id) : [];
    roofPanels.forEach((panel) => {
      const layer = this.panelRenderer?.getLayerByPanelId?.(panel.id) || null;
      if (layerIntersectsBounds(layer, selectionBounds)) {
        selectedSet.add(String(panel.id));
      }
    });

    this.setSelectedPanelIdsV41([...selectedSet], { silent: true });
    this.renderAllPanels();
    this.updateToolbarUiTexts();
    this.onUiUpdate?.();
  }

  clearRectangleLayer() {
    const state = this.panelInteractionState;
    if (state.rectangleLayer && this.map?.hasLayer?.(state.rectangleLayer)) {
      this.map.removeLayer(state.rectangleLayer);
    }
    state.rectangleLayer = null;
  }

  releaseDragPointerCapture() {
    const state = this.panelInteractionState;
    const captureTarget = state.captureTarget;
    const pointerId = state.pointerId;
    if (
      captureTarget
      && pointerId != null
      && typeof captureTarget.hasPointerCapture === "function"
      && captureTarget.hasPointerCapture(pointerId)
      && typeof captureTarget.releasePointerCapture === "function"
    ) {
      try {
        captureTarget.releasePointerCapture(pointerId);
      } catch {
        // Ignore capture release failures.
      }
    }

    state.captureTarget = null;
  }

  cancelAnimationFrameIfAny() {
    const state = this.panelInteractionState;
    if (state.animationFrameId != null) {
      window.cancelAnimationFrame(state.animationFrameId);
      state.animationFrameId = null;
    }
    state.latestPointerMove = null;
  }

  restoreMapDraggingState() {
    const state = this.panelInteractionState;
    if (state.mapDraggingWasEnabled) {
      this.map?.dragging?.enable?.();
    }
    state.mapDraggingWasEnabled = false;

    this.map?.getContainer?.()?.classList?.remove("panel-v41-dragging");
    this.map?.getContainer?.()?.classList?.remove("panel-v41-selection-ready");
  }

  resetPointerInteraction({ keepSelection = true } = {}) {
    const previousSelection = keepSelection ? this.getSelectedPanelIdsV41() : [];

    this.cancelAnimationFrameIfAny();
    this.clearRectangleLayer();
    this.releaseDragPointerCapture();
    this.restoreMapDraggingState();

    const suppressClick = this.panelInteractionState.suppressNextClick;
    this.panelInteractionState = {
      ...createInitialInteractionState(),
      suppressNextClick: suppressClick
    };

    resetPanelInteractionAfterCommitV41(this.panelInteractionState);
    this.panelInteractionState.suppressNextClick = suppressClick;

    if (!keepSelection) {
      this.clearSelectedPanelIdsV41({ silent: true });
      this.renderAllPanels();
      this.updateToolbarUiTexts();
      this.onUiUpdate?.();
      return;
    }

    this.setSelectedPanelIdsV41(previousSelection, { silent: true });
    this.renderAllPanels();
    this.updateToolbarUiTexts();
    this.onUiUpdate?.();
  }

  resetPanelInteractionV41() {
    const suppressClick = this.panelInteractionState.suppressNextClick;

    this.cancelAnimationFrameIfAny();
    this.clearSelectionRectangleV41();
    this.releaseDragPointerCapture();
    this.restoreMapDraggingState();

    this.panelInteractionState = {
      ...createInitialInteractionState(),
      suppressNextClick: suppressClick
    };

    resetPanelInteractionAfterCommitV41(this.panelInteractionState);
    this.panelInteractionState.suppressNextClick = suppressClick;
  }

  handleEmptyMapClickV41() {
    const layoutState = {
      panels: this.panelManager.getAllPanels(),
      activeRoofId: this.roofStateStore?.state?.activeRoofId ?? null
    };

    console.info(
      "[ROOF_CLICK] entered",
      {
        panelCount:
          layoutState.panels.length,
        selectedIds:
          [...this.getSelectedPanelIdsV41()],
        activeRoofId:
          layoutState.activeRoofId,
        mode:
          this.panelInteractionState.mode
      }
    );

    const beforePanels = layoutState.panels;
    const beforeIds = beforePanels.map((panel) => panel.id);
    const nextPanels = this.panelManager.getAllPanels();

    console.info(
      "[ROOF_CLICK] before state write",
      {
        beforeCount:
          layoutState.panels.length,
        nextCount:
          nextPanels?.length,
        nextIds:
          nextPanels?.map(
            panel => panel.id
          )
      }
    );

    this.clearSelectedPanelIdsV41({ silent: true });
    this.clearSelectionRectangleV41();

    const panelsToRender = this.panelManager.getAllPanels();
    console.info(
      "[ROOF_CLICK] before render",
      {
        stateCount:
          this.panelManager.getAllPanels().length,
        renderCount:
          panelsToRender?.length,
        renderIds:
          panelsToRender?.map(
            panel => panel.id
          )
      }
    );

    this.refreshPanelSelectionStylesV41();
    this.resetPanelInteractionV41();

    const afterPanels = this.panelManager.getAllPanels();
    const afterIds = afterPanels.map((panel) => panel.id);

    console.assert(
      layoutState.panels ===
        beforePanels
      ||
      (
        afterPanels.length ===
          beforePanels.length
        &&
        beforePanels.every(
          panel =>
            afterPanels.some(
              current =>
                current.id === panel.id
            )
        )
      ),
      "[ROOF_CLICK] panels changed on empty click"
    );

    console.assert(
      beforeIds.length ===
        afterIds.length
      &&
      beforeIds.every(
        id =>
          afterIds.includes(id)
      ),
      "[ROOF_CLICK] forbidden panel disappearance"
    );

    for (const id of beforeIds) {
      console.assert(
        this.panelRenderer
          .getLayerByPanelId?.(id),
        `[ROOF_CLICK] missing layer ${id}`
      );
    }
  }

  handleMapClick(event) {
    if (isRoofV41DrawingActive(this.roofStateStore)) {
      return;
    }

    const state = this.panelInteractionState;
    const originalEvent = this.normalizePointerEvent(event);
    if (consumeSuppressNextClickV41(state, originalEvent)) {
      return;
    }

    if (state.mode !== PANEL_V41_MODE.IDLE) {
      return;
    }

    const target = originalEvent?.target;
    const clickedPanel = target?.closest?.(".panel-v41-layer") || target?.closest?.(".solar-panel") || false;
    if (clickedPanel) {
      return;
    }

    this.handleEmptyMapClickV41();
  }

  handleMapPointerDown(event) {
    const nativeEvent = event?.originalEvent ?? event;
    if (nativeEvent?.__panelV41Handled === true) {
      return;
    }

    if (this.panelInteractionState.suppressNextClick) {
      this.panelInteractionState.suppressNextClick = false;
    }

    if (this.panelInteractionState.mode !== PANEL_V41_MODE.IDLE) {
      return;
    }

    this.beginMapInteraction(event);
  }

  handleWindowPointerMove(event) {
    const state = this.panelInteractionState;
    if (state.mode === PANEL_V41_MODE.IDLE) {
      return;
    }

    if (state.pointerId != null && Number.isFinite(event?.pointerId) && event.pointerId !== state.pointerId) {
      return;
    }

    state.latestPointerMove = event;
    this.ensureInteractionAnimationFrame();
  }

  finalizePressedOnPanel() {
    this.resetPointerInteraction({ keepSelection: true });
  }

  finalizePressedOnMapWithoutMove() {
    this.handleEmptyMapClickV41();
  }

  finalizeDragInteraction() {
    const movedPanelIds = this.commitDragFromSnapshot();
    this.panelInteractionState.suppressNextClick = movedPanelIds.length > 0;
    this.resetPointerInteraction({ keepSelection: true });

    if (movedPanelIds.length > 0) {
      this.setStatus("V41 panneaux: nouvelle position enregistr�e.", "success");
    } else {
      this.setStatus("V41 panneaux: d�placement annul� (position invalide).", "warning");
    }
  }

  finalizeRectangleSelection(event) {
    this.finishRectangleSelectionV41(event);
    this.panelInteractionState.suppressNextClick = true;
    this.resetPointerInteraction({ keepSelection: true });
  }

  handleWindowPointerUp(event) {
    const state = this.panelInteractionState;
    if (state.mode === PANEL_V41_MODE.IDLE) {
      return;
    }

    if (state.pointerId != null && Number.isFinite(event?.pointerId) && event.pointerId !== state.pointerId) {
      return;
    }

    state.latestPointerMove = event;
    this.processInteractionFrame();

    if (state.mode === PANEL_V41_MODE.PRESSED_ON_PANEL) {
      this.finalizePressedOnPanel();
      return;
    }

    if (state.mode === PANEL_V41_MODE.DRAGGING_PANELS) {
      this.finalizeDragInteraction();
      return;
    }

    if (state.mode === PANEL_V41_MODE.PRESSED_ON_MAP) {
      this.finalizePressedOnMapWithoutMove();
      return;
    }

    if (state.mode === PANEL_V41_MODE.DRAWING_SELECTION_RECTANGLE) {
      this.finalizeRectangleSelection(event);
      return;
    }

    this.resetPointerInteraction({ keepSelection: true });
  }

  handleWindowPointerCancel(event) {
    const state = this.panelInteractionState;
    if (state.mode === PANEL_V41_MODE.IDLE) {
      return;
    }

    if (state.pointerId != null && Number.isFinite(event?.pointerId) && event.pointerId !== state.pointerId) {
      return;
    }

    this.resetPointerInteraction({ keepSelection: true });
  }

  unbindMapEvents() {
    if (!this.mapEventsBound) {
      return;
    }

    this.map?.off?.("click", this.boundHandleMapClick);
    this.boundMapContainer?.removeEventListener?.("pointerdown", this.boundHandleMapPointerDown, true);

    window.removeEventListener("pointermove", this.boundHandleWindowPointerMove, true);
    window.removeEventListener("pointerup", this.boundHandleWindowPointerUp, true);
    window.removeEventListener("pointercancel", this.boundHandleWindowPointerCancel, true);

    this.mapEventsBound = false;
    this.boundMapContainer = null;
  }

  bindMapEvents() {
    if (!this.map || this.mapEventsBound) {
      return;
    }

    this.map.on("click", this.boundHandleMapClick);
    this.boundMapContainer = this.map.getContainer?.() || null;
    this.boundMapContainer?.addEventListener?.("pointerdown", this.boundHandleMapPointerDown, {
      capture: true,
      passive: false
    });

    window.addEventListener("pointermove", this.boundHandleWindowPointerMove, true);
    window.addEventListener("pointerup", this.boundHandleWindowPointerUp, true);
    window.addEventListener("pointercancel", this.boundHandleWindowPointerCancel, true);

    window.__SCTD_PANEL_V41_ACTIVE_CONTROLLER__ = this;
    if (!window.__panelClipboardShortcutsInstalledV41) {
      window.__panelClipboardShortcutsInstalledV41 = true;
      document.addEventListener("keydown", (event) => {
        const controller = window.__SCTD_PANEL_V41_ACTIVE_CONTROLLER__;
        controller?.boundHandleDocumentKeyDown?.(event);
      });
    }

    this.mapEventsBound = true;
  }

  handleDocumentKeyDown(event) {
    if (isEditableTargetV41(event.target)) {
      return;
    }

    const loweredKey = String(event.key || "").toLowerCase();
    const isCopy = event.ctrlKey && !event.shiftKey && loweredKey === "c";
    const isPaste = event.ctrlKey && !event.shiftKey && loweredKey === "v";
    const isDuplicate = event.ctrlKey && loweredKey === "d";

    if (isCopy) {
      const copied = this.copySelectedPanelsV41();
      if (copied) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }

    if (isPaste) {
      const pasted = this.pastePanelsV41();
      if (pasted.length > 0) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }

    if (isDuplicate) {
      const duplicated = this.duplicatePanelCollectionV41(this.getSelectedPanelsV41(), {
        source: "keyboard-duplicate"
      });
      if (duplicated.length > 0) {
        event.preventDefault();
        event.stopPropagation();
        this.setStatus("Panneau dupliqué. Déplacez la copie à l’emplacement souhaité.", "success");
      }
      return;
    }

    if (event.key === "Escape") {
      this.resetPointerInteraction({ keepSelection: true });
      return;
    }

    if (event.ctrlKey && (event.key === "F5" || event.code === "F5")) {
      event.preventDefault();
      event.stopPropagation();
      this.onNavigateBack?.();
      return;
    }

    const deletePressed = event.key === "Delete" || event.code === "Delete";
    const backspacePressed = event.key === "Backspace";
    if (!deletePressed && !backspacePressed) {
      return;
    }

    const selectedIds = this.getSelectedPanelIdsV41();
    if (!selectedIds.length) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    this.deleteSelectedPanelsV41({ source: "keyboard-delete" });
  }

  rotateSelectedPanels(deltaDeg) {
    const roof = this.getActiveRoof();
    if (!roof) {
      return 0;
    }

    const beforePanels = this.getAllPanelsSnapshot();

    const selectedIds = this.getSelectedPanelIdsV41();
    const result = this.panelManager.rotatePanels(selectedIds, deltaDeg, this.map);

    this.renderAllPanels();
    this.updateToolbarUiTexts();
    this.onUiUpdate?.();
    if ((result?.rotatedCount ?? 0) > 0) {
      this.notifyPanelsChanged();
    }

    const afterPanels = this.getAllPanelsSnapshot();
    assertPanelsInvariantV41({
      context: "rotate-panels",
      beforePanels,
      afterPanels,
      allowDeletion: false
    });

    if ((result?.rejectedOutsideCount ?? 0) > 0 || (result?.rejectedOverlapCount ?? 0) > 0) {
      this.setStatus("Rotation annul�e: le groupe s�lectionn� doit rester dans la toiture sans chevauchement.", "warning");
    }

    return result?.rotatedCount ?? 0;
  }

  deleteSelectedPanelsV41({ source = "unknown" } = {}) {
    const allowedSources = new Set(["keyboard-delete", "delete-button"]);
    if (!allowedSources.has(source)) {
      return { deletedCount: 0 };
    }

    const selectedIds = this.getSelectedPanelIdsV41();
    if (!selectedIds.length) {
      return { deletedCount: 0 };
    }

    const beforePanels = this.getAllPanelsSnapshot();
    const deletedCount = this.panelManager.deleteSelectedPanels();
    if (deletedCount <= 0) {
      return { deletedCount: 0 };
    }

    const afterPanels = this.getAllPanelsSnapshot();
    assertPanelsInvariantV41({
      context: source,
      beforePanels,
      afterPanels,
      allowDeletion: true
    });

    this.renderAllPanels();
    this.updateToolbarUiTexts();
    this.onUiUpdate?.();
    this.notifyPanelsChanged();

    return { deletedCount };
  }

  deleteSelectedPanels() {
    return this.deleteSelectedPanelsV41({ source: "delete-button" }).deletedCount;
  }

  toggleRoofPanelsLock(lockState = null) {
    const roof = this.getActiveRoof();
    if (!roof) {
      return 0;
    }

    const selected = this.panelManager.getSelectedPanels(roof.id);
    const targets = selected.length ? selected : this.panelManager.getPanelsByRoofId(roof.id);

    let changed = 0;
    targets.forEach((panel) => {
      const shouldLock = lockState == null ? !(panel.locked === true) : (lockState === true);
      if (shouldLock) {
        if (this.panelManager.lockPanel(panel.id)) {
          changed += 1;
        }
      } else if (this.panelManager.unlockPanel(panel.id)) {
        changed += 1;
      }
    });

    this.renderPanelsForRoof(roof.id);
    this.updateToolbarUiTexts();
    this.onUiUpdate?.();
    return changed;
  }

  setMoveMode(active) {
    this.moveModeActive = active === true;
    this.updateToolbarUiTexts();
    this.setStatus(this.moveModeActive
      ? "V41 panneaux: mode d�placement actif."
      : "V41 panneaux: mode s�lection actif.", "info");
  }

  getPanelCounts() {
    const roof = this.getActiveRoof();
    if (!roof) {
      return { total: 0, selected: 0 };
    }

    const panels = this.panelManager.getPanelsByRoofId(roof.id);
    return {
      total: panels.length,
      selected: panels.filter((panel) => panel.selected === true).length
    };
  }

  updateToolbarUiTexts() {
    const moveButton = document.getElementById("move-selected-panel-button");
    const deleteButton = document.getElementById("delete-selected-panels-button");
    const duplicateButton = document.getElementById("duplicate-selected-panels-v41");
    const lockButton = document.getElementById("lock-roof-panels-button");
    const unlockButton = document.getElementById("unlock-roof-panels-button");
    const rotateLeftButton = document.getElementById("rotate-layout-left-button");
    const rotateRightButton = document.getElementById("rotate-layout-right-button");
    const productionButtons = [
      document.getElementById("calculate-project-production-button"),
      document.getElementById("calculate-project-production-button-page")
    ];
    const slopeInput = document.getElementById("active-roof-slope-percent");
    const orientationPortrait = document.getElementById("panel-orientation-portrait");
    const orientationLandscape = document.getElementById("panel-orientation-landscape");
    const orientationSelect = document.getElementById("panel-orientation");
    const generateButton = document.getElementById("generate-layout-button");
    const counts = this.getPanelCounts();
    const roof = this.getActiveRoof();
    const globalSelectedCount = this.getSelectedPanelIdsV41().length;
    const globalPanelCount = this.panelManager.getAllPanels().filter((panel) => panel && panel.id && panel.roofId).length;

    const canUsePanels = Boolean(roof && roof.validated === true && Array.isArray(roof.pointsLatLng) && roof.pointsLatLng.length >= 3);
    const requestedInput = document.getElementById("requested-panel-count");

    if (generateButton) {
      generateButton.disabled = !canUsePanels;
      generateButton.title = canUsePanels
        ? "G�n�rer les panneaux V41"
        : "Validez d'abord une toiture V41";
    }

    if (requestedInput) {
      requestedInput.disabled = !canUsePanels;
      requestedInput.readOnly = false;
    }

    if (orientationPortrait) {
      orientationPortrait.disabled = !canUsePanels;
    }

    if (orientationLandscape) {
      orientationLandscape.disabled = !canUsePanels;
    }

    if (orientationSelect) {
      orientationSelect.disabled = !canUsePanels;
    }

    if (slopeInput) {
      slopeInput.disabled = !canUsePanels;
      slopeInput.readOnly = false;
    }

    if (moveButton) {
      moveButton.disabled = !canUsePanels || counts.selected === 0;
      moveButton.textContent = this.moveModeActive ? "D�placement actif" : "D�placer";
    }

    if (deleteButton) {
      deleteButton.disabled = !canUsePanels || globalSelectedCount === 0;
    }

    if (duplicateButton) {
      duplicateButton.disabled = !canUsePanels || globalSelectedCount === 0;
      duplicateButton.textContent = globalSelectedCount > 1
        ? `Dupliquer (${globalSelectedCount})`
        : "Dupliquer";
    }

    const hasPanels = counts.total > 0;
    const hasSelection = counts.selected > 0;

    if (rotateLeftButton) {
      rotateLeftButton.disabled = !canUsePanels || !hasSelection;
      rotateLeftButton.title = "Rotation gauche (1°). Shift: 5° | Ctrl: 0,5° | Alt: 0,2°";
    }

    if (rotateRightButton) {
      rotateRightButton.disabled = !canUsePanels || !hasSelection;
      rotateRightButton.title = "Rotation droite (1°). Shift: 5° | Ctrl: 0,5° | Alt: 0,2°";
    }

    if (lockButton) {
      lockButton.disabled = !canUsePanels || !hasPanels;
    }

    if (unlockButton) {
      unlockButton.disabled = !canUsePanels || !hasPanels;
    }

    const enabled = globalPanelCount > 0;
    productionButtons.forEach((button) => {
      if (!button) {
        return;
      }
      button.disabled = !enabled;
      button.setAttribute("aria-disabled", String(!enabled));
    });

    const maxStatus = document.getElementById("desired-panel-count-status");
    if (maxStatus) {
      if (!canUsePanels) {
        maxStatus.textContent = "Dessinez et validez une toiture avant de g�n�rer les panneaux.";
      } else if (counts.total > 0) {
        const existing = String(maxStatus.textContent || "");
        if (!existing.includes("Maximum possible")) {
          maxStatus.textContent = `Plac�s : ${counts.total}`;
        }
      } else {
        maxStatus.textContent = "Maximum possible";
      }
    }

    const placed = document.getElementById("installed-panel-count");
    if (placed) {
      placed.textContent = String(counts.total);
    }
  }

  handleGenerateButtonClick(event) {
    event?.preventDefault?.();
    event?.stopImmediatePropagation?.();
    this.generatePanelsForActiveRoof();
  }

  bindGenerateButtonV41() {
    const generateButton = document.querySelector("#generate-layout-button");
    if (!generateButton) {
      return false;
    }

    if (generateButton.dataset.panelV41Bound === "true") {
      return true;
    }

    generateButton.dataset.panelV41Bound = "true";
    generateButton.addEventListener("click", (event) => {
      this.boundHandleGenerateButtonClick(event);
    }, true);

    return true;
  }

  bindToolbar() {
    if (this.toolbarBound) {
      this.bindGenerateButtonV41();
      this.updateToolbarUiTexts();
      return true;
    }

    const toolbarButtons = {
      move: document.getElementById("move-selected-panel-button"),
      rotateLeft: document.getElementById("rotate-layout-left-button"),
      rotateRight: document.getElementById("rotate-layout-right-button"),
      lock: document.getElementById("lock-roof-panels-button"),
      unlock: document.getElementById("unlock-roof-panels-button"),
      delete: document.getElementById("delete-selected-panels-button"),
      duplicate: document.getElementById("duplicate-selected-panels-v41")
    };

    this.bindGenerateButtonV41();

    if (toolbarButtons.move && toolbarButtons.move.dataset.panelV41Bound !== "1") {
      toolbarButtons.move.dataset.panelV41Bound = "1";
      toolbarButtons.move.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopImmediatePropagation();
        this.setMoveMode(!this.moveModeActive);
      }, true);
    }

    if (toolbarButtons.rotateLeft && toolbarButtons.rotateLeft.dataset.panelV41Bound !== "1") {
      toolbarButtons.rotateLeft.dataset.panelV41Bound = "1";
      toolbarButtons.rotateLeft.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopImmediatePropagation();
        const stepDeg = resolveRotationStepDegV41(event);
        const rotated = this.rotateSelectedPanels(-stepDeg);
        this.setStatus(
          rotated > 0
            ? `V41 panneaux: ${rotated} panneau(x) tourn�(s) de ${stepDeg.toLocaleString("fr-FR")}°. `
            : "V41 panneaux: aucune rotation appliqu�e.",
          rotated > 0 ? "success" : "warning"
        );
      }, true);
    }

    if (toolbarButtons.rotateRight && toolbarButtons.rotateRight.dataset.panelV41Bound !== "1") {
      toolbarButtons.rotateRight.dataset.panelV41Bound = "1";
      toolbarButtons.rotateRight.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopImmediatePropagation();
        const stepDeg = resolveRotationStepDegV41(event);
        const rotated = this.rotateSelectedPanels(stepDeg);
        this.setStatus(
          rotated > 0
            ? `V41 panneaux: ${rotated} panneau(x) tourn�(s) de ${stepDeg.toLocaleString("fr-FR")}°. `
            : "V41 panneaux: aucune rotation appliqu�e.",
          rotated > 0 ? "success" : "warning"
        );
      }, true);
    }

    if (toolbarButtons.lock && toolbarButtons.lock.dataset.panelV41Bound !== "1") {
      toolbarButtons.lock.dataset.panelV41Bound = "1";
      toolbarButtons.lock.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopImmediatePropagation();
        const changed = this.toggleRoofPanelsLock(true);
        this.setStatus(changed > 0 ? "V41 panneaux: panneaux verrouill�s." : "V41 panneaux: aucun panneau verrouill�.", changed > 0 ? "success" : "warning");
      }, true);
    }

    if (toolbarButtons.unlock && toolbarButtons.unlock.dataset.panelV41Bound !== "1") {
      toolbarButtons.unlock.dataset.panelV41Bound = "1";
      toolbarButtons.unlock.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopImmediatePropagation();
        const changed = this.toggleRoofPanelsLock(false);
        this.setStatus(changed > 0 ? "V41 panneaux: panneaux d�verrouill�s." : "V41 panneaux: aucun panneau d�verrouill�.", changed > 0 ? "success" : "warning");
      }, true);
    }

    if (toolbarButtons.delete && toolbarButtons.delete.dataset.panelV41Bound !== "1") {
      toolbarButtons.delete.dataset.panelV41Bound = "1";
      toolbarButtons.delete.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopImmediatePropagation();
        const deleted = this.deleteSelectedPanelsV41({ source: "delete-button" }).deletedCount;
        this.setStatus(deleted > 0 ? `V41 panneaux: ${deleted} panneau(x) supprim�(s).` : "V41 panneaux: aucun panneau supprim�.", deleted > 0 ? "success" : "warning");
      }, true);
    }

    if (toolbarButtons.duplicate && toolbarButtons.duplicate.dataset.panelV41Bound !== "1") {
      toolbarButtons.duplicate.dataset.panelV41Bound = "1";
      toolbarButtons.duplicate.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopImmediatePropagation();
        this.duplicateSelectedPanelsV41();
      }, true);
    }

    this.toolbarBound = true;
    this.bindMapEvents();
    this.updateToolbarUiTexts();
    return true;
  }

  handleRoofDeleted(roofId) {
    const panels = this.panelManager.getPanelsByRoofId(roofId);
    panels.forEach((panel) => {
      this.panelRenderer.removePanelLayer(panel.id);
    });
    this.panelManager.deletePanelsByRoofId(roofId);
    this.onUiUpdate?.();
    this.notifyPanelsChanged();
  }

  onRoofImportedOrRendered() {
    this.renderAllPanels();
    this.updateToolbarUiTexts();
    this.onUiUpdate?.();
    this.notifyPanelsChanged();
  }
}

export {
  PANEL_DIMENSIONS_METERS,
  PANEL_LAYOUT_DEFAULTS,
  consumeSuppressNextClickV41,
  resetPanelInteractionAfterCommitV41
};
