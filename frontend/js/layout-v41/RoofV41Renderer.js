const DRAW_STYLE = {
  color: "#064e3b",
  weight: 3,
  opacity: 1,
  fillColor: "#16a34a",
  fillOpacity: 0.28
};

const VALIDATED_STYLE = {
  color: "#166534",
  weight: 2,
  opacity: 0.95,
  fillColor: "#22c55e",
  fillOpacity: 0.16
};

export class RoofV41Renderer {
  constructor({ map, stateStore, onRoofClick } = {}) {
    this.map = map || null;
    this.stateStore = stateStore || null;
    this.onRoofClick = typeof onRoofClick === "function" ? onRoofClick : null;
    this.roofV41LayerGroup = null;
    this.roofV41LayersById = new Map();
  }

  setMap(map) {
    this.map = map || null;
    if (!this.map) {
      this.clear();
      this.roofV41LayerGroup = null;
      return;
    }

    this.ensureLayerGroup();
  }

  ensureLayerGroup() {
    if (!this.map || !window?.L) {
      return null;
    }

    if (!this.roofV41LayerGroup) {
      this.roofV41LayerGroup = window.L.layerGroup().addTo(this.map);
    } else if (!this.map.hasLayer(this.roofV41LayerGroup)) {
      this.roofV41LayerGroup.addTo(this.map);
    }

    return this.roofV41LayerGroup;
  }

  getStyleForRoof(roof, selectedRoofId) {
    const isSelected = String(roof.id) === String(selectedRoofId);
    const isValidated = roof.validated === true || roof.locked === true;

    if (isValidated) {
      return { ...VALIDATED_STYLE };
    }

    if (isSelected) {
      return { ...DRAW_STYLE };
    }

    return { ...DRAW_STYLE };
  }

  renderAll() {
    const group = this.ensureLayerGroup();
    if (!group) {
      return false;
    }

    this.clear();
    const state = this.stateStore?.state;
    if (!state || !Array.isArray(state.roofs)) {
      return true;
    }

    state.roofs.forEach((roof) => {
      this.renderRoof(roof);
    });

    return true;
  }

  renderRoof(roof) {
    const group = this.ensureLayerGroup();
    if (!group || !roof || !Array.isArray(roof.pointsLatLng) || roof.pointsLatLng.length < 3) {
      return null;
    }

    this.removeRoofLayer(roof.id);

    const selectedRoofId = this.stateStore?.state?.activeRoofId ?? null;
    const polygonLayer = window.L.polygon(roof.pointsLatLng, {
      ...this.getStyleForRoof(roof, selectedRoofId),
      interactive: true,
      className: "roof-v41-layer"
    });

    polygonLayer.options.roofId = roof.id;
    polygonLayer.roofId = roof.id;

    polygonLayer.on("click", (event) => {
      if (this.onRoofClick) {
        this.onRoofClick({
          roofId: roof.id,
          layer: polygonLayer,
          event
        });
      }
    });

    polygonLayer.addTo(group);
    this.roofV41LayersById.set(String(roof.id), polygonLayer);

    const existsInGroup = group.hasLayer(polygonLayer);
    const existsOnMap = this.map?.hasLayer?.(polygonLayer) === true;
    if (!(existsInGroup && existsOnMap)) {
      this.removeRoofLayer(roof.id);
      return null;
    }

    return polygonLayer;
  }

  removeRoofLayer(roofId) {
    const key = String(roofId);
    const existing = this.roofV41LayersById.get(key);
    if (existing && this.roofV41LayerGroup?.hasLayer(existing)) {
      this.roofV41LayerGroup.removeLayer(existing);
    }
    this.roofV41LayersById.delete(key);
  }

  clear() {
    if (this.roofV41LayerGroup) {
      this.roofV41LayerGroup.clearLayers();
    }
    this.roofV41LayersById.clear();
  }

  setSelectedStyle(roofId) {
    const selectedId = String(roofId);
    const roofs = this.stateStore?.state?.roofs || [];
    roofs.forEach((roof) => {
      const layer = this.roofV41LayersById.get(String(roof.id));
      if (!layer) {
        return;
      }

      layer.setStyle(this.getStyleForRoof(roof, selectedId));
    });
  }

  setValidatedStyle(roofId) {
    const key = String(roofId);
    const roof = this.stateStore?.getRoofById?.(key) || this.stateStore?.state?.roofs?.find((item) => String(item.id) === key);
    const layer = this.roofV41LayersById.get(key);
    if (!roof || !layer) {
      return;
    }

    layer.setStyle(this.getStyleForRoof(roof, this.stateStore?.state?.activeRoofId ?? null));
  }

  getLayerByRoofId(roofId) {
    return this.roofV41LayersById.get(String(roofId)) || null;
  }
}
