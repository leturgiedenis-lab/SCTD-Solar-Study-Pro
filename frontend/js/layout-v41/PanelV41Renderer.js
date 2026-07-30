const PANEL_DEFAULT_STYLE = Object.freeze({
  color: "#69727d",
  weight: 1,
  opacity: 1,
  fillColor: "#080d12",
  fillOpacity: 0.96,
  lineJoin: "round",
  lineCap: "round",
  interactive: true
});

const PANEL_SELECTED_STYLE = Object.freeze({
  color: "#00a8ff",
  weight: 3,
  opacity: 1,
  fillColor: "#101820",
  fillOpacity: 1,
  lineJoin: "round",
  lineCap: "round",
  interactive: true
});

const PANEL_LOCKED_STYLE = Object.freeze({
  color: "#4b5563",
  weight: 1,
  opacity: 1,
  fillColor: "#0f1720",
  fillOpacity: 0.9,
  lineJoin: "round",
  lineCap: "round",
  interactive: true
});

const PANEL_CELL_LINE_STYLE = Object.freeze({
  pane: "solarPanelsPane",
  color: "#1f2a36",
  weight: 0.7,
  opacity: 0.72,
  interactive: false,
  bubblingMouseEvents: false,
  className: "panel-v41-decoration"
});

function interpolateLatLng(a, b, t) {
  return {
    lat: a.lat + ((b.lat - a.lat) * t),
    lng: a.lng + ((b.lng - a.lng) * t)
  };
}

function resolvePanelRing(corners) {
  if (!Array.isArray(corners) || corners.length < 4) {
    return [];
  }

  if (Array.isArray(corners[0])) {
    return Array.isArray(corners[0][0]) ? corners[0][0] : corners[0];
  }

  return corners;
}

function logPanelV41GeometrySample(panel, corners) {
  console.info("[PANEL_V41_DIAG] renderer sample", {
    id: panel?.id,
    roofId: panel?.roofId,
    center: panel?.center ?? panel?.centerLatLng ?? null,
    angle: panel?.angleDeg ?? panel?.rotation ?? panel?.angle ?? null,
    orientation: panel?.orientation,
    rowIndex: panel?.rowIndex,
    columnIndex: panel?.columnIndex,
    geometry: panel?.geometry ?? panel?.corners ?? panel?.latLngs ?? panel?.polygon ?? corners ?? null
  });
}

export class PanelV41Renderer {
  constructor({ map, roofStateStore, panelManager, onPanelClick, onPanelPointerDown } = {}) {
    this.map = map || null;
    this.roofStateStore = roofStateStore;
    this.panelManager = panelManager;
    this.onPanelClick = typeof onPanelClick === "function" ? onPanelClick : null;
    this.onPanelPointerDown = typeof onPanelPointerDown === "function" ? onPanelPointerDown : null;
    this.panelV41LayerGroup = null;
    this.panelV41LayersById = new Map();
    this.panelV41DecorationsById = new Map();
  }

  setMap(map) {
    this.map = map || null;
    if (!this.map) {
      this.clear();
      this.panelV41LayerGroup = null;
      return;
    }

    this.ensureLayerGroup();
  }

  ensurePanelPane() {
    if (!this.map) {
      return null;
    }

    if (!this.map.getPane("solarPanelsPane")) {
      this.map.createPane("solarPanelsPane");
    }

    const pane = this.map.getPane("solarPanelsPane");
    if (pane) {
      pane.style.zIndex = "650";
      pane.style.pointerEvents = "auto";
    }

    return pane;
  }

  cleanupInvalidPaneRenderer() {
    if (!this.map) {
      return;
    }

    this.ensurePanelPane();
    const paneRenderer = this.map._paneRenderers?.solarPanelsPane || null;
    const rendererContainer = paneRenderer?._container || null;
    if (!rendererContainer) {
      return;
    }

    // Leaflet applique les bons styles sur overlayPane, mais un pane personnalisé
    // peut hériter d'un max-width global qui écrase la largeur à 0.
    rendererContainer.style.maxWidth = "none";
    rendererContainer.style.maxHeight = "none";

    const widthAttr = Number(rendererContainer.getAttribute?.("width") ?? 0);
    const heightAttr = Number(rendererContainer.getAttribute?.("height") ?? 0);
    if (rendererContainer.clientWidth === 0 && Number.isFinite(widthAttr) && widthAttr > 0) {
      rendererContainer.style.width = `${widthAttr}px`;
    }
    if (rendererContainer.clientHeight === 0 && Number.isFinite(heightAttr) && heightAttr > 0) {
      rendererContainer.style.height = `${heightAttr}px`;
    }
  }

