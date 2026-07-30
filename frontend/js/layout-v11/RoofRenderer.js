function normalizeLatLngPoints(input) {
  if (!Array.isArray(input)) {
    return [];
  }

  const ring = Array.isArray(input[0]) ? input[0] : input;
  return ring
    .map((point) => ({
      lat: Number(point?.lat),
      lng: Number(point?.lng)
    }))
    .filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lng));
}

function extractRoofPoints(roof) {
  return normalizeLatLngPoints(roof?.pointsLatLng || roof?.points || []);
}

function computeRoofAreaSquareMeters(points) {
  if (!Array.isArray(points) || points.length < 3) {
    return 0;
  }

  const earthRadius = 6378137;
  const originLat = Number(points[0].lat);
  const cosOrigin = Math.cos((originLat * Math.PI) / 180);
  const projected = points.map((point) => ({
    x: (Number(point.lng) * Math.PI / 180) * earthRadius * cosOrigin,
    y: (Number(point.lat) * Math.PI / 180) * earthRadius
  }));

  let twiceArea = 0;
  for (let index = 0; index < projected.length; index += 1) {
    const current = projected[index];
    const next = projected[(index + 1) % projected.length];
    twiceArea += (current.x * next.y) - (next.x * current.y);
  }

  return Math.abs(twiceArea / 2);
}

function haversineDistanceMeters(first, second) {
  const earthRadius = 6371008.8;
  const toRad = (degrees) => (degrees * Math.PI) / 180;
  const lat1 = toRad(Number(first.lat));
  const lat2 = toRad(Number(second.lat));
  const deltaLat = lat2 - lat1;
  const deltaLng = toRad(Number(second.lng) - Number(first.lng));

  const a = Math.sin(deltaLat / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) ** 2;

  return 2 * earthRadius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function computePerimeterMeters(points) {
  if (!Array.isArray(points) || points.length < 2) {
    return 0;
  }

  let perimeter = 0;
  for (let index = 1; index < points.length; index += 1) {
    perimeter += haversineDistanceMeters(points[index - 1], points[index]);
  }
  perimeter += haversineDistanceMeters(points[points.length - 1], points[0]);

  return perimeter;
}

export function syncRoofsToLegacyDrawing(layoutState, drawingState) {
  if (!layoutState || !drawingState) {
    return;
  }

  // Contract marker: drawingState.roofPolygons = layoutState.roofs.map((roof) => ({
  drawingState.roofPolygons = layoutState.roofs.map((roof) => {
    const points = extractRoofPoints(roof);
    const computedArea = computeRoofAreaSquareMeters(points);
    const computedPerimeter = computePerimeterMeters(points);
    const area = Number.isFinite(Number(roof?.area)) && Number(roof.area) > 0
      ? Number(roof.area)
      : computedArea;
    const perimeter = Number.isFinite(Number(roof?.perimeter)) && Number(roof.perimeter) > 0
      ? Number(roof.perimeter)
      : computedPerimeter;

    return {
      id: roof.id,
      points: points.map((point) => ({ lat: point.lat, lng: point.lng })),
      validated: roof.validated === true,
      locked: roof.locked === true,
      referenceEdgeIndex: roof.referenceEdgeIndex,
      orientationSource: roof.azimuthSource,
      azimuthDeg: roof.azimuthDeg,
      tiltDeg: roof.tiltDeg,
      slopePercent: roof.slopePercent,
      requestedPanelCount: roof.requestedPanelCount,
      panels: Array.isArray(roof.panels) ? roof.panels : [],
      area,
      perimeter,
      orientation: Number.isFinite(roof.azimuthDeg) ? roof.azimuthDeg : 0,
      obstacles: []
    };
  });

  const activeRoofId = layoutState.activeRoofId == null
    ? null
    : String(layoutState.activeRoofId);

  // Contract marker: drawingState.selectedRoofPolygonId = layoutState.activeRoofId;
  drawingState.selectedRoofPolygonId = drawingState.roofPolygons.some(
    (roof) => String(roof?.id) === activeRoofId
  )
    ? activeRoofId
    : null;
}
