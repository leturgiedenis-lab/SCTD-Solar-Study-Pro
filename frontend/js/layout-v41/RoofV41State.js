const DEFAULT_LAYOUT_V41_STATE = {
  roofs: [],
  activeRoofId: null,
  drawing: false,
  editing: false
};

function toFiniteNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toNullableFiniteNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function toLatLngPoint(point) {
  if (!point) {
    return null;
  }

  if (Array.isArray(point) && point.length >= 2) {
    const lat = Number(point[0]);
    const lng = Number(point[1]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      return { lat, lng };
    }
    return null;
  }

  const lat = Number(point.lat);
  const lng = Number(point.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }

  return { lat, lng };
}

function flattenPoints(input, output = []) {
  if (!input) {
    return output;
  }

  if (Array.isArray(input)) {
    if (input.length >= 2 && Number.isFinite(Number(input[0])) && Number.isFinite(Number(input[1]))) {
      const asPoint = toLatLngPoint(input);
      if (asPoint) {
        output.push(asPoint);
      }
      return output;
    }

    input.forEach((entry) => flattenPoints(entry, output));
    return output;
  }

  const asPoint = toLatLngPoint(input);
  if (asPoint) {
    output.push(asPoint);
  }

  return output;
}

function createGeometrySignature(pointsLatLng) {
  return flattenPoints(pointsLatLng)
    .map((point) => `${point.lat.toFixed(7)}:${point.lng.toFixed(7)}`)
    .join("|");
}

function normalizePanelLatLngs(latLngs) {
  const points = flattenPoints(latLngs);
  return points.length >= 3
    ? points.map((point) => ({ lat: point.lat, lng: point.lng }))
    : null;
}

function normalizePanelShape(panel, roofId) {
  const latLng = panel?.latLng && Number.isFinite(Number(panel.latLng.lat)) && Number.isFinite(Number(panel.latLng.lng))
    ? { lat: Number(panel.latLng.lat), lng: Number(panel.latLng.lng) }
    : null;

  const orientation = String(panel?.orientation).toLowerCase() === "landscape" ? "landscape" : "portrait";

  return {
    id: String(panel?.id ?? ""),
    roofId: String(panel?.roofId ?? roofId ?? ""),
    latLng,
    latLngs: normalizePanelLatLngs(panel?.latLngs ?? panel?.geometry ?? panel?.polygon ?? null),
    widthMeters: toFiniteNumber(panel?.widthMeters, orientation === "landscape" ? 2.278 : 1.134),
    heightMeters: toFiniteNumber(panel?.heightMeters, orientation === "landscape" ? 1.134 : 2.278),
    orientation,
    rotationDeg: toFiniteNumber(panel?.rotationDeg, 0),
    physicalLengthMeters: toFiniteNumber(panel?.physicalLengthMeters, panel?.heightMeters),
    physicalWidthMeters: toFiniteNumber(panel?.physicalWidthMeters, panel?.widthMeters),
    projectedWidthMeters: toFiniteNumber(panel?.projectedWidthMeters, panel?.widthMeters),
    projectedHeightMeters: toFiniteNumber(panel?.projectedHeightMeters, panel?.heightMeters),
    slopePercent: toFiniteNumber(panel?.slopePercent, 0),
    slopeAngleDeg: toFiniteNumber(panel?.slopeAngleDeg, 0),
    // Migration: slopeDegrees est la source officielle V41 ; fallback sur slopeAngleDeg puis slopePercent.
    slopeDegrees: Number.isFinite(Number(panel?.slopeDegrees))
      ? Math.max(0, Math.min(89.9, Number(panel.slopeDegrees)))
      : (Number.isFinite(Number(panel?.slopeAngleDeg))
        ? Math.max(0, Math.min(89.9, Number(panel.slopeAngleDeg)))
        : 0),
    locked: panel?.locked === true,
    selected: panel?.selected === true
  };
}

