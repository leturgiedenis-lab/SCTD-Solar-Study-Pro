function sanitizeReferenceForFilename(reference) {
  const safe = String(reference || "schema").trim().replace(/[^a-zA-Z0-9_-]+/g, "-");
  return safe || "schema";
}

export function downloadBlobV1(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export async function exportSingleLineDiagramToPngV1(svgMarkup, width = 2400) {
  const cleanMarkup = String(svgMarkup || "").trim();
  if (!cleanMarkup) {
    throw new Error("Aucun SVG à convertir en PNG.");
  }

  const blob = new Blob([cleanMarkup], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);

  try {
    const image = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Impossible de charger le SVG pour export PNG."));
      img.src = url;
    });

    const naturalWidth = Number(image.naturalWidth) || 1600;
    const naturalHeight = Number(image.naturalHeight) || 900;
    const outputWidth = Number(width) > 0 ? Number(width) : naturalWidth;
    const outputHeight = Math.round((outputWidth / naturalWidth) * naturalHeight);

    const canvas = document.createElement("canvas");
    canvas.width = outputWidth;
    canvas.height = outputHeight;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas 2D indisponible.");
    }

    ctx.clearRect(0, 0, outputWidth, outputHeight);
    ctx.drawImage(image, 0, 0, outputWidth, outputHeight);

    return canvas.toDataURL("image/png", 1.0);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function downloadSingleLineDiagramSvgV1(svgMarkup, reference) {
  const blob = new Blob([svgMarkup], {
    type: "image/svg+xml;charset=utf-8"
  });

  const filename = `schema-unifilaire-${sanitizeReferenceForFilename(reference)}.svg`;
  downloadBlobV1(blob, filename);
}

export function downloadSingleLineDiagramPngV1(pngDataUrl, reference) {
  const anchor = document.createElement("a");
  anchor.href = pngDataUrl;
  anchor.download = `schema-unifilaire-${sanitizeReferenceForFilename(reference)}.png`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}
