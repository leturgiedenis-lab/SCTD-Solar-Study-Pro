import {
  distanceBetweenPoints,
  getPolygonCentroid,
  pointInPolygon,
  polygonIntersectsPolygon,
  radiansToDegrees
} from "./geometry.js";

function projectLatLng(map, latLng) {
  const projected = map.options.crs.project(latLng);
  return { x: projected.x, y: projected.y };
}

function unprojectPoint(map, point) {
  return map.options.crs.unproject(window.L.point(point.x, point.y));
}

export function latLngPolygonToLocalPolygon(map, latLngs) {
  if (!map || !Array.isArray(latLngs)) {
    return [];
  }
  return latLngs.map((latLng) => projectLatLng(map, latLng));
}

export function localPolygonToLatLngPolygon(map, points) {
  if (!map || !Array.isArray(points)) {
    return [];
  }
  return points.map((point) => unprojectPoint(map, point));
}

export function getRoofEdges(roofPolygon) {
  if (!Array.isArray(roofPolygon) || roofPolygon.length < 2) {
    return [];
  }
  return roofPolygon.map((start, index) => ({
    start,
    end: roofPolygon[(index + 1) % roofPolygon.length],
    index
  }));
}

export function getLongestRoofEdge(roofPolygon) {
  return getRoofEdges(roofPolygon).reduce((longest, edge) => {
    if (!longest) {
      return edge;
    }
    return distanceBetweenPoints(edge.start, edge.end) > distanceBetweenPoints(longest.start, longest.end)
      ? edge
      : longest;
  }, null);
}

export function getRoofReferenceEdge(roofPolygon, selectedEdgeIndex = null) {
  const edges = getRoofEdges(roofPolygon);
  if (selectedEdgeIndex !== null) {
    return edges.find((edge) => edge.index === selectedEdgeIndex) || getLongestRoofEdge(roofPolygon);
  }
  return getLongestRoofEdge(roofPolygon);
}

export function getEdgeAngle(edge) {
  if (!edge) {
    return 0;
  }
  return radiansToDegrees(Math.atan2(edge.end.y - edge.start.y, edge.end.x - edge.start.x));
}

export function getInsetRoofPolygon(roofPolygon, margin) {
  if (!Array.isArray(roofPolygon) || roofPolygon.length < 3 || !Number.isFinite(margin) || margin <= 0) {
    return Array.isArray(roofPolygon) ? [...roofPolygon] : [];
  }
  const centroid = getPolygonCentroid(roofPolygon);
  return roofPolygon.map((point) => {
    const dx = centroid.x - point.x;
    const dy = centroid.y - point.y;
    const length = Math.hypot(dx, dy) || 1;
    return {
      x: point.x + (dx / length) * margin,
      y: point.y + (dy / length) * margin
    };
  });
}

export function isPointInsideRoof(point, roofPolygon) {
  return pointInPolygon(point, roofPolygon);
}

export function isPolygonFullyInsideRoof(candidatePolygon, roofPolygon) {
  return Array.isArray(candidatePolygon)
    && candidatePolygon.every((point) => isPointInsideRoof(point, roofPolygon));
}

export function doesPolygonIntersectRoofBoundary(candidatePolygon, roofPolygon) {
  return polygonIntersectsPolygon(candidatePolygon, roofPolygon)
    && !isPolygonFullyInsideRoof(candidatePolygon, roofPolygon);
}

export function getMetersPerLayerPixel(map, referenceLatLng) {
  if (!map || !referenceLatLng || !window.L) {
    return null;
  }

  const pointA = map.latLngToLayerPoint(referenceLatLng);
  const referencePoint = window.L.latLng(referenceLatLng.lat, referenceLatLng.lng);
  const destination = window.L.GeometryUtil?.destination
    ? window.L.GeometryUtil.destination(referencePoint, 90, 1)
    : null;

  if (destination) {
    const pointB = map.latLngToLayerPoint(destination);
    const pixels = pointA.distanceTo(pointB);
    return pixels > 0 ? 1 / pixels : null;
  }

  const earthRadius = 6378137;
  const latitudeRadians = referenceLatLng.lat * Math.PI / 180;
  const metersPerPixel =
    Math.cos(latitudeRadians)
    * 2
    * Math.PI
    * earthRadius
    / (256 * Math.pow(2, map.getZoom()));

  return metersPerPixel;
}

export function metersToLayerPixels(map, meters, referenceLatLng) {
  const metersPerPixel = getMetersPerLayerPixel(map, referenceLatLng);
  if (!metersPerPixel || metersPerPixel <= 0) {
    return 0;
  }
  return meters / metersPerPixel;
}