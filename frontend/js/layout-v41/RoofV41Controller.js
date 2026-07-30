function flattenPoints(input, output = []) {
  if (!input) {
    return output;
  }

  if (Array.isArray(input)) {
    if (input.length >= 2 && Number.isFinite(Number(input[0])) && Number.isFinite(Number(input[1]))) {
      output.push({ lat: Number(input[0]), lng: Number(input[1]) });
      return output;
    }

    input.forEach((entry) => flattenPoints(entry, output));
    return output;
  }

  const lat = Number(input.lat);
  const lng = Number(input.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    output.push({ lat, lng });
  }

  return output;
}

const DRAW_CREATED_EVENT = "LEAFLET_DRAW_CREATED_V41";

export class RoofV41Controller {
  constructor({
    map,
    stateStore,
    manager,
    renderer,
    onUiUpdate,
    onStatus,
    onActiveRoofChanged,
    onBeforeDeleteRoof,
    onBeforeStartDrawing,
    onAfterStartDrawing
  } = {}) {
    this.map = map || null;
    this.stateStore = stateStore;
    this.manager = manager;
    this.renderer = renderer;
    this.onUiUpdate = typeof onUiUpdate === "function" ? onUiUpdate : null;
    this.onStatus = typeof onStatus === "function" ? onStatus : null;
    this.onActiveRoofChanged = typeof onActiveRoofChanged === "function" ? onActiveRoofChanged : null;
    this.onBeforeDeleteRoof = typeof onBeforeDeleteRoof === "function" ? onBeforeDeleteRoof : null;
    this.onBeforeStartDrawing = typeof onBeforeStartDrawing === "function" ? onBeforeStartDrawing : null;
    this.onAfterStartDrawing = typeof onAfterStartDrawing === "function" ? onAfterStartDrawing : null;

    this.drawHandler = null;
    this.toolbarBound = false;
    this.drawEventsBound = false;

    this.boundHandleDrawCreated = this.handleDrawCreated.bind(this);
    this.boundHandleRoofClicked = this.handleRoofClicked.bind(this);

    if (this.renderer) {
      this.renderer.onRoofClick = this.boundHandleRoofClicked;
    }
  }

  setMap(map) {
    if (this.map === map) {
      return;
    }

    if (this.map && this.drawEventsBound && window?.L?.Draw?.Event) {
      this.map.off(window.L.Draw.Event.CREATED, this.boundHandleDrawCreated);
      this.drawEventsBound = false;
    }

    this.map = map || null;
    this.renderer?.setMap?.(this.map);

    if (this.map) {
      this.bindDrawEvents();
    }
  }

  setStatus(message, type = "info") {
    if (this.onStatus) {
      this.onStatus(message, type);
    }
  }

  getDrawingOptions() {
    const drawIcon = window?.L?.divIcon
      ? window.L.divIcon({
          className: "leaflet-mouse-marker",
          iconSize: [40, 40],
          iconAnchor: [20, 20]
        })
      : undefined;

    return {
      shapeOptions: {
        color: "#064e3b",
        weight: 3,
        opacity: 1,
        fillColor: "#16a34a",
        fillOpacity: 0.28
      },
      icon: drawIcon,
      allowIntersection: false,
      showArea: false,
      repeatMode: false
    };
  }

  bindDrawEvents() {
    if (!this.map || !window?.L?.Draw?.Event) {
      return false;
    }

    this.map.off(window.L.Draw.Event.CREATED, this.boundHandleDrawCreated);
    this.map.on(window.L.Draw.Event.CREATED, this.boundHandleDrawCreated);
    this.drawEventsBound = true;
    return true;
  }

  ensureMouseMarkerHitbox() {
    const markerElement = this.drawHandler?._mouseMarker?.getElement?.();
    if (!markerElement || !markerElement.style) {
      return;
    }

    markerElement.style.setProperty("width", "40px", "important");
    markerElement.style.setProperty("min-width", "40px", "important");
    markerElement.style.setProperty("max-width", "40px", "important");
    markerElement.style.setProperty("height", "40px", "important");
    markerElement.style.setProperty("min-height", "40px", "important");
    markerElement.style.setProperty("max-height", "40px", "important");
    markerElement.style.setProperty("pointer-events", "auto", "important");
  }

