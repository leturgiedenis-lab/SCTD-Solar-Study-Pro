const DEFAULT_TILE_SIZE = 256;
const DEFAULT_ZOOM = 20;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function toFiniteNumber(value, fallback = null) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeLatLngPoint(point) {
  const lat = toFiniteNumber(point?.lat);
  const lng = toFiniteNumber(point?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }
  return { lat, lng };
}

function normalizeLatLngRing(input) {
  if (!Array.isArray(input)) {
    return [];
  }

  const source = Array.isArray(input[0]) ? input[0] : input;
  return source
    .map((point) => normalizeLatLngPoint(point))
    .filter((point) => point !== null);
}

function flattenPanelsFromRoofs(roofs) {
  return roofs.flatMap((roof) => Array.isArray(roof?.panels) ? roof.panels : []);
}

function getCentroid(points) {
  if (!Array.isArray(points) || points.length === 0) {
    return null;
  }

  const sum = points.reduce((accumulator, point) => ({
    lat: accumulator.lat + point.lat,
    lng: accumulator.lng + point.lng
  }), { lat: 0, lng: 0 });

  return {
    lat: sum.lat / points.length,
    lng: sum.lng / points.length
  };
}

function resolveTileSize(config) {
  const raw = config?.tileSize;
  if (Number.isFinite(Number(raw))) {
    return Number(raw);
  }
  if (Number.isFinite(Number(raw?.x))) {
    return Number(raw.x);
  }
  return DEFAULT_TILE_SIZE;
}

function pickSubdomain(subdomains, x, y) {
  if (Array.isArray(subdomains) && subdomains.length > 0) {
    return String(subdomains[Math.abs((x + y) % subdomains.length)]);
  }
  if (typeof subdomains === "string" && subdomains.length > 0) {
    const chars = subdomains.split("");
    return chars[Math.abs((x + y) % chars.length)];
  }
  return "a";
}

function wrapTileX(x, zoom) {
  const count = Math.pow(2, zoom);
  return ((x % count) + count) % count;
}

function isTileYValid(y, zoom) {
  const count = Math.pow(2, zoom);
  return y >= 0 && y < count;
}

function buildTileUrl(config, x, y, z) {
  const template = String(config?.urlTemplate || "");
  if (!template) {
    return null;
  }

  const subdomain = pickSubdomain(config?.subdomains, x, y);
  const invertedY = Math.pow(2, z) - 1 - y;

  return template
    .replaceAll("{s}", subdomain)
    .replaceAll("{x}", String(x))
    .replaceAll("{y}", String(y))
    .replaceAll("{-y}", String(invertedY))
    .replaceAll("{z}", String(z));
}

async function fetchTileBitmap(url) {
  const response = await fetch(url, { mode: "cors", cache: "force-cache" });
  if (!response.ok) {
    throw new Error(`Tile request failed (${response.status}).`);
  }

  const blob = await response.blob();
  return createImageBitmap(blob);
}

function projectLatLngToWorldPixel(latLng, zoom, tileSize) {
  const clampedLat = clamp(latLng.lat, -85.05112878, 85.05112878);
  const scale = tileSize * Math.pow(2, zoom);
  const x = ((latLng.lng + 180) / 360) * scale;
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const y = (0.5 - (Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI))) * scale;
  return { x, y };
}

export function projectLatLngToCanvas(latLng, frame) {
  const world = projectLatLngToWorldPixel(latLng, frame.zoom, frame.tileSize);
  return {
    x: world.x - frame.topLeftWorld.x,
    y: world.y - frame.topLeftWorld.y
  };
}

export class StudyRendererV1 {
  constructor(options = {}) {
    this.width = Number.isFinite(Number(options.width)) ? Number(options.width) : 1600;
    this.height = Number.isFinite(Number(options.height)) ? Number(options.height) : 900;
    this.officialLogoCache = null;
    this.officialLogoUrl = null;
  }

  async loadOfficialLogoBitmap(logoUrl) {
    if (!logoUrl) {
      return null;
    }

    if (this.officialLogoCache && this.officialLogoUrl === logoUrl) {
      return this.officialLogoCache;
    }

    const image = new Image();
    image.decoding = "async";
    image.crossOrigin = "anonymous";

    const loaded = await new Promise((resolve) => {
      image.onload = () => resolve(image);
      image.onerror = () => resolve(null);
      image.src = logoUrl;
    });

    if (!loaded) {
      return null;
    }

    this.officialLogoUrl = logoUrl;
    this.officialLogoCache = loaded;
    return loaded;
  }

