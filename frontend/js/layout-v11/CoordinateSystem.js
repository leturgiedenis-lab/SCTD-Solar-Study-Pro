export function latLngToWorldMeters(latLng, anchorLatitudeDeg = 0) {
  const earthRadius = 6378137;
  const latitude = Number(latLng?.lat);
  const longitude = Number(latLng?.lng);

  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return null;
  }

  const x = (longitude * Math.PI / 180) * earthRadius * Math.cos(anchorLatitudeDeg * Math.PI / 180);
  const y = (latitude * Math.PI / 180) * earthRadius;

  return { x, y };
}

export function worldMetersToLatLng(point, anchorLatitudeDeg = 0) {
  const earthRadius = 6378137;
  const x = Number(point?.x);
  const y = Number(point?.y);

  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return null;
  }

  return {
    lat: (y / earthRadius) * (180 / Math.PI),
    lng: (x / (earthRadius * Math.cos(anchorLatitudeDeg * Math.PI / 180))) * (180 / Math.PI)
  };
}

export function worldToRoofLocal(point, localBasis) {
  if (!point || !localBasis?.origin || !localBasis?.u || !localBasis?.v) {
    return null;
  }

  const dx = point.x - localBasis.origin.x;
  const dy = point.y - localBasis.origin.y;

  return {
    u: dx * localBasis.u.x + dy * localBasis.u.y,
    v: dx * localBasis.v.x + dy * localBasis.v.y
  };
}

export function roofLocalToWorld(pointLocal, localBasis) {
  if (!pointLocal || !localBasis?.origin || !localBasis?.u || !localBasis?.v) {
    return null;
  }

  return {
    x: localBasis.origin.x + pointLocal.u * localBasis.u.x + pointLocal.v * localBasis.v.x,
    y: localBasis.origin.y + pointLocal.u * localBasis.u.y + pointLocal.v * localBasis.v.y
  };
}