function normalizeRoofShape(roof) {
  const normalizedPoints = flattenPoints(roof?.pointsLatLng);
  const normalizedRoofId = String(roof?.id ?? "");
  const normalizedPanels = Array.isArray(roof?.panels)
    ? roof.panels
      .map((panel) => normalizePanelShape(panel, normalizedRoofId))
      .filter((panel) => panel.id && panel.roofId && panel.latLng)
    : [];

  return {
    id: normalizedRoofId,
    pointsLatLng: normalizedPoints,
    validated: roof?.validated === true,
    locked: roof?.locked === true,
    slopePercent: toFiniteNumber(roof?.slopePercent, 0),
    // slopeDegrees : source de vérité V41. Migration depuis slopePercent si absent.
    slopeDegrees: Number.isFinite(Number(roof?.slopeDegrees))
      ? Math.max(0, Math.min(89.9, Number(roof.slopeDegrees)))
      : 30,
    azimuthDeg: toNullableFiniteNumber(roof?.azimuthDeg),
    // Mode explicite persiste : "manual" ne doit jamais etre ecrase par le recalcul auto V41.
    orientationSource: roof?.orientationSource === "manual" ? "manual" : "auto",
    orientationMethod: typeof roof?.orientationMethod === "string" ? roof.orientationMethod : null,
    orientationSegmentSource: roof?.orientationSegmentSource && typeof roof.orientationSegmentSource === "object"
      ? {
          method: roof.orientationSegmentSource.method || null,
          segmentStartIndex: Number(roof.orientationSegmentSource.segmentStartIndex),
          segmentEndIndex: Number(roof.orientationSegmentSource.segmentEndIndex),
          rawBearing: toNullableFiniteNumber(roof.orientationSegmentSource.rawBearing),
          inversion: toNullableFiniteNumber(roof.orientationSegmentSource.inversion),
          calculatedAt: roof.orientationSegmentSource.calculatedAt || null
        }
      : null,
    area: toFiniteNumber(roof?.area, 0),
    perimeter: toFiniteNumber(roof?.perimeter, 0),
    panels: normalizedPanels
  };
}

export class RoofV41State {
  constructor(initialState = {}) {
    this.state = {
      ...DEFAULT_LAYOUT_V41_STATE,
      ...initialState,
      roofs: []
    };

    if (Array.isArray(initialState?.roofs)) {
      this.deserialize({
        roofs: initialState.roofs,
        activeRoofId: initialState.activeRoofId,
        drawing: initialState.drawing,
        editing: initialState.editing
      });
    }
  }

  addRoof(roof) {
    const normalizedRoof = normalizeRoofShape(roof);
    if (!normalizedRoof.id || normalizedRoof.pointsLatLng.length < 3) {
      return null;
    }

    const duplicateId = this.state.roofs.some((candidate) => String(candidate.id) === String(normalizedRoof.id));
    if (duplicateId) {
      return null;
    }

    const newSignature = createGeometrySignature(normalizedRoof.pointsLatLng);
    const duplicateGeometry = this.state.roofs.some((candidate) => (
      createGeometrySignature(candidate.pointsLatLng) === newSignature
    ));

    if (duplicateGeometry) {
      return null;
    }

    this.state.roofs.push(normalizedRoof);
    return normalizedRoof;
  }

  getRoofById(roofId) {
    return this.state.roofs.find((roof) => String(roof.id) === String(roofId)) || null;
  }

  getActiveRoof() {
    if (!this.state.activeRoofId) {
      return null;
    }
    return this.getRoofById(this.state.activeRoofId);
  }

  setActiveRoof(roofId) {
    if (roofId == null) {
      this.state.activeRoofId = null;
      return null;
    }

    const roof = this.getRoofById(roofId);
    this.state.activeRoofId = roof ? roof.id : null;
    return roof;
  }

  updateRoof(roofId, patch = {}) {
    const roof = this.getRoofById(roofId);
    if (!roof) {
      return null;
    }

    if (Object.prototype.hasOwnProperty.call(patch, "pointsLatLng")) {
      roof.pointsLatLng = flattenPoints(patch.pointsLatLng);
    }

    if (Object.prototype.hasOwnProperty.call(patch, "validated")) {
      roof.validated = patch.validated === true;
    }

    if (Object.prototype.hasOwnProperty.call(patch, "locked")) {
      roof.locked = patch.locked === true;
    }

    if (Object.prototype.hasOwnProperty.call(patch, "slopePercent")) {
      roof.slopePercent = toFiniteNumber(patch.slopePercent, roof.slopePercent);
    }

    if (Object.prototype.hasOwnProperty.call(patch, "azimuthDeg")) {
      roof.azimuthDeg = toNullableFiniteNumber(patch.azimuthDeg);
    }

    if (Object.prototype.hasOwnProperty.call(patch, "orientationMethod")) {
      roof.orientationMethod = typeof patch.orientationMethod === "string"
        ? patch.orientationMethod
        : null;
    }

    if (Object.prototype.hasOwnProperty.call(patch, "orientationSegmentSource")) {
      roof.orientationSegmentSource = patch.orientationSegmentSource && typeof patch.orientationSegmentSource === "object"
        ? {
            method: patch.orientationSegmentSource.method || null,
            segmentStartIndex: Number(patch.orientationSegmentSource.segmentStartIndex),
            segmentEndIndex: Number(patch.orientationSegmentSource.segmentEndIndex),
            rawBearing: toNullableFiniteNumber(patch.orientationSegmentSource.rawBearing),
            inversion: toNullableFiniteNumber(patch.orientationSegmentSource.inversion),
            calculatedAt: patch.orientationSegmentSource.calculatedAt || null
          }
        : null;
    }

    if (Object.prototype.hasOwnProperty.call(patch, "area")) {
      roof.area = toFiniteNumber(patch.area, roof.area);
    }

    if (Object.prototype.hasOwnProperty.call(patch, "perimeter")) {
      roof.perimeter = toFiniteNumber(patch.perimeter, roof.perimeter);
    }

    if (Object.prototype.hasOwnProperty.call(patch, "panels")) {
      roof.panels = Array.isArray(patch.panels) ? [...patch.panels] : [];
    }

    return roof;
  }

