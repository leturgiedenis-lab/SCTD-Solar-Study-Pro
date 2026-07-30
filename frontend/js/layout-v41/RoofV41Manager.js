function toFiniteNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

const MIN_ORIENTATION_SEGMENT_METERS = 0.05;

function normalizeOrientationDegreesV41(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return null;
  }
  return ((numeric % 360) + 360) % 360;
}

function calculateBearingV41(start, end) {
  if (!start || !end) {
    return null;
  }

  const lat1 = (start.lat * Math.PI) / 180;
  const lat2 = (end.lat * Math.PI) / 180;
  const deltaLng = ((end.lng - start.lng) * Math.PI) / 180;

  const y = Math.sin(deltaLng) * Math.cos(lat2);
  const x =
    (Math.cos(lat1) * Math.sin(lat2))
    - (Math.sin(lat1) * Math.cos(lat2) * Math.cos(deltaLng));

  const bearing = (Math.atan2(y, x) * 180) / Math.PI;
  return normalizeOrientationDegreesV41(bearing);
}

function calculateRoofOrientationFromSecondSegmentV41(roofPoints) {
  if (!Array.isArray(roofPoints) || roofPoints.length < 3) {
    return null;
  }

  const secondPoint = toLatLngPoint(roofPoints[1]);
  const thirdPoint = toLatLngPoint(roofPoints[2]);
  if (!secondPoint || !thirdPoint) {
    return null;
  }

  const segmentLengthMeters = haversineMeters(secondPoint, thirdPoint);
  if (!Number.isFinite(segmentLengthMeters) || segmentLengthMeters < MIN_ORIENTATION_SEGMENT_METERS) {
    return null;
  }

  const rawBearing = calculateBearingV41(secondPoint, thirdPoint);
  if (!Number.isFinite(rawBearing)) {
    return null;
  }

  const finalOrientation = normalizeOrientationDegreesV41(rawBearing + 180);
  if (!Number.isFinite(finalOrientation)) {
    return null;
  }

  return {
    rawBearing: normalizeOrientationDegreesV41(rawBearing),
    finalOrientation,
    sourceSegment: {
      startIndex: 1,
      endIndex: 2
    },
    inversionApplied: 180
  };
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

function closeRing(pointsLatLng) {
  if (!Array.isArray(pointsLatLng) || pointsLatLng.length < 2) {
    return Array.isArray(pointsLatLng) ? [...pointsLatLng] : [];
  }

  const ring = [...pointsLatLng];
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first.lat !== last.lat || first.lng !== last.lng) {
    ring.push({ lat: first.lat, lng: first.lng });
  }

  return ring;
}

