export function degreesToRadians(degrees) {
  return degrees * (Math.PI / 180);
}

export function radiansToDegrees(radians) {
  return radians * (180 / Math.PI);
}

export function normalizeAngle(angle) {
  let normalized = angle;
  while (normalized > 180) {
    normalized -= 360;
  }
  while (normalized <= -180) {
    normalized += 360;
  }
  return normalized;
}

export function rotatePoint(point, center, angle) {
  const radians = degreesToRadians(angle);
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  return {
    x: center.x + (dx * cos) - (dy * sin),
    y: center.y + (dx * sin) + (dy * cos)
  };
}

export function distanceBetweenPoints(pointA, pointB) {
  return Math.hypot(pointB.x - pointA.x, pointB.y - pointA.y);
}

export function polygonArea(points) {
  if (!Array.isArray(points) || points.length < 3) {
    return 0;
  }
  let twiceArea = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    twiceArea += (current.x * next.y) - (next.x * current.y);
  }
  return Math.abs(twiceArea / 2);
}

function pointOnSegment(point, start, end, tolerance = 1e-6) {
  const cross = ((point.y - start.y) * (end.x - start.x)) - ((point.x - start.x) * (end.y - start.y));
  if (Math.abs(cross) > tolerance) {
    return false;
  }
  const dot = ((point.x - start.x) * (end.x - start.x)) + ((point.y - start.y) * (end.y - start.y));
  if (dot < -tolerance) {
    return false;
  }
  const squaredLength = ((end.x - start.x) ** 2) + ((end.y - start.y) ** 2);
  return dot <= squaredLength + tolerance;
}

export function pointInPolygon(point, polygon) {
  if (!Array.isArray(polygon) || polygon.length < 3) {
    return false;
  }
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index, index += 1) {
    const current = polygon[index];
    const prior = polygon[previous];
    if (pointOnSegment(point, current, prior)) {
      return true;
    }
    const intersects = ((current.y > point.y) !== (prior.y > point.y))
      && (point.x < (((prior.x - current.x) * (point.y - current.y)) / ((prior.y - current.y) || Number.EPSILON)) + current.x);
    if (intersects) {
      inside = !inside;
    }
  }
  return inside;
}

export function getPolygonBounds(polygon) {
  if (!Array.isArray(polygon) || !polygon.length) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
  const xs = polygon.map((point) => point.x);
  const ys = polygon.map((point) => point.y);
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys)
  };
}

export function getPolygonCentroid(polygon) {
  if (!Array.isArray(polygon) || !polygon.length) {
    return { x: 0, y: 0 };
  }
  const area = polygonArea(polygon);
  if (!area) {
    const sum = polygon.reduce((accumulator, point) => ({ x: accumulator.x + point.x, y: accumulator.y + point.y }), { x: 0, y: 0 });
    return { x: sum.x / polygon.length, y: sum.y / polygon.length };
  }
  let factor = 0;
  let centroidX = 0;
  let centroidY = 0;
  for (let index = 0; index < polygon.length; index += 1) {
    const current = polygon[index];
    const next = polygon[(index + 1) % polygon.length];
    factor = (current.x * next.y) - (next.x * current.y);
    centroidX += (current.x + next.x) * factor;
    centroidY += (current.y + next.y) * factor;
  }
  return {
    x: centroidX / (6 * area),
    y: centroidY / (6 * area)
  };
}

export function projectPointOnAxis(point, axis) {
  return (point.x * axis.x) + (point.y * axis.y);
}

function getPolygonAxes(polygon) {
  const axes = [];
  for (let index = 0; index < polygon.length; index += 1) {
    const current = polygon[index];
    const next = polygon[(index + 1) % polygon.length];
    const edge = { x: next.x - current.x, y: next.y - current.y };
    const axis = { x: -edge.y, y: edge.x };
    const length = Math.hypot(axis.x, axis.y) || 1;
    axes.push({ x: axis.x / length, y: axis.y / length });
  }
  return axes;
}

export function polygonsOverlapSAT(polygonA, polygonB) {
  if (!Array.isArray(polygonA) || !Array.isArray(polygonB) || polygonA.length < 3 || polygonB.length < 3) {
    return false;
  }
  const axes = [...getPolygonAxes(polygonA), ...getPolygonAxes(polygonB)];
  return axes.every((axis) => {
    const projectionA = polygonA.map((point) => projectPointOnAxis(point, axis));
    const projectionB = polygonB.map((point) => projectPointOnAxis(point, axis));
    return Math.max(...projectionA) >= Math.min(...projectionB)
      && Math.max(...projectionB) >= Math.min(...projectionA);
  });
}

export function polygonIntersectsPolygon(polygonA, polygonB) {
  if (!polygonsOverlapSAT(polygonA, polygonB)) {
    return false;
  }
  return pointInPolygon(polygonA[0], polygonB)
    || pointInPolygon(polygonB[0], polygonA)
    || polygonsOverlapSAT(polygonA, polygonB);
}