  refreshPaneRendererViewport() {
    if (!this.map) {
      return;
    }

    const paneRenderer = this.map._paneRenderers?.solarPanelsPane || null;
    if (!paneRenderer) {
      return;
    }

    const container = paneRenderer._container || null;
    const hasZeroWidth = Boolean(container && container.clientWidth === 0);
    if (!hasZeroWidth) {
      return;
    }

    this.map.invalidateSize({ animate: false, pan: false });
    paneRenderer._update?.();
    paneRenderer._updatePaths?.();
  }

  ensureLayerGroup() {
    if (!this.map || !window?.L) {
      return null;
    }

    this.ensurePanelPane();
    this.cleanupInvalidPaneRenderer();

    if (!this.panelV41LayerGroup) {
      this.panelV41LayerGroup = window.L.layerGroup().addTo(this.map);
    } else if (!this.map.hasLayer(this.panelV41LayerGroup)) {
      this.panelV41LayerGroup.addTo(this.map);
    }

    this.refreshPaneRendererViewport();

    return this.panelV41LayerGroup;
  }

  getLayerByPanelId(panelId) {
    return this.panelV41LayersById.get(String(panelId)) || null;
  }

  setPanelGeometryPreview(updates = []) {
    if (!Array.isArray(updates) || updates.length === 0) {
      return 0;
    }

    let updatedCount = 0;
    updates.forEach((update) => {
      const layer = this.getLayerByPanelId(update?.panelId);
      const corners = Array.isArray(update?.geometry) ? update.geometry : [];
      if (!layer || corners.length < 3) {
        return;
      }

      layer.setLatLngs([corners]);
      this.updatePanelDecorations(update.panelId, corners);
      updatedCount += 1;
    });

    return updatedCount;
  }

  previewPanelGeometriesV41(updates = []) {
    return this.setPanelGeometryPreview(updates);
  }

  clearPanelGeometryPreview() {
    return this.renderAll();
  }

  getPanelStyle(panel) {
    if (panel?.locked === true) {
      return { ...PANEL_LOCKED_STYLE };
    }

    if (panel?.selected === true) {
      return { ...PANEL_SELECTED_STYLE };
    }

    return { ...PANEL_DEFAULT_STYLE };
  }

  buildDecorationLatLngs(corners) {
    const ring = resolvePanelRing(corners);
    if (ring.length < 4) {
      return [];
    }

    const ratios = [0.25, 0.5, 0.75];
    return ratios.map((ratio) => {
      const start = interpolateLatLng(ring[0], ring[3], ratio);
      const end = interpolateLatLng(ring[1], ring[2], ratio);
      return [start, end];
    });
  }

  createPanelDecorations(panelId, corners) {
    const group = this.ensureLayerGroup();
    if (!group) {
      return;
    }

    const lineLatLngs = this.buildDecorationLatLngs(corners);
    if (!lineLatLngs.length) {
      return;
    }

    const lines = lineLatLngs
      .map((segment) => window.L.polyline(segment, PANEL_CELL_LINE_STYLE).addTo(group));
    this.panelV41DecorationsById.set(String(panelId), lines);
  }

  updatePanelDecorations(panelId, corners) {
    const key = String(panelId);
    const lines = this.panelV41DecorationsById.get(key) || [];
    if (!lines.length) {
      this.createPanelDecorations(panelId, corners);
      return;
    }

    const lineLatLngs = this.buildDecorationLatLngs(corners);
    lines.forEach((line, index) => {
      if (!lineLatLngs[index]) {
        return;
      }
      line.setLatLngs(lineLatLngs[index]);
    });
  }

  removePanelDecorations(panelId) {
    const key = String(panelId);
    const lines = this.panelV41DecorationsById.get(key) || [];
    lines.forEach((line) => {
      if (line && this.panelV41LayerGroup?.hasLayer(line)) {
        this.panelV41LayerGroup.removeLayer(line);
      }
    });
    this.panelV41DecorationsById.delete(key);
  }

  renderAll() {
    const group = this.ensureLayerGroup();
    if (!group) {
      return false;
    }

    this.clear();

    const roofs = this.roofStateStore?.state?.roofs || [];
    roofs.forEach((roof) => {
      this.renderPanelsForRoof(roof.id);
    });

    return true;
  }