  resolveAnchor(layoutState, roofs) {
    const captureAnchor = normalizeLatLngPoint(layoutState?.captureAnchor);
    if (captureAnchor) {
      return captureAnchor;
    }

    const roofPoints = roofs.flatMap((roof) => normalizeLatLngRing(roof?.points));
    const centroid = getCentroid(roofPoints);
    if (centroid) {
      return centroid;
    }

    return { lat: 46.603354, lng: 1.888334 };
  }

  buildFrame(layoutState, anchor) {
    const baseLayer = layoutState?.project?.baseLayer || {};
    const tileSize = resolveTileSize(baseLayer);
    const zoom = clamp(toFiniteNumber(layoutState?.zoom, DEFAULT_ZOOM), 1, 22);
    const centerWorld = projectLatLngToWorldPixel(anchor, zoom, tileSize);
    const topLeftWorld = {
      x: centerWorld.x - (this.width / 2),
      y: centerWorld.y - (this.height / 2)
    };

    return {
      tileSize,
      zoom,
      centerWorld,
      topLeftWorld,
      width: this.width,
      height: this.height,
      baseLayer
    };
  }

  drawPolygon(ctx, points, fillStyle, strokeStyle, lineWidth) {
    if (!Array.isArray(points) || points.length < 3) {
      return;
    }

    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let index = 1; index < points.length; index += 1) {
      ctx.lineTo(points[index].x, points[index].y);
    }
    ctx.closePath();

    if (fillStyle) {
      ctx.fillStyle = fillStyle;
      ctx.fill();
    }

    if (strokeStyle) {
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  }

  drawNorthArrow(ctx) {
    const x = this.width - 76;
    const y = 72;

    ctx.save();
    ctx.fillStyle = "rgba(7, 23, 39, 0.9)";
    ctx.beginPath();
    ctx.moveTo(x, y - 26);
    ctx.lineTo(x - 12, y + 12);
    ctx.lineTo(x + 12, y + 12);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 18px Arial";
    ctx.textAlign = "center";
    ctx.fillText("N", x, y + 38);
    ctx.restore();
  }

  async drawTitleAndTexts(ctx, layoutState, roofCount, panelCount) {
    ctx.save();
    ctx.fillStyle = "rgba(4, 17, 31, 0.86)";
    ctx.fillRect(24, 24, 710, 146);

    ctx.fillStyle = "#ffffff";
    ctx.font = "700 30px Arial";
    ctx.fillText("SCTD - Etude photovoltaique", 42, 62);

    ctx.font = "500 18px Arial";
    const reference = String(layoutState?.project?.reference || layoutState?.project?.id || "Projet");
    const address = String(layoutState?.address || "Adresse non renseignee");
    const orientation = layoutState?.orientation || "-";
    const pente = layoutState?.pente || "-";
    ctx.fillText(reference, 42, 91);
    ctx.fillText(address.slice(0, 74), 42, 116);
    ctx.fillText(`${roofCount} toiture(s) | ${panelCount} panneau(x)`, 42, 141);
    ctx.fillText(`Orientation: ${orientation} | Pente: ${pente}`, 42, 164);

    ctx.fillStyle = "rgba(4, 17, 31, 0.86)";
    ctx.fillRect(this.width - 250, this.height - 90, 226, 60);
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 24px Arial";
    ctx.fillText("SCTD", this.width - 220, this.height - 53);
    ctx.font = "500 14px Arial";
    ctx.fillText("INDUSTRIES", this.width - 220, this.height - 36);
    ctx.restore();
  }

