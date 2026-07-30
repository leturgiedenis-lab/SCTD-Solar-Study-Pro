export const DEFAULT_ROOF_SLOPE_PERCENT = 30;

export function createLayoutV11State() {
  return {
    version: 11,
    mode: "selection",
    activeRoofId: null,
    selectedPanelIds: new Set(),
    roofs: [],
    processedLayerIds: new Set(),
    drawing: {
      active: false,
      type: null,
      drawer: null,
      processingCreatedLayer: false,
      points: [],
      currentLayerToken: null
    },
    drag: null,
    capture: {
      dataUrl: null,
      stale: true
    }
  };
}

function createRoofSignature(pointsLatLng) {
  return (pointsLatLng || [])
    .map((point) => {
      const lat = Number(point?.lat);
      const lng = Number(point?.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return null;
      }
      return `${lat.toFixed(7)},${lng.toFixed(7)}`;
    })
    .filter(Boolean)
    .join("|");
}

export class LayoutStore {
  constructor(initialState = null) {
    this.state = initialState || createLayoutV11State();
  }

  getState() {
    return this.state;
  }

  setMode(mode) {
    this.state.mode = typeof mode === "string" && mode
      ? mode
      : "selection";
    return this.state.mode;
  }

  setActiveRoofId(roofId) {
    this.state.activeRoofId = roofId == null
      ? null
      : String(roofId);
    return this.state.activeRoofId;
  }

  setSelectedPanelIds(panelIds) {
    this.state.selectedPanelIds = new Set((panelIds || []).map(String));
    return this.state.selectedPanelIds;
  }

  getActiveRoof() {
    return (this.state.roofs || []).find((roof) => String(roof?.id) === String(this.state.activeRoofId)) || null;
  }

  canInsertRoof(pointsLatLng) {
    const signature = createRoofSignature(pointsLatLng);
    if (!signature) {
      return false;
    }

    return !(this.state.roofs || []).some(
      (roof) => createRoofSignature(roof?.pointsLatLng) === signature
    );
  }

  replaceRoofs(roofs) {
    const uniqueById = new Map();
    const uniqueByGeometry = new Set();

    (roofs || []).forEach((roof) => {
      if (!roof?.id) {
        return;
      }

      const id = String(roof.id);
      const signature = createRoofSignature(roof.pointsLatLng);
      if (!signature || uniqueByGeometry.has(signature)) {
        return;
      }

      uniqueById.set(id, roof);
      uniqueByGeometry.add(signature);
    });

    this.state.roofs = [...uniqueById.values()];

    if (!this.state.roofs.some((roof) => String(roof.id) === String(this.state.activeRoofId))) {
      this.state.activeRoofId = this.state.roofs[0]?.id ?? null;
    }

    return this.state.roofs;
  }
}
