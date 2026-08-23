function intersectsRect(segment, rect) {
  if (!rect) return false;
  const x1 = Number(segment?.x1);
  const y1 = Number(segment?.y1);
  const x2 = Number(segment?.x2);
  const y2 = Number(segment?.y2);
  if (![x1, y1, x2, y2].every(Number.isFinite)) {
    return false;
  }

  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  const rx1 = rect.x;
  const ry1 = rect.y;
  const rx2 = rect.x + rect.width;
  const ry2 = rect.y + rect.height;

  if (x1 === x2) {
    if (x1 < rx1 || x1 > rx2) return false;
    return !(maxY < ry1 || minY > ry2);
  }

  if (y1 === y2) {
    if (y1 < ry1 || y1 > ry2) return false;
    return !(maxX < rx1 || minX > rx2);
  }

  return true;
}

function pathIntersectsObstacles(path = [], obstacles = []) {
  if (!Array.isArray(path) || path.length < 2) {
    return false;
  }
  for (let i = 0; i < path.length - 1; i += 1) {
    const a = path[i];
    const b = path[i + 1];
    const segment = { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
    for (const obstacle of obstacles) {
      if (intersectsRect(segment, obstacle)) {
        return true;
      }
    }
  }
  return false;
}

function withMargin(obstacles = [], margin = 0) {
  return (Array.isArray(obstacles) ? obstacles : []).map((item) => ({
    x: Number(item?.x || 0) - margin,
    y: Number(item?.y || 0) - margin,
    width: Number(item?.width || 0) + (margin * 2),
    height: Number(item?.height || 0) + (margin * 2)
  }));
}

function buildCandidatePath(start, end, corridorY) {
  return [
    { x: start.x, y: start.y },
    { x: start.x, y: corridorY },
    { x: end.x, y: corridorY },
    { x: end.x, y: end.y }
  ];
}

export function routeOrthogonalCableV1({ start, end, obstacles = [], preferredCorridors = [] } = {}) {
  const safeStart = {
    x: Number(start?.x || 0),
    y: Number(start?.y || 0)
  };
  const safeEnd = {
    x: Number(end?.x || 0),
    y: Number(end?.y || 0)
  };

  const hardObstacles = withMargin(obstacles, 10);
  const candidateCorridors = [];

  if (Array.isArray(preferredCorridors)) {
    preferredCorridors.forEach((value) => {
      const numeric = Number(value);
      if (Number.isFinite(numeric)) {
        candidateCorridors.push(numeric);
      }
    });
  }

  candidateCorridors.push(
    safeStart.y,
    safeEnd.y,
    Math.min(safeStart.y, safeEnd.y) - 24,
    Math.max(safeStart.y, safeEnd.y) + 24,
    ((safeStart.y + safeEnd.y) / 2)
  );

  const tested = [];
  for (const corridorY of candidateCorridors) {
    const path = buildCandidatePath(safeStart, safeEnd, corridorY);
    tested.push(path);
    if (!pathIntersectsObstacles(path, hardObstacles)) {
      return {
        points: path,
        usedFallback: false
      };
    }
  }

  const fallback = [
    { x: safeStart.x, y: safeStart.y },
    { x: safeStart.x + 36, y: safeStart.y },
    { x: safeStart.x + 36, y: safeEnd.y },
    { x: safeEnd.x, y: safeEnd.y }
  ];

  return {
    points: fallback,
    usedFallback: true,
    tested
  };
}