  validateRoof(roofId) {
    return this.updateRoof(roofId, {
      validated: true,
      locked: true
    });
  }

  deleteRoof(roofId) {
    const index = this.state.roofs.findIndex((roof) => String(roof.id) === String(roofId));
    if (index < 0) {
      return false;
    }

    this.state.roofs.splice(index, 1);
    if (String(this.state.activeRoofId) === String(roofId)) {
      this.state.activeRoofId = this.state.roofs[0]?.id ?? null;
    }

    return true;
  }

  clearRoofs() {
    this.state.roofs = [];
    this.state.activeRoofId = null;
  }

  serialize() {
    return {
      roofs: this.state.roofs.map((roof) => ({
        id: roof.id,
        pointsLatLng: roof.pointsLatLng.map((point) => ({ lat: point.lat, lng: point.lng })),
        validated: roof.validated === true,
        locked: roof.locked === true,
        slopePercent: toFiniteNumber(roof.slopePercent, 0),
        azimuthDeg: toNullableFiniteNumber(roof.azimuthDeg),
        orientationSource: roof.orientationSource === "manual" ? "manual" : "auto",
        orientationMethod: typeof roof.orientationMethod === "string" ? roof.orientationMethod : null,
        orientationSegmentSource: roof.orientationSegmentSource && typeof roof.orientationSegmentSource === "object"
          ? {
              method: roof.orientationSegmentSource.method || null,
              segmentStartIndex: Number(roof.orientationSegmentSource.segmentStartIndex),
              segmentEndIndex: Number(roof.orientationSegmentSource.segmentEndIndex),
              rawBearing: toNullableFiniteNumber(roof.orientationSegmentSource.rawBearing),
              inversion: toNullableFiniteNumber(roof.orientationSegmentSource.inversion),
              calculatedAt: roof.orientationSegmentSource.calculatedAt || null
            }
          : null,
        area: toFiniteNumber(roof.area, 0),
        perimeter: toFiniteNumber(roof.perimeter, 0),
        panels: Array.isArray(roof.panels)
          ? roof.panels.map((panel) => ({
              id: panel.id,
              roofId: panel.roofId,
              latLng: panel.latLng ? { lat: panel.latLng.lat, lng: panel.latLng.lng } : null,
              latLngs: normalizePanelLatLngs(panel.latLngs),
              widthMeters: toFiniteNumber(panel.widthMeters, 0),
              heightMeters: toFiniteNumber(panel.heightMeters, 0),
              orientation: panel.orientation === "landscape" ? "landscape" : "portrait",
              rotationDeg: toFiniteNumber(panel.rotationDeg, 0),
              physicalLengthMeters: toFiniteNumber(panel.physicalLengthMeters, panel.heightMeters),
              physicalWidthMeters: toFiniteNumber(panel.physicalWidthMeters, panel.widthMeters),
              projectedWidthMeters: toFiniteNumber(panel.projectedWidthMeters, panel.widthMeters),
              projectedHeightMeters: toFiniteNumber(panel.projectedHeightMeters, panel.heightMeters),
              slopePercent: toFiniteNumber(panel.slopePercent, 0),
              slopeAngleDeg: toFiniteNumber(panel.slopeAngleDeg, 0),
              locked: panel.locked === true,
              selected: panel.selected === true
            }))
          : []
      })),
      activeRoofId: this.state.activeRoofId,
      drawing: this.state.drawing === true,
      editing: this.state.editing === true
    };
  }

  deserialize(payload = {}) {
    const nextRoofs = [];

    if (Array.isArray(payload.roofs)) {
      payload.roofs.forEach((roof) => {
        const normalized = normalizeRoofShape(roof);
        if (!normalized.id || normalized.pointsLatLng.length < 3) {
          return;
        }

        const signature = createGeometrySignature(normalized.pointsLatLng);
        const duplicate = nextRoofs.some((candidate) => createGeometrySignature(candidate.pointsLatLng) === signature);
        if (duplicate) {
          return;
        }

        nextRoofs.push(normalized);
      });
    }

    this.state.roofs = nextRoofs;
    this.state.activeRoofId = nextRoofs.some((roof) => String(roof.id) === String(payload.activeRoofId))
      ? payload.activeRoofId
      : (nextRoofs[0]?.id ?? null);
    this.state.drawing = payload.drawing === true;
    this.state.editing = payload.editing === true;

    return this.state;
  }
}

export function createLayoutV41State(initialState = {}) {
  return new RoofV41State(initialState);
}