  startDrawing() {
    if (!this.map || !window?.L?.Draw?.Polygon) {
      this.setStatus("Leaflet.Draw indisponible pour le moteur toiture V41.", "error");
      return false;
    }

    if (this.drawHandler?.enabled?.()) {
      this.stateStore.state.drawing = true;
      this.ensureMouseMarkerHitbox();
      return true;
    }

    this.onBeforeStartDrawing?.();

    if (this.drawHandler?.disable) {
      this.drawHandler.disable();
    }

    this.drawHandler = new window.L.Draw.Polygon(this.map, this.getDrawingOptions());
    this.stateStore.state.drawing = true;
    this.stateStore.state.editing = false;

    this.drawHandler.enable();
    this.ensureMouseMarkerHitbox();

    this.onAfterStartDrawing?.();
    this.setStatus("V41: cliquez pour tracer une toiture puis double-cliquez pour fermer.", "info");
    this.onUiUpdate?.();
    return true;
  }

  stopDrawing() {
    if (this.drawHandler?.enabled?.()) {
      this.drawHandler.disable();
    }
    this.stateStore.state.drawing = false;
    this.onUiUpdate?.();
  }

  handleDrawCreated(event) {
    const previousDrawing = this.stateStore.state.drawing;

    if (previousDrawing !== true) {
      this.setStatus("V41: evenement draw:created ignore hors mode dessin.", "warning");
      return false;
    }

    const layer = event?.layer;
    const raw = typeof layer?.getLatLngs === "function" ? layer.getLatLngs() : null;
    const pointsLatLng = flattenPoints(raw);

    if (pointsLatLng.length < 3) {
      this.setStatus("V41: trace invalide, minimum 3 sommets.", "warning");
      return false;
    }

    const roof = this.manager.createRoof(pointsLatLng, {
      validated: false,
      locked: false,
      slopePercent: 30,
      azimuthDeg: null,
      panels: []
    });

    if (!roof) {
      this.setStatus("V41: toiture non creee (doublon ou geometrie invalide).", "warning");
      return false;
    }

    this.manager.setActiveRoof(roof.id);

    const createdLayer = this.renderer.renderRoof(roof);
    this.renderer.setSelectedStyle(roof.id);

    const permanentLayer = this.renderer.getLayerByRoofId(roof.id);
    const layerGroup = this.renderer.roofV41LayerGroup;
    const permanentExists = Boolean(
      createdLayer
      && permanentLayer
      && layerGroup?.hasLayer?.(permanentLayer)
      && this.map?.hasLayer?.(permanentLayer)
    );

    if (!permanentExists) {
      this.manager.deleteRoof(roof.id);
      this.renderer.removeRoofLayer(roof.id);
      this.setStatus("V41: couche permanente non confirmee.", "error");
      return false;
    }

    this.stateStore.state.activeRoofId = roof.id;
    this.onActiveRoofChanged?.(roof.id);

    // Desactiver draw uniquement apres verification de la couche permanente.
    this.stopDrawing();

    // Nettoyage des artefacts temporaires Leaflet.Draw sans toucher la couche permanente.
    if (layer && this.map?.hasLayer?.(layer) && layer !== permanentLayer) {
      this.map.removeLayer(layer);
    }

    this.setStatus("V41: toiture creee.", "success");
    this.onUiUpdate?.();

    return true;
  }

  handleRoofClicked(payload) {
    const roofId = payload?.roofId;
    if (!roofId) {
      return;
    }

    const roof = this.manager.setActiveRoof(roofId);
    if (!roof) {
      return;
    }

    this.renderer.setSelectedStyle(roof.id);
    this.onActiveRoofChanged?.(roof.id);
    this.onUiUpdate?.();
  }

