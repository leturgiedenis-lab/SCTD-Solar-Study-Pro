export async function drawSctdPdfImageContainV1(doc, imageData, x, y, maxWidth, maxHeight) {
  if (!imageData) {
    return { usedWidth: 0, usedHeight: 0 };
  }
  const dims = await new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || img.width || 1, height: img.naturalHeight || img.height || 1 });
    img.onerror = () => resolve(null);
    img.src = imageData;
  });
  if (!dims) {
    return { usedWidth: 0, usedHeight: 0 };
  }
  const ratio = Math.min(maxWidth / dims.width, maxHeight / dims.height);
  const drawWidth = Math.max(1, dims.width * ratio);
  const drawHeight = Math.max(1, dims.height * ratio);
  const drawX = x + ((maxWidth - drawWidth) / 2);
  const drawY = y + ((maxHeight - drawHeight) / 2);
  const format = String(imageData).startsWith("data:image/png") ? "PNG" : "JPEG";
  doc.addImage(imageData, format, drawX, drawY, drawWidth, drawHeight, undefined, "FAST");
  return { usedWidth: drawWidth, usedHeight: drawHeight };
}