function haversineMeters(a, b) {
  const toRad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toRad;
  const dLng = (b.lng - a.lng) * toRad;
  const lat1 = a.lat * toRad;
  const lat2 = b.lat * toRad;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function computePerimeter(pointsLatLng) {
  const ring = closeRing(pointsLatLng);
  if (ring.length < 4) {
    return 0;
  }

  let perimeter = 0;
  for (let index = 1; index < ring.length; index += 1) {
    perimeter += haversineMeters(ring[index - 1], ring[index]);
  }

  return perimeter;
}

function latLngToMeters(point, originLat) {
  const earthRadius = 6378137;
  const x = (point.lng * Math.PI / 180) * earthRadius * Math.cos(originLat * Math.PI / 180);
  const y = (point.lat * Math.PI / 180) * earthRadius;
  return { x, y };
}

function computeArea(pointsLatLng) {
  const ring = closeRing(pointsLatLng);
  if (ring.length < 4) {
    return 0;
  }

  const originLat = ring.reduce((sum, point) => sum + point.lat, 0) / ring.length;
  const planar = ring.map((point) => latLngToMeters(point, originLat));

  let doubleArea = 0;
  for (let index = 0; index < planar.length - 1; index += 1) {
    const current = planar[index];
    const next = planar[index + 1];
    doubleArea += current.x * next.y - next.x * current.y;
  }

  return Math.abs(doubleArea) / 2;
}

export class RoofV41Manager {
  constructor(stateStore) {
    this.stateStore = stateStore;
    this.nextIdCounter = 1;
  }

  setNextIdFromState() {
    const roofs = this.stateStore?.state?.roofs || [];
    const numericSuffixes = roofs
      .map((roof) => Number(String(roof.id).replace(/^roof-v41-/, "")))
      .filter((value) => Number.isFinite(value));

    const maxValue = numericSuffixes.length ? Math.max(...numericSuffixes) : 0;
    this.nextIdCounter = Math.max(this.nextIdCounter, maxValue + 1);
  }

  buildRoofPayload(pointsLatLng, overrides = {}) {
    const normalizedPoints = flattenPoints(pointsLatLng);
    const area = computeArea(normalizedPoints);
    const perimeter = computePerimeter(normalizedPoints);
    const computedOrientation = calculateRoofOrientationFromSecondSegmentV41(normalizedPoints);

    const hasIncomingAzimuth = Number.isFinite(Number(overrides.azimuthDeg));
    const resolvedAzimuth = computedOrientation
      ? computedOrientation.finalOrientation
      : (hasIncomingAzimuth ? normalizeOrientationDegreesV41(overrides.azimuthDeg) : null);

    const orientationMethod = computedOrientation
      ? "second-segment-plus-180-v41"
      : (typeof overrides.orientationMethod === "string" ? overrides.orientationMethod : null);

    const orientationSegmentSource = computedOrientation
      ? {
          method: "second-drawn-segment-plus-180",
          segmentStartIndex: 1,
          segmentEndIndex: 2,
          rawBearing: computedOrientation.rawBearing,
          inversion: 180,
          calculatedAt: new Date().toISOString()
        }
      : (overrides.orientationSegmentSource && typeof overrides.orientationSegmentSource === "object"
        ? { ...overrides.orientationSegmentSource }
        : null);

    return {
      id: overrides.id || `roof-v41-${this.nextIdCounter}`,
      pointsLatLng: normalizedPoints,
      validated: overrides.validated === true,
      locked: overrides.locked === true,
      slopePercent: toFiniteNumber(overrides.slopePercent, 30),
      azimuthDeg: resolvedAzimuth,
      orientationMethod,
      orientationSegmentSource,
      area,
      perimeter,
      panels: Array.isArray(overrides.panels) ? [...overrides.panels] : []
    };
  }

  addRoof(pointsLatLng, overrides = {}) {
    const payload = this.buildRoofPayload(pointsLatLng, overrides);
    if (payload.pointsLatLng.length < 3 || payload.area <= 0 || payload.perimeter <= 0) {
      return null;
    }

    const added = this.stateStore.addRoof(payload);
    if (!added) {
      return null;
    }

    this.nextIdCounter += 1;
    return added;
  }

  createRoof(pointsLatLng, overrides = {}) {
    return this.addRoof(pointsLatLng, overrides);
  }

  getRoofById(roofId) {
    return this.stateStore.getRoofById(roofId);
  }

  getActiveRoof() {
    return this.stateStore.getActiveRoof();
  }

  setActiveRoof(roofId) {
    return this.stateStore.setActiveRoof(roofId);
  }

  updateRoofPoints(roofId, pointsLatLng) {
    const normalizedPoints = flattenPoints(pointsLatLng);
    if (normalizedPoints.length < 3) {
      return null;
    }

    const area = computeArea(normalizedPoints);
    const perimeter = computePerimeter(normalizedPoints);
    const computedOrientation = calculateRoofOrientationFromSecondSegmentV41(normalizedPoints);

    if (!(area > 0) || !(perimeter > 0)) {
      return null;
    }

    return this.stateStore.updateRoof(roofId, {
      pointsLatLng: normalizedPoints,
      area,
      perimeter,
      azimuthDeg: computedOrientation?.finalOrientation ?? null,
      orientationMethod: "second-segment-plus-180-v41",
      orientationSegmentSource: computedOrientation
        ? {
            method: "second-drawn-segment-plus-180",
            segmentStartIndex: 1,
            segmentEndIndex: 2,
            rawBearing: computedOrientation.rawBearing,
            inversion: 180,
            calculatedAt: new Date().toISOString()
          }
        : null,
      validated: false,
      locked: false
    });
  }

  recalculateRoofMetrics(roofId) {
    const roof = this.stateStore.getRoofById(roofId);
    if (!roof) {
      return null;
    }

    const computedOrientation = calculateRoofOrientationFromSecondSegmentV41(roof.pointsLatLng);

    return this.stateStore.updateRoof(roofId, {
      area: computeArea(roof.pointsLatLng),
      perimeter: computePerimeter(roof.pointsLatLng),
      azimuthDeg: computedOrientation?.finalOrientation ?? null,
      orientationMethod: "second-segment-plus-180-v41",
      orientationSegmentSource: computedOrientation
        ? {
            method: "second-drawn-segment-plus-180",
            segmentStartIndex: 1,
            segmentEndIndex: 2,
            rawBearing: computedOrientation.rawBearing,
            inversion: 180,
            calculatedAt: new Date().toISOString()
          }
        : null
    });
  }

  validateRoof(roofId) {
    const roof = this.recalculateRoofMetrics(roofId);
    if (!roof) {
      return null;
    }

    return this.stateStore.validateRoof(roofId);
  }

  setRoofLocked(roofId, locked) {
    return this.stateStore.updateRoof(roofId, {
      locked: locked === true
    });
  }

  deleteRoof(roofId) {
    return this.stateStore.deleteRoof(roofId);
  }

  clearRoofs() {
    this.stateStore.clearRoofs();
  }

  serialize() {
    return this.stateStore.serialize();
  }

  deserialize(payload = {}) {
    const state = this.stateStore.deserialize(payload);

    (state?.roofs || []).forEach((roof) => {
      if (Number.isFinite(Number(roof?.azimuthDeg))) {
        return;
      }

      const computedOrientation = calculateRoofOrientationFromSecondSegmentV41(roof?.pointsLatLng || []);
      if (!computedOrientation) {
        return;
      }

      this.stateStore.updateRoof(roof.id, {
        azimuthDeg: computedOrientation.finalOrientation,
        orientationMethod: "second-segment-plus-180-v41",
        orientationSegmentSource: {
          method: "second-drawn-segment-plus-180",
          segmentStartIndex: 1,
          segmentEndIndex: 2,
          rawBearing: computedOrientation.rawBearing,
          inversion: 180,
          calculatedAt: new Date().toISOString()
        }
      });
    });

    this.setNextIdFromState();
    return state;
  }
}