  async drawTiledBackground(ctx, frame) {
    const config = frame.baseLayer;
    const urlTemplate = String(config?.urlTemplate || "");
    if (!urlTemplate) {
      throw new Error("Missing tile URL template in layoutState.project.baseLayer.");
    }

    const maxNativeZoom = Number.isFinite(Number(config?.maxNativeZoom)) ? Number(config.maxNativeZoom) : frame.zoom;
    const requestZoom = Math.min(frame.zoom, maxNativeZoom);
    const scaleFactor = Math.pow(2, frame.zoom - requestZoom);

    const requestTopLeftWorld = {
      x: frame.topLeftWorld.x / scaleFactor,
      y: frame.topLeftWorld.y / scaleFactor
    };

    const tileSize = frame.tileSize;
    const startTileX = Math.floor(requestTopLeftWorld.x / tileSize);
    const endTileX = Math.floor((requestTopLeftWorld.x + (frame.width / scaleFactor)) / tileSize);
    const startTileY = Math.floor(requestTopLeftWorld.y / tileSize);
    const endTileY = Math.floor((requestTopLeftWorld.y + (frame.height / scaleFactor)) / tileSize);

    const jobs = [];
    for (let tileY = startTileY; tileY <= endTileY; tileY += 1) {
      if (!isTileYValid(tileY, requestZoom)) {
        continue;
      }

      for (let tileX = startTileX; tileX <= endTileX; tileX += 1) {
        const wrappedX = wrapTileX(tileX, requestZoom);
        const url = buildTileUrl(config, wrappedX, tileY, requestZoom);
        if (!url) {
          continue;
        }

        const destination = {
          x: ((tileX * tileSize) - requestTopLeftWorld.x) * scaleFactor,
          y: ((tileY * tileSize) - requestTopLeftWorld.y) * scaleFactor,
          size: tileSize * scaleFactor
        };

        jobs.push({ url, destination });
      }
    }

    await Promise.all(jobs.map(async (job) => {
      const bitmap = await fetchTileBitmap(job.url);
      ctx.drawImage(bitmap, job.destination.x, job.destination.y, job.destination.size, job.destination.size);
      bitmap.close?.();
    }));

    return {
      requestZoom,
      tileCount: jobs.length
    };
  }

  async generate(layoutState) {
    const roofs = Array.isArray(layoutState?.roofs) ? layoutState.roofs : [];
    const panels = Array.isArray(layoutState?.panels) ? layoutState.panels : flattenPanelsFromRoofs(roofs);
    const cleanVisualMode = String(layoutState?.renderMode || "").trim().toLowerCase() === "pdf-clean";

    const anchor = this.resolveAnchor(layoutState, roofs);
    const frame = this.buildFrame(layoutState, anchor);

    const canvas = document.createElement("canvas");
    canvas.width = this.width;
    canvas.height = this.height;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas 2D context unavailable.");
    }

    let warning = null;
    try {
      await this.drawTiledBackground(ctx, frame);
    } catch (error) {
      warning = error?.message || "Satellite background could not be rendered.";
      const fallback = ctx.createLinearGradient(0, 0, this.width, this.height);
      fallback.addColorStop(0, "#dde7ee");
      fallback.addColorStop(1, "#c8d6e1");
      ctx.fillStyle = fallback;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    if (!cleanVisualMode) {
      roofs.forEach((roof) => {
        const ring = normalizeLatLngRing(roof?.points);
        const projectedRoofPoints = ring.map((latLng) => projectLatLngToCanvas(latLng, frame));
        if (projectedRoofPoints.length < 3) {
          return;
        }

        ctx.save();
        ctx.beginPath();
        projectedRoofPoints.forEach((point, index) => {
          if (index === 0) {
            ctx.moveTo(point.x, point.y);
          } else {
            ctx.lineTo(point.x, point.y);
          }
        });
        ctx.closePath();
        ctx.fillStyle = "transparent";
        ctx.strokeStyle = "rgba(20, 80, 60, 0.65)";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      });
    }

    panels.forEach((panel) => {
      const ring = normalizeLatLngRing(panel?.points || panel?.latLngs || panel?.latLngCorners || panel?.polygon);
      const points = ring.map((latLng) => projectLatLngToCanvas(latLng, frame));
      this.drawPolygon(ctx, points, "rgba(0, 0, 0, 0.82)", "rgba(173, 181, 189, 0.95)", 1.4);
    });

    if (!cleanVisualMode) {
      this.drawNorthArrow(ctx);
      await this.drawTitleAndTexts(ctx, layoutState, roofs.length, panels.length);
    }

    return {
      dataUrl: canvas.toDataURL("image/png"),
      mimeType: "image/png",
      width: this.width,
      height: this.height,
      createdAt: new Date().toISOString(),
      stale: false,
      warning,
      captureVersion: "study-renderer-v1"
    };
  }
}