  renderPanelsForRoof(roofId) {
    console.info("[STEP 10] renderer");
    const roof = this.roofStateStore?.getRoofById?.(roofId) || null;
    if (!roof) {
      return 0;
    }

    const panels = this.panelManager?.getPanelsByRoofId?.(roof.id) || [];
    console.info("[PANEL_V41] renderer entered", {
      rendererInputCount: panels?.length,
      mapReady: Boolean(this.map),
      paneExists: Boolean(this.map?.getPane?.("panelsPane") || this.map?.getPane?.("solarPanelsPane"))
    });

    panels.forEach((panel) => {
      this.renderPanel(panel);
    });

    console.info("[PANEL_V41] leaflet layers created", {
      value: typeof this.panelV41LayerGroup?.getLayers === "function"
        ? this.panelV41LayerGroup.getLayers().length
        : 0
    });

    return panels.length;
  }

  renderPanel(panel) {
    const group = this.ensureLayerGroup();
    if (!group || !panel) {
      return null;
    }

    const corners = this.panelManager.getPanelCornersLatLng(panel, this.map);
    if (!Array.isArray(corners) || corners.length < 3) {
      return null;
    }

    logPanelV41GeometrySample(panel, corners);

    this.removePanelLayer(panel.id);

    const layer = window.L.polygon(corners, {
      ...this.getPanelStyle(panel),
      pane: "solarPanelsPane",
      className: "panel-v41-layer",
      interactive: true,
      bubblingMouseEvents: false
    });

    layer.options.panelId = panel.id;
    layer.options.roofId = panel.roofId;
    layer.panelId = panel.id;
    layer.roofId = panel.roofId;

    layer.addTo(group);
    this.panelV41LayersById.set(String(panel.id), layer);
    this.bindPanelLayerEventsV41(layer, panel);
    this.createPanelDecorations(panel.id, corners);

    console.log("[PANEL_V41] layer", {
      panelId: panel.id,
      roofId: panel.roofId,
      latlngs: layer.getLatLngs?.(),
      onMap: Boolean(this.map?.hasLayer?.(layer))
    });

    return layer;
  }

  bindPanelLayerEventsV41(layer, panel) {
    if (!layer || !panel) {
      return;
    }

    layer.off("click");
    layer.on("click", (event) => {
      if (event?.originalEvent) {
        window.L?.DomEvent?.stopPropagation?.(event.originalEvent);
      }
      this.onPanelClick?.({ panelId: panel.id, roofId: panel.roofId, event });
    });

    const element = layer.getElement?.();
    if (!element) {
      return;
    }

    element.style.pointerEvents = "auto";
    element.style.touchAction = "none";

    const pointerHandler = (nativeEvent) => {
      nativeEvent.preventDefault();
      nativeEvent.stopPropagation();
      nativeEvent.stopImmediatePropagation();
      this.onPanelPointerDown?.({
        panelId: panel.id,
        roofId: panel.roofId,
        event: {
          originalEvent: nativeEvent,
          latlng: this.map?.mouseEventToLatLng?.(nativeEvent) || null
        }
      });
    };

    if (element.__panelV41PointerHandler) {
      element.removeEventListener("pointerdown", element.__panelV41PointerHandler, true);
    }

    element.__panelV41PointerHandler = pointerHandler;
    element.addEventListener("pointerdown", pointerHandler, {
      capture: true,
      passive: false
    });
  }

  updatePanelLayer(panel) {
    const layer = this.getLayerByPanelId(panel?.id);
    if (!layer) {
      return this.renderPanel(panel);
    }

    const corners = this.panelManager.getPanelCornersLatLng(panel, this.map);
    if (!Array.isArray(corners) || corners.length < 3) {
      return null;
    }

    logPanelV41GeometrySample(panel, corners);

    layer.setLatLngs([corners]);
    layer.setStyle(this.getPanelStyle(panel));
    this.updatePanelDecorations(panel.id, corners);
    return layer;
  }

  removePanelLayer(panelId) {
    const key = String(panelId);
    const layer = this.panelV41LayersById.get(key);
    if (layer && this.panelV41LayerGroup?.hasLayer(layer)) {
      this.panelV41LayerGroup.removeLayer(layer);
    }
    this.panelV41LayersById.delete(key);
    this.removePanelDecorations(key);
  }

  clear() {
    if (this.panelV41LayerGroup) {
      this.panelV41LayerGroup.clearLayers();
    }
    this.panelV41LayersById.clear();
    this.panelV41DecorationsById.clear();
  }

  applySelectedStyle(panelId) {
    const panel = this.panelManager.getPanelById(panelId);
    const layer = this.getLayerByPanelId(panelId);
    if (!panel || !layer) {
      return;
    }

    layer.setStyle(this.getPanelStyle(panel));
  }

  applyLockedStyle(panelId) {
    const panel = this.panelManager.getPanelById(panelId);
    const layer = this.getLayerByPanelId(panelId);
    if (!panel || !layer) {
      return;
    }

    layer.setStyle(this.getPanelStyle(panel));
  }
}