  toggleEditActiveRoof() {
    const roof = this.manager.getActiveRoof();
    if (!roof) {
      this.setStatus("V41: aucune toiture active a modifier.", "warning");
      return false;
    }

    const layer = this.renderer.getLayerByRoofId(roof.id);
    if (!layer?.editing) {
      this.setStatus("V41: edition non disponible sur cette couche.", "warning");
      return false;
    }

    if (this.stateStore.state.editing === true) {
      layer.editing.disable();
      const nextPoints = flattenPoints(layer.getLatLngs?.());
      const updated = this.manager.updateRoofPoints(roof.id, nextPoints);
      if (!updated) {
        this.setStatus("V41: impossible de sauvegarder la geometrie modifiee.", "error");
        return false;
      }

      this.stateStore.state.editing = false;
      this.renderer.renderRoof(updated);
      this.renderer.setSelectedStyle(updated.id);
      this.setStatus("V41: modification terminee.", "success");
      this.onUiUpdate?.();
      return true;
    }

    layer.editing.enable();
    this.stateStore.state.editing = true;
    this.stateStore.state.drawing = false;
    this.setStatus("V41: mode modification actif.", "info");
    this.onUiUpdate?.();
    return true;
  }

  validateActiveRoof() {
    const roof = this.manager.getActiveRoof();
    if (!roof) {
      this.setStatus("V41: aucune toiture active a valider.", "warning");
      return false;
    }

    const validated = this.manager.validateRoof(roof.id);
    if (!validated) {
      this.setStatus("V41: validation impossible.", "error");
      return false;
    }

    this.stateStore.state.activeRoofId = validated.id;
    this.renderer.setValidatedStyle(validated.id);
    this.renderer.setSelectedStyle(validated.id);
    this.onActiveRoofChanged?.(validated.id);
    this.setStatus("V41: toiture validee.", "success");
    this.onUiUpdate?.();
    return true;
  }

  deleteActiveRoof() {
    const roof = this.manager.getActiveRoof();
    if (!roof) {
      this.setStatus("V41: aucune toiture active a supprimer.", "warning");
      return false;
    }

    this.onBeforeDeleteRoof?.(roof.id);
    this.renderer.removeRoofLayer(roof.id);
    this.manager.deleteRoof(roof.id);

    const nextActiveRoof = this.manager.getActiveRoof();
    if (nextActiveRoof) {
      this.renderer.setSelectedStyle(nextActiveRoof.id);
      this.onActiveRoofChanged?.(nextActiveRoof.id);
    } else {
      this.onActiveRoofChanged?.(null);
    }

    this.onUiUpdate?.();
    this.setStatus("V41: toiture supprimee.", "info");
    return true;
  }

  zoomActiveRoof() {
    const roof = this.manager.getActiveRoof();
    const layer = roof ? this.renderer.getLayerByRoofId(roof.id) : null;
    if (!layer?.getBounds || !this.map) {
      return false;
    }

    this.map.fitBounds(layer.getBounds(), { padding: [30, 30] });
    return true;
  }

  toggleLockActiveRoof() {
    const roof = this.manager.getActiveRoof();
    if (!roof) {
      return false;
    }

    const nextLocked = !(roof.locked === true);
    const updated = this.stateStore.updateRoof(roof.id, {
      locked: nextLocked,
      validated: nextLocked ? true : roof.validated
    });

    if (!updated) {
      return false;
    }

    this.renderer.setValidatedStyle(updated.id);
    this.renderer.setSelectedStyle(updated.id);
    this.onUiUpdate?.();
    return true;
  }

