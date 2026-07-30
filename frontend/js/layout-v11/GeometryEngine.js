import {
  normalizeRoofPoints,
  createRoofGeometrySignature,
  buildRoofLocalBasis,
  getReferenceEdgeIndex,
  slopePercentToTiltDegrees,
  calculateRoofAzimuthAutomatic,
  toLocalPolygon
} from "./RoofGeometry.js";
import { latLngToWorldMeters } from "./CoordinateSystem.js";

function toNumberOrNull(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export class GeometryEngine {
  normalizeRoofPoints(pointsLatLng) {
    return normalizeRoofPoints(pointsLatLng);
  }

  createRoofSignature(pointsLatLng) {
    return createRoofGeometrySignature(pointsLatLng);
  }

  hasDuplicateRoof(storeState, pointsLatLng) {
    const candidateSignature = this.createRoofSignature(pointsLatLng);
    if (!candidateSignature) {
      return false;
    }

    return (storeState?.roofs || []).some(
      (roof) => this.createRoofSignature(roof?.pointsLatLng) === candidateSignature
    );
  }

  buildRoofGeometry(pointsLatLng, slopePercent = 30, azimuthSource = "automatic") {
    const normalizedPoints = this.normalizeRoofPoints(pointsLatLng);
    if (normalizedPoints.length < 3) {
      return null;
    }

    const anchorLatitude = normalizedPoints[0].lat;
    const pointsWorld = normalizedPoints
      .map((point) => latLngToWorldMeters(point, anchorLatitude))
      .filter(Boolean);

    if (pointsWorld.length < 3) {
      return null;
    }

    const referenceEdgeIndex = getReferenceEdgeIndex(pointsWorld);
    const localBasis = buildRoofLocalBasis(pointsWorld, referenceEdgeIndex);
    const pointsLocal = toLocalPolygon(normalizedPoints, localBasis);

    if (!localBasis || pointsLocal.length < 3) {
      return null;
    }

    const slope = toNumberOrNull(slopePercent) ?? 30;
    const tiltDeg = slopePercentToTiltDegrees(slope);
    const azimuthDeg = azimuthSource === "manual"
      ? null
      : calculateRoofAzimuthAutomatic(normalizedPoints, referenceEdgeIndex);

    return {
      pointsLatLng: normalizedPoints,
      pointsLocal,
      referenceEdgeIndex,
      localBasis,
      slopePercent: slope,
      tiltDeg,
      azimuthDeg,
      azimuthSource: azimuthSource === "manual" ? "manual" : "automatic"
    };
  }
}