  updateToolbarUiTexts() {
    const roof = this.manager.getActiveRoof();
    const roofIdLabel = document.getElementById("layout-roof-id");
    const roofAreaLabel = document.getElementById("floating-roof-area-value");
    const roofStatusLabel = document.getElementById("active-roof-status");
    const validateButton = document.getElementById("validate-roof-button");
    const editButton = document.getElementById("edit-roof-button");
    const deleteButton = document.getElementById("draw-delete-polygon");
    const zoomButton = document.getElementById("roof-zoom-button");
    const unlockButton = document.getElementById("unlock-roof-button");

    if (roofIdLabel) {
      roofIdLabel.textContent = roof ? String(roof.id) : "Aucune toiture";
    }

    if (roofAreaLabel) {
      roofAreaLabel.textContent = roof && roof.area > 0
        ? `${roof.area.toFixed(1)} m2`
        : "-";
    }

    if (roofStatusLabel) {
      const statusText = !roof
        ? "Non dessinee"
        : roof.validated === true
          ? "Validee"
          : this.stateStore.state.editing === true
            ? "Modification"
            : this.stateStore.state.drawing === true
              ? "Dessin en cours"
              : "Non validee";
      roofStatusLabel.textContent = statusText;
    }

    const hasRoof = Boolean(roof);
    if (validateButton) {
      validateButton.disabled = !hasRoof || this.stateStore.state.drawing === true;
    }
    if (editButton) {
      editButton.disabled = !hasRoof || this.stateStore.state.drawing === true;
      editButton.textContent = this.stateStore.state.editing === true ? "Terminer" : "Modifier";
    }
    if (deleteButton) {
      deleteButton.disabled = !hasRoof || this.stateStore.state.drawing === true;
    }
    if (zoomButton) {
      zoomButton.disabled = !hasRoof;
    }
    if (unlockButton) {
      unlockButton.hidden = !hasRoof;
      unlockButton.classList.toggle("is-hidden", !hasRoof);
      unlockButton.textContent = roof?.locked === true ? "Deverrouiller" : "Verrouiller";
      unlockButton.disabled = !hasRoof;
    }
  }

  bindToolbar() {
    if (this.toolbarBound) {
      this.updateToolbarUiTexts();
      return true;
    }

    const drawButton = document.getElementById("draw-roof-button") || document.getElementById("draw-new-roof-button");
    const editButton = document.getElementById("edit-roof-button");
    const validateButton = document.getElementById("validate-roof-button");
    const deleteButton = document.getElementById("draw-delete-polygon");
    const zoomButton = document.getElementById("roof-zoom-button") || document.getElementById("zoom-to-roof-button");
    const lockButton = document.getElementById("unlock-roof-button");

    if (drawButton && drawButton.dataset.roofV41Bound !== "1") {
      drawButton.dataset.roofV41Bound = "1";
      drawButton.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.startDrawing();
      });
    }

    if (editButton && editButton.dataset.roofV41Bound !== "1") {
      editButton.dataset.roofV41Bound = "1";
      editButton.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.toggleEditActiveRoof();
      });
    }

    if (validateButton && validateButton.dataset.roofV41Bound !== "1") {
      validateButton.dataset.roofV41Bound = "1";
      validateButton.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.validateActiveRoof();
      });
    }

    if (deleteButton && deleteButton.dataset.roofV41Bound !== "1") {
      deleteButton.dataset.roofV41Bound = "1";
      deleteButton.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.deleteActiveRoof();
      });
    }

    if (zoomButton && zoomButton.dataset.roofV41Bound !== "1") {
      zoomButton.dataset.roofV41Bound = "1";
      zoomButton.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.zoomActiveRoof();
      });
    }

    if (lockButton && lockButton.dataset.roofV41Bound !== "1") {
      lockButton.dataset.roofV41Bound = "1";
      lockButton.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.toggleLockActiveRoof();
      });
    }

    this.toolbarBound = true;
    this.updateToolbarUiTexts();
    return true;
  }

  exportState() {
    return this.manager.serialize();
  }

  importState(payload) {
    this.manager.deserialize(payload);
    this.renderer.renderAll();
    const activeRoof = this.manager.getActiveRoof();
    if (activeRoof) {
      this.renderer.setSelectedStyle(activeRoof.id);
      this.onActiveRoofChanged?.(activeRoof.id);
    } else {
      this.onActiveRoofChanged?.(null);
    }
    this.onUiUpdate?.();
    return true;
  }
}

export { DRAW_CREATED_EVENT };
