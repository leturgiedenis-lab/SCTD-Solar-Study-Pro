console.warn("[SCTD][SCHEMA][RUNTIME]", "OFFICIAL_20260816");
console.info(
  "[SCHEMA_RENDERER_BUILD]",
  "ElectricalSchemaSvgRendererV1-V11-a4-composition",
  "2026-08-26"
);
if (typeof window !== "undefined") {
  window.__SCTD_SCHEMA_RENDERER_RUNTIME__ = "OFFICIAL_20260816";
  window.__SCHEMA_RENDERER_BUILD__ = "ElectricalSchemaSvgRendererV1-V11-a4-composition";
}

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function estimateTextWidth(text, fontSize = 12) {
  return Math.max(24, Math.round(String(text || "").length * (fontSize * 0.56)));
}

function compactSize(compact, normal, portrait) {
  return compact ? portrait : normal;
}

// V11: tailles minimales lisibles a 100 % sur une page A4 210 x 297.
const PORTRAIT_FONT_V11 = {
  title: 4,
  label: 3.2,
  small: 2.9,
  polarity: 3,
  cable: 2.8
};

// V11: composition unique pilotant blocs, conducteurs et libelles du schema A4 portrait.
function buildPortraitLayoutV11(hasStrings = false) {
  const left = { x: 16, width: 108 };
  const right = { x: 140, width: 56 };
  const linkyWidth = 40;
  const linkyX = left.x + (left.width - linkyWidth) / 2;
  const blocks = hasStrings
    ? {
      strings: { x: left.x, y: 34, width: 180, height: 38 },
      dc: { x: left.x, y: 84, width: left.width, height: 28 },
      inverter: { x: left.x, y: 124, width: left.width, height: 50 },
      battery: { x: right.x, y: 124, width: right.width, height: 46 },
      "battery-module": { x: right.x, y: 188, width: right.width, height: 36 },
      ac: { x: left.x, y: 186, width: left.width, height: 30 },
      table: { x: left.x, y: 228, width: left.width, height: 24 },
      linky: { x: linkyX, y: 262, width: linkyWidth, height: 18 }
    }
    : {
      strings: { x: left.x, y: 36, width: 180, height: 40 },
      dc: { x: left.x, y: 42, width: left.width, height: 34 },
      inverter: { x: left.x, y: 92, width: left.width, height: 62 },
      battery: { x: right.x, y: 92, width: right.width, height: 50 },
      "battery-module": { x: right.x, y: 168, width: right.width, height: 46 },
      ac: { x: left.x, y: 170, width: left.width, height: 38 },
      table: { x: left.x, y: 222, width: left.width, height: 28 },
      linky: { x: linkyX, y: 260, width: linkyWidth, height: 20 }
    };
  blocks.agcp = { ...blocks.linky };
  return {
    hasStrings,
    left,
    right,
    blocks,
    earthBusX1: left.x,
    earthBusX2: right.x + right.width,
    earthBusY: 289,
    peLabelX: 105,
    peLabelY: 285.5,
    gridX: 168,
    earthLanes: { dc: 10, inverter: 16, ac: 22 },
    batteryPortPlus: 22,
    batteryPortMinus: 30
  };
}

function resolveTextAnchorFromAlign(align = "start") {
  const normalized = String(align || "start").toLowerCase();
  if (normalized === "center" || normalized === "middle") {
    return "middle";
  }
  if (normalized === "end" || normalized === "right") {
    return "end";
  }
  return "start";
}

function resolveLabelXByAnchor(x = 0, width = 0, anchor = "start") {
  if (anchor === "middle") {
    return Number(x) + Number(width) / 2;
  }
  if (anchor === "end") {
    return Number(x) + Number(width) - 6;
  }
  return Number(x) + 6;
}

function getProductValue(product = {}, ...keys) {
  for (const key of keys) {
    const value = String(product?.[key] || "").trim();
    if (value) {
      return value;
    }
  }
  return "";
}

function resolveSceneProductV1(scene = {}, type = "panel") {
  const meta = scene?.meta || {};
  const products = scene?.products || meta.products || {};
  if (type === "inverter") {
    return scene?.inverterProduct || products.inverter || meta.inverterProduct || meta.inverter || {};
  }
  return scene?.panelProduct || products.panel || meta.panelProduct || meta.panel || {};
}

function splitDisplayLines(value = "", maxLength = 34) {
  const text = String(value || "").trim();
  if (!text || text.length <= maxLength) {
    return text ? [text] : [];
  }
  const words = text.split(/\s+/);
  const lines = [];
  let line = "";
  words.forEach((word) => {
    if (line && `${line} ${word}`.length > maxLength) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  });
  if (line) lines.push(line);
  return lines.slice(0, 2);
}

function drawPanelModuleV10(symbol = {}) {
  return `<g class="es-panel-module" data-symbol-id="${esc(symbol.id || "")}">
    <rect x="${symbol.x}" y="${symbol.y}" width="${symbol.width}" height="${symbol.height}" fill="#ffffff" stroke="#0f172a" stroke-width="1.1"></rect>
    <line x1="${symbol.x + symbol.width * 0.25}" y1="${symbol.y + 2}" x2="${symbol.x + symbol.width * 0.25}" y2="${symbol.y + symbol.height - 2}" stroke="#0f172a" stroke-width="0.8"></line>
    <line x1="${symbol.x + symbol.width * 0.5}" y1="${symbol.y + 2}" x2="${symbol.x + symbol.width * 0.5}" y2="${symbol.y + symbol.height - 2}" stroke="#0f172a" stroke-width="0.8"></line>
    <line x1="${symbol.x + symbol.width * 0.75}" y1="${symbol.y + 2}" x2="${symbol.x + symbol.width * 0.75}" y2="${symbol.y + symbol.height - 2}" stroke="#0f172a" stroke-width="0.8"></line>
  </g>`;
}

function normalizeProductModelDisplay(value = "") {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  if (/\b(?:xxx|xxxx|tbd|todo|à\s*définir|indisponible|placeholder|unknown)\b|\?+/i.test(raw)) {
    return "";
  }
  if (/\b[a-z]{3,}\s*xxx/i.test(raw) || /xxx[-_ ]?[a-z0-9]+/i.test(raw)) {
    return "";
  }
  return raw;
}

// Une designation devis contient souvent la reference technique: on l'isole pour le cartouche.
function extractTechnicalReferenceV1(value = "") {
  const raw = String(value || "").trim();
  if (!raw) {
    return "";
  }
  const match = raw.match(/[A-Z0-9]+(?:-[A-Z0-9]+){2,}/i);
  return match ? match[0].trim() : raw;
}

function drawRoofStringGroupV10(block = {}) {
  const compact = block.compact === true;
  const manufacturer = normalizeProductModelDisplay(String(block.panelManufacturer || block.panelBrand || "").trim());
  const rawModel = normalizeProductModelDisplay(String(block.panelModel || block.panelReference || "").trim());
  const model = manufacturer && rawModel.toLowerCase().startsWith(`${manufacturer.toLowerCase()} `)
    ? rawModel.slice(manufacturer.length).trim()
    : rawModel;
  const power = Number(block.panelPowerWp) > 0 ? `${Number(block.panelPowerWp)} Wc` : "";
  const panelCount = Math.max(1, Number(block.panelCount || 0));
  const columns = panelCount <= 2 ? 2 : 3;
  const rows = Math.max(1, Math.ceil(panelCount / columns));

  const headerSize = 2.8;
  const sectionSize = 2.4;
  const manufacturerSize = 2.5;
  const referenceSize = 2.3;
  const powerSize = 2.3;
  const referenceMaxChars = Math.max(14, Math.floor((block.width - 9) / (referenceSize * 0.62)));
  const referenceLines = model ? splitDisplayLines(model, referenceMaxChars).map((line) => line.replace(/[\s|\-–—/]+$/, "").trim()).filter(Boolean) : [];

  const productLines = [];
  if (manufacturer || referenceLines.length > 0 || power) {
    productLines.push({ text: "PANNEAU", size: 2.1, weight: 600, fill: "#475569" });
  }
  if (manufacturer) {
    productLines.push({ text: manufacturer, size: manufacturerSize, weight: 700, fill: "#0f172a" });
  }
  referenceLines.forEach((line) => {
    productLines.push({ text: line, size: referenceSize, weight: 400, fill: "#0f172a" });
  });
  if (power) {
    productLines.push({ text: power, size: powerSize, weight: 600, fill: "#0f172a" });
  }

  let cursorY = block.y + 5.4;
  const textNodes = [
    `<text x="${block.x + 4}" y="${cursorY}" font-size="${headerSize}" font-weight="600" fill="#0f172a">${esc(`${String(block.stringId || "String").trim()} — ${panelCount} panneaux`)}</text>`
  ];
  cursorY += 4;
  textNodes.push(`<text x="${block.x + 4}" y="${cursorY}" font-size="${sectionSize}" fill="#0f172a">2 × 4 mm²</text>`);
  productLines.forEach((line) => {
    cursorY += line.size + 0.9;
    textNodes.push(`<text x="${block.x + 4}" y="${cursorY}" font-size="${line.size}" font-weight="${line.weight}" fill="${line.fill}">${esc(line.text)}</text>`);
  });

  const panelZoneX = block.x + 5;
  const panelZoneY = cursorY + 2;
  const panelZoneWidth = block.width - 10;
  const panelZoneHeight = Math.max(6, block.y + block.height - 6 - panelZoneY);
  const columnGap = 1.6;
  const rowGap = 2.2;
  const panelAspect = 0.62;

  // Grille adaptative: le string doit toujours tenir dans le cadre, meme a 12+ panneaux.
  let layout = null;
  for (let candidateColumns = 1; candidateColumns <= Math.min(8, panelCount); candidateColumns += 1) {
    const candidateRows = Math.ceil(panelCount / candidateColumns);
    const cellWidth = (panelZoneWidth - (candidateColumns - 1) * columnGap) / candidateColumns;
    const cellHeight = (panelZoneHeight - (candidateRows - 1) * rowGap) / candidateRows;
    if (cellWidth <= 0.6 || cellHeight <= 0.6) {
      continue;
    }
    const height = Math.min(cellHeight, cellWidth * panelAspect, 9);
    const width = Math.min(cellWidth, height / panelAspect);
    const score = width * height;
    if (!layout || score > layout.score) {
      layout = { columns: candidateColumns, rows: candidateRows, width, height, score };
    }
  }
  if (!layout) {
    layout = { columns: columns, rows: rows, width: 2, height: 1.2, score: 0 };
  }

  const gridColumns = layout.columns;
  const gridRows = layout.rows;
  const panelWidth = layout.width;
  const panelHeight = layout.height;
  const gridWidth = gridColumns * panelWidth + (gridColumns - 1) * columnGap;
  const gridHeight = gridRows * panelHeight + (gridRows - 1) * rowGap;
  const gridX = panelZoneX + (panelZoneWidth - gridWidth) / 2;
  const gridY = panelZoneY + Math.max(0, (panelZoneHeight - gridHeight) / 2);

  // Chemin serpentin: ordre reel de mise en serie des modules.
  const cells = Array.from({ length: panelCount }, (_, index) => {
    const row = Math.floor(index / gridColumns);
    const rowIndex = index % gridColumns;
    const col = row % 2 === 0 ? rowIndex : gridColumns - 1 - rowIndex;
    const x = gridX + col * (panelWidth + columnGap);
    const y = gridY + row * (panelHeight + rowGap);
    return { x, y, cx: x + panelWidth / 2, cy: y + panelHeight / 2 };
  });

  const cellLines = panelWidth >= 3.4
    ? (cell) => `
      <line x1="${cell.x + panelWidth / 3}" y1="${cell.y + 0.2}" x2="${cell.x + panelWidth / 3}" y2="${cell.y + panelHeight - 0.2}" stroke="#334155" stroke-width="0.12"></line>
      <line x1="${cell.x + (panelWidth * 2) / 3}" y1="${cell.y + 0.2}" x2="${cell.x + (panelWidth * 2) / 3}" y2="${cell.y + panelHeight - 0.2}" stroke="#334155" stroke-width="0.12"></line>
      <line x1="${cell.x + 0.2}" y1="${cell.y + panelHeight / 2}" x2="${cell.x + panelWidth - 0.2}" y2="${cell.y + panelHeight / 2}" stroke="#334155" stroke-width="0.12"></line>`
    : () => "";

  const panelModules = cells.map((cell) => `<g class="es-panel-module">
      <rect x="${cell.x}" y="${cell.y}" width="${panelWidth}" height="${panelHeight}" rx="0.3" fill="#0b1220" stroke="#020617" stroke-width="0.22"></rect>${cellLines(cell)}
    </g>`).join("");

  const seriesPath = cells.length > 1
    ? `<polyline class="es-string-series" points="${cells.map((cell) => `${cell.cx.toFixed(2)},${cell.cy.toFixed(2)}`).join(" ")}" fill="none" stroke="#0f172a" stroke-width="0.3" stroke-linejoin="round" stroke-linecap="round"></polyline>`
    : "";
  const first = cells[0];
  const last = cells[cells.length - 1];
  const stub = Math.min(2.2, columnGap + panelWidth / 4);
  const seriesTerminals = first && last
    ? `<line x1="${(first.x - stub).toFixed(2)}" y1="${first.cy.toFixed(2)}" x2="${first.x.toFixed(2)}" y2="${first.cy.toFixed(2)}" stroke="#b91c1c" stroke-width="0.35" stroke-linecap="round"></line>
    <line x1="${(last.x + panelWidth).toFixed(2)}" y1="${last.cy.toFixed(2)}" x2="${(last.x + panelWidth + stub).toFixed(2)}" y2="${last.cy.toFixed(2)}" stroke="#111827" stroke-width="0.35" stroke-linecap="round"></line>`
    : "";

  return `<g class="es-roof-group" data-block-id="${esc(block.id || "")}" data-string-id="${esc(block.stringId || "")}" data-render-source="REAL_STRING_RENDER_20260816">
    <rect x="${block.x}" y="${block.y}" width="${block.width}" height="${block.height}" fill="#ffffff" stroke="#0f172a" stroke-width="0.45"></rect>
    ${textNodes.join("")}
    ${seriesPath}
    ${panelModules}
    ${seriesTerminals}
    <text x="${block.x + block.width - 12}" y="${block.y + block.height - 4}" font-size="${compactSize(compact, 11, 2.5)}" font-weight="700" text-anchor="middle" fill="#b91c1c">+</text>
    <text x="${block.x + block.width - 6}" y="${block.y + block.height - 4}" font-size="${compactSize(compact, 11, 2.5)}" font-weight="700" text-anchor="middle" fill="#111827">-</text>
  </g>`;
}

function drawDcCabinetPortraitV11(block = {}) {
  const f = PORTRAIT_FONT_V11;
  const half = block.width / 2;
  const lineY = block.y + 9;
  const outLeftX = block.x + half / 2;
  const outRightX = block.x + half + half / 2;
  const columns = [
    { x: block.x + 4, outX: outLeftX, index: 1 },
    { x: block.x + half + 4, outX: outRightX, index: 2 }
  ];
  const ports = columns.flatMap((column) => ([
    { x: column.outX - 6, color: "#c62828" },
    { x: column.outX + 6, color: "#111827" }
  ]));
  const columnMarkup = columns.map((column) => `
    <text x="${column.x}" y="${lineY + 5.4}" font-size="${f.label}" font-weight="700" fill="#0f172a">STRING ${column.index}</text>
    <text x="${column.x}" y="${lineY + 9.8}" font-size="${f.small}" fill="#0f172a">QDC${column.index} / SPD${column.index}</text>
    <text x="${column.outX}" y="${block.y + block.height - 5.6}" font-size="${f.small}" font-weight="700" text-anchor="middle" fill="#0f172a">SORTIE MPPT${column.index}</text>
    <text x="${column.outX - 6}" y="${block.y + block.height - 1.6}" font-size="${f.polarity}" font-weight="700" text-anchor="middle" fill="#b91c1c">+</text>
    <text x="${column.outX + 6}" y="${block.y + block.height - 1.6}" font-size="${f.polarity}" font-weight="700" text-anchor="middle" fill="#111827">-</text>`).join("");
  return `<g class="es-device es-device-dc" data-block-id="${esc(block.id || "")}">
    <rect x="${block.x}" y="${block.y}" width="${block.width}" height="${block.height}" fill="#ffffff" stroke="#0f172a" stroke-width="0.45"></rect>
    <line x1="${block.x}" y1="${lineY}" x2="${block.x + block.width}" y2="${lineY}" stroke="#0f172a" stroke-width="0.4"></line>
    <line x1="${block.x + half}" y1="${lineY}" x2="${block.x + half}" y2="${block.y + block.height}" stroke="#cbd5e1" stroke-width="0.35"></line>
    <text x="${block.x + 4}" y="${block.y + 6.4}" font-size="${f.title}" font-weight="700" fill="#0f172a">COFFRET DC PROTECTION</text>
    ${columnMarkup}
    ${ports.map((port) => `<circle cx="${port.x}" cy="${block.y + block.height}" r="0.9" fill="${port.color}" stroke="#ffffff" stroke-width="0.25"></circle>`).join("")}
  </g>`;
}

function drawDcCabinetV10(block = {}) {
  const compact = block.compact === true;
  if (compact) {
    return drawDcCabinetPortraitV11(block);
  }
  const columnY = block.y + 11;
  const lineY = block.y + 8;
  const columnGap = block.width / 2;
  const dcPorts = [
    { x: block.x + 7, color: "#c62828" },
    { x: block.x + 25, color: "#111827" },
    { x: block.x + 65, color: "#c62828" },
    { x: block.x + 83, color: "#111827" }
  ];
  return `<g class="es-device es-device-dc" data-block-id="${esc(block.id || "")}">
    <rect x="${block.x}" y="${block.y}" width="${block.width}" height="${block.height}" fill="#ffffff" stroke="#0f172a" stroke-width="0.45"></rect>
    <line x1="${block.x}" y1="${lineY}" x2="${block.x + block.width}" y2="${lineY}" stroke="#0f172a" stroke-width="0.4"></line>
    <line x1="${block.x + columnGap}" y1="${lineY + 2}" x2="${block.x + columnGap}" y2="${block.y + block.height - 3}" stroke="#cbd5e1" stroke-width="0.35"></line>
    <text x="${block.x + 4}" y="${block.y + 6.5}" font-size="${compactSize(compact, 13, 3.0)}" font-weight="600" fill="#0f172a">COFFRET DC PROTECTION</text>
    <text x="${block.x + 4}" y="${block.y + 11}" font-size="${compactSize(compact, 11, 2.4)}" font-weight="600" fill="#0f172a">STRING 1</text>
    <text x="${block.x + 4}" y="${block.y + 15}" font-size="${compactSize(compact, 11, 2.3)}" fill="#0f172a">QDC1 / SPD1</text>
    <text x="${block.x + 16}" y="${block.y + block.height - 6}" font-size="${compactSize(compact, 10, 2.1)}" font-weight="700" text-anchor="middle" fill="#0f172a">SORTIE MPPT1</text>
    <text x="${block.x + 7}" y="${block.y + block.height - 2}" font-size="${compactSize(compact, 10, 2.5)}" font-weight="700" text-anchor="middle" fill="#b91c1c">+</text>
    <text x="${block.x + 25}" y="${block.y + block.height - 2}" font-size="${compactSize(compact, 10, 2.5)}" font-weight="700" text-anchor="middle" fill="#111827">-</text>
    <text x="${block.x + columnGap + 4}" y="${block.y + 11}" font-size="${compactSize(compact, 11, 2.4)}" font-weight="600" fill="#0f172a">STRING 2</text>
    <text x="${block.x + columnGap + 4}" y="${block.y + 15}" font-size="${compactSize(compact, 11, 2.3)}" fill="#0f172a">QDC2 / SPD2</text>
    <text x="${block.x + 74}" y="${block.y + block.height - 6}" font-size="${compactSize(compact, 10, 2.1)}" font-weight="700" text-anchor="middle" fill="#0f172a">SORTIE MPPT2</text>
    <text x="${block.x + 65}" y="${block.y + block.height - 2}" font-size="${compactSize(compact, 10, 2.5)}" font-weight="700" text-anchor="middle" fill="#b91c1c">+</text>
    <text x="${block.x + 83}" y="${block.y + block.height - 2}" font-size="${compactSize(compact, 10, 2.5)}" font-weight="700" text-anchor="middle" fill="#111827">-</text>
    ${dcPorts.map((port) => `<circle cx="${port.x}" cy="${block.y + block.height}" r="1.1" fill="${port.color}" stroke="#ffffff" stroke-width="0.25"></circle>`).join("")}
  </g>`;
}

function resolveInverterLabelsV11(block = {}) {
  const product = block.product || {};
  const manufacturer = String(getProductValue(product, "manufacturer", "manufacturerName", "brand", "brandName") || product.brand || "DEYE").trim() || "DEYE";
  const rawModelLabel = normalizeProductModelDisplay(getProductValue(product, "model", "modelName", "reference", "productReference", "sku", "name", "label", "designation"));
  const modelLabel = extractTechnicalReferenceV1(rawModelLabel) || "SUN-10K-SG05LP3-EU-SM2";
  const powerValue = Number(getProductValue(product, "powerKw", "powerKW", "power", "nominalPowerKw", "powerKva") || "");
  const powerLabel = Number.isFinite(powerValue) && powerValue > 0 ? `${powerValue.toFixed(0)} kW` : (getProductValue(product, "powerKw", "powerKW", "power") || "10 kW");
  const phaseLabelValue = String(product.phase || block.phase || "").toLowerCase() === "triphase" ? "TRIPHASÉ" : "MONOPHASÉ";
  return { manufacturer, modelLabel, powerLabel, phaseLabelValue };
}

function drawDeyeInverterPortraitV11(block = {}) {
  const f = PORTRAIT_FONT_V11;
  const right = block.x + block.width;
  const mppt1x = block.x + block.width * 0.26;
  const mppt2x = block.x + block.width * 0.72;
  const { manufacturer, modelLabel, powerLabel, phaseLabelValue } = resolveInverterLabelsV11(block);
  const batPlusY = block.y + 22;
  const batMinusY = block.y + 30;
  const mpptMarkup = [{ x: mppt1x, index: 1 }, { x: mppt2x, index: 2 }].map((mppt) => `
    <text x="${mppt.x}" y="${block.y + 7.6}" font-size="${f.small}" font-weight="700" text-anchor="middle" fill="#0f172a">MPPT${mppt.index}</text>
    <text x="${mppt.x - 6}" y="${block.y + 3.4}" font-size="${f.polarity}" font-weight="700" text-anchor="middle" fill="#b91c1c">+</text>
    <text x="${mppt.x + 6}" y="${block.y + 3.4}" font-size="${f.polarity}" font-weight="700" text-anchor="middle" fill="#111827">-</text>
    <circle cx="${mppt.x - 6}" cy="${block.y}" r="0.9" fill="#c62828" stroke="#ffffff" stroke-width="0.25"></circle>
    <circle cx="${mppt.x + 6}" cy="${block.y}" r="0.9" fill="#111827" stroke="#ffffff" stroke-width="0.25"></circle>`).join("");
  return `<g class="es-device es-device-inverter" data-block-id="${esc(block.id || "")}">
    <rect x="${block.x}" y="${block.y}" width="${block.width}" height="${block.height}" fill="#ffffff" stroke="#0f172a" stroke-width="0.45"></rect>
    ${mpptMarkup}
    <text x="${block.x + 4}" y="${block.y + 16}" font-size="${f.title}" font-weight="700" fill="#0f172a">ONDULEUR</text>
    <text x="${block.x + 4}" y="${block.y + 22}" font-size="${f.label}" font-weight="700" fill="#0f172a">${esc(manufacturer)}</text>
    <text x="${block.x + 4}" y="${block.y + 27.4}" font-size="${f.small}" fill="#0f172a">${esc(modelLabel)}</text>
    <text x="${block.x + 4}" y="${block.y + 32.8}" font-size="${f.small}" fill="#0f172a">${esc([powerLabel, phaseLabelValue].filter(Boolean).join(" — "))}</text>
    <text x="${right - 4}" y="${batPlusY - 1.2}" font-size="${f.polarity}" font-weight="700" text-anchor="end" fill="#b91c1c">BAT+</text>
    <text x="${right - 4}" y="${batMinusY - 1.2}" font-size="${f.polarity}" font-weight="700" text-anchor="end" fill="#111827">BAT-</text>
    <circle cx="${right}" cy="${batPlusY}" r="0.9" fill="#c62828" stroke="#ffffff" stroke-width="0.25"></circle>
    <circle cx="${right}" cy="${batMinusY}" r="0.9" fill="#111827" stroke="#ffffff" stroke-width="0.25"></circle>
    <text x="${block.x + block.width / 2}" y="${block.y + block.height - 2.6}" font-size="${f.small}" font-weight="700" text-anchor="middle" fill="#0f172a">SORTIE AC</text>
  </g>`;
}

function drawDeyeInverterV10(block = {}) {
  const compact = block.compact === true;
  if (compact) {
    return drawDeyeInverterPortraitV11(block);
  }
  const right = block.x + block.width;
  const mppt1x = block.x + 28;
  const mppt2x = block.x + block.width - 30;
  const { manufacturer, modelLabel, powerLabel, phaseLabelValue } = resolveInverterLabelsV11(block);
  return `<g class="es-device es-device-inverter" data-block-id="${esc(block.id || "")}">
    <rect x="${block.x}" y="${block.y}" width="${block.width}" height="${block.height}" fill="#ffffff" stroke="#0f172a" stroke-width="0.45"></rect>
    <text x="${mppt1x}" y="${block.y + 8}" font-size="${compactSize(compact, 11, 2.5)}" font-weight="700" text-anchor="middle" fill="#0f172a">MPPT1</text>
    <text x="${mppt2x}" y="${block.y + 8}" font-size="${compactSize(compact, 11, 2.5)}" font-weight="700" text-anchor="middle" fill="#0f172a">MPPT2</text>
    <text x="${mppt1x - 9}" y="${block.y + 4}" font-size="${compactSize(compact, 9, 2.5)}" fill="#b91c1c">+</text>
    <text x="${mppt1x + 9}" y="${block.y + 4}" font-size="${compactSize(compact, 9, 2.5)}" fill="#111827">-</text>
    <text x="${mppt2x - 9}" y="${block.y + 4}" font-size="${compactSize(compact, 9, 2.5)}" fill="#b91c1c">+</text>
    <text x="${mppt2x + 9}" y="${block.y + 4}" font-size="${compactSize(compact, 9, 2.5)}" fill="#111827">-</text>
    <circle cx="${mppt1x - 9}" cy="${block.y}" r="1.1" fill="#c62828" stroke="#ffffff" stroke-width="0.25"></circle>
    <circle cx="${mppt1x + 9}" cy="${block.y}" r="1.1" fill="#111827" stroke="#ffffff" stroke-width="0.25"></circle>
    <circle cx="${mppt2x - 9}" cy="${block.y}" r="1.1" fill="#c62828" stroke="#ffffff" stroke-width="0.25"></circle>
    <circle cx="${mppt2x + 9}" cy="${block.y}" r="1.1" fill="#111827" stroke="#ffffff" stroke-width="0.25"></circle>
    <text x="${block.x + 4}" y="${block.y + 17}" font-size="${compactSize(compact, 13, 3.0)}" font-weight="600" fill="#0f172a">ONDULEUR DEYE</text>
    <text x="${block.x + 4}" y="${block.y + 23}" font-size="${compactSize(compact, 11, 2.5)}" fill="#0f172a">${esc(manufacturer)}</text>
    <text x="${block.x + 4}" y="${block.y + 28}" font-size="${compactSize(compact, 10, 2.35)}" fill="#0f172a">${esc(modelLabel)}</text>
    <text x="${block.x + 4}" y="${block.y + 33}" font-size="${compactSize(compact, 10, 2.3)}" fill="#0f172a">${esc([powerLabel, phaseLabelValue].filter(Boolean).join(" — "))}</text>
    <text x="${right - 13}" y="${block.y + 24}" font-size="2.5" text-anchor="start" fill="#b91c1c">BAT+</text>
    <text x="${right - 13}" y="${block.y + 32}" font-size="2.5" text-anchor="start" fill="#111827">BAT-</text>
    <circle cx="${right}" cy="${block.y + 24}" r="1.1" fill="#c62828" stroke="#ffffff" stroke-width="0.25"></circle>
    <circle cx="${right}" cy="${block.y + 32}" r="1.1" fill="#111827" stroke="#ffffff" stroke-width="0.25"></circle>
    <text x="${block.x + block.width / 2}" y="${block.y + block.height - 3}" font-size="${compactSize(compact, 10, 2.3)}" text-anchor="middle" fill="#0f172a">SORTIE AC</text>
  </g>`;
}

function drawBatteryCabinetPortraitV11(block = {}) {
  const f = PORTRAIT_FONT_V11;
  const breaker = Number(block.breakerA) || 150;
  const batPlusY = block.y + 22;
  const batMinusY = block.y + 30;
  const infoLines = (block.hasProtection === false ? [] : [`${breaker} A DC / 1000 V`]).concat(["PROTECTION BATTERIE"]);
  const infoMarkup = infoLines
    .map((line, index) => `<text x="${block.x + 4}" y="${block.y + block.height - 11 + index * 5}" font-size="${f.small}" fill="#0f172a">${esc(line)}</text>`)
    .join("");
  return `<g class="es-device es-device-battery" data-block-id="${esc(block.id || "")}">
    <rect x="${block.x}" y="${block.y}" width="${block.width}" height="${block.height}" fill="#ffffff" stroke="#0f172a" stroke-width="0.6"></rect>
    <text x="${block.x + 4}" y="${block.y + 7.6}" font-size="${f.title}" font-weight="700" fill="#0f172a">COFFRET ${breaker} A</text>
    <text x="${block.x + 4}" y="${batPlusY - 1.2}" font-size="${f.polarity}" font-weight="700" fill="#b91c1c">BAT+</text>
    <text x="${block.x + 4}" y="${batMinusY - 1.2}" font-size="${f.polarity}" font-weight="700" fill="#111827">BAT-</text>
    ${infoMarkup}
    <circle cx="${block.x}" cy="${batPlusY}" r="0.9" fill="#c62828" stroke="#ffffff" stroke-width="0.25"></circle>
    <circle cx="${block.x}" cy="${batMinusY}" r="0.9" fill="#111827" stroke="#ffffff" stroke-width="0.25"></circle>
  </g>`;
}

function drawBatteryCabinetV10(block = {}) {
  const compact = block.compact === true;
  if (compact) {
    return drawBatteryCabinetPortraitV11(block);
  }
  const title = "COFFRET 150A";
  const protectionLine = block.hasProtection === false ? "" : `${Number(block.breakerA) || 150}A DC / 1000V`;
  const subLines = [protectionLine, "PROTECTION BATTERIE"].filter(Boolean);
  const compactTitle = `<text x="${block.x + 3}" y="${block.y + 6}" font-size="2.7" font-weight="600" fill="#0f172a">COFFRET</text><text x="${block.x + 3}" y="${block.y + 10}" font-size="2.7" font-weight="600" fill="#0f172a">150A</text>`;
  const compactSubText = `<text x="${block.x + 3}" y="${block.y + 16}" font-size="2.2" fill="#0f172a">150A DC /</text><text x="${block.x + 3}" y="${block.y + 20}" font-size="2.2" fill="#0f172a">1000V</text><text x="${block.x + 3}" y="${block.y + 26}" font-size="2.2" fill="#0f172a">PROTECTION</text><text x="${block.x + 3}" y="${block.y + 30}" font-size="2.2" fill="#0f172a">BATTERIE</text>`;
  const subText = subLines
    .map((line, index) => `<text x="${block.x + (compact ? 3 : 14)}" y="${block.y + (compact ? 12 : 52) + (index * (compact ? 5 : 18))}" font-size="${compactSize(compact, 11, 2.3)}" fill="#0f172a">${esc(line)}</text>`)
    .join("");
  return `<g class="es-device es-device-battery" data-block-id="${esc(block.id || "")}">
    <rect x="${block.x}" y="${block.y}" width="${block.width}" height="${block.height}" fill="#ffffff" stroke="#0f172a" stroke-width="1.4"></rect>
    ${compact ? compactTitle : `<text x="${block.x + 14}" y="${block.y + 30}" font-size="13" font-weight="600" fill="#0f172a">${title}</text>`}
    ${compact ? compactSubText : subText}
    <text x="${block.x - 2}" y="${block.y + 20}" font-size="2.5" text-anchor="end" fill="#b91c1c">BAT+</text>
    <text x="${block.x - 2}" y="${block.y + 31}" font-size="2.5" text-anchor="end" fill="#111827">BAT-</text>
    <circle cx="${block.x}" cy="${block.y + 18}" r="1.1" fill="#c62828" stroke="#ffffff" stroke-width="0.25"></circle>
    <circle cx="${block.x}" cy="${block.y + 26}" r="1.1" fill="#111827" stroke="#ffffff" stroke-width="0.25"></circle>
  </g>`;
}

function drawBatteryModulePortraitV11(block = {}) {
  const f = PORTRAIT_FONT_V11;
  const lines = [
    String(block.batteryModel || "Batterie").trim(),
    String(block.batteryCapacityLabel || "").trim(),
    String(block.nominalVoltageLabel || "").trim()
  ].filter(Boolean);
  return `<g class="es-device es-device-battery-module" data-block-id="${esc(block.id || "")}">
    <rect x="${block.x}" y="${block.y}" width="${block.width}" height="${block.height}" fill="#ffffff" stroke="#0f172a" stroke-width="0.6"></rect>
    <text x="${block.x + 4}" y="${block.y + 8}" font-size="${f.title}" font-weight="700" fill="#0f172a">BATTERIE</text>
    ${lines.map((line, index) => `<text x="${block.x + 4}" y="${block.y + 14.8 + index * 5}" font-size="${f.small}" fill="#0f172a">${esc(line)}</text>`).join("")}
    <circle cx="${block.x + block.width / 2 - 18}" cy="${block.y}" r="0.9" fill="#c62828" stroke="#ffffff" stroke-width="0.25"></circle>
    <circle cx="${block.x + block.width / 2 + 18}" cy="${block.y}" r="0.9" fill="#111827" stroke="#ffffff" stroke-width="0.25"></circle>
  </g>`;
}

function drawBatteryModuleV10(block = {}) {
  const compact = block.compact === true;
  if (compact) {
    return drawBatteryModulePortraitV11(block);
  }
  const model = String(block.batteryModel || "Batterie").trim();
  const capacity = String(block.batteryCapacityLabel || "").trim();
  const voltage = String(block.nominalVoltageLabel || "").trim();
  const lines = [model, capacity, voltage].filter(Boolean);
  return `<g class="es-device es-device-battery-module" data-block-id="${esc(block.id || "")}">
    <rect x="${block.x}" y="${block.y}" width="${block.width}" height="${block.height}" fill="#ffffff" stroke="#0f172a" stroke-width="1.4"></rect>
    <text x="${block.x + (compact ? 3 : 14)}" y="${block.y + (compact ? 7 : 11)}" font-size="${compactSize(compact, 13, 2.7)}" font-weight="600" fill="#0f172a">BATTERIE</text>
    ${lines.map((line, index) => `<text x="${block.x + (compact ? 3 : 14)}" y="${block.y + (compact ? 13 : 19) + (index * (compact ? 5 : 7))}" font-size="${compactSize(compact, 10, 2.2)}" fill="#0f172a">${esc(line)}</text>`).join("")}
    <circle cx="${block.x + block.width / 2 - 18}" cy="${block.y}" r="1.1" fill="#c62828" stroke="#ffffff" stroke-width="0.25"></circle>
    <circle cx="${block.x + block.width / 2 + 18}" cy="${block.y}" r="1.1" fill="#111827" stroke="#ffffff" stroke-width="0.25"></circle>
  </g>`;
}

function drawAcCabinetPortraitV11(block = {}, title = "COFFRET AC MONO") {
  const f = PORTRAIT_FONT_V11;
  return `<g class="es-device es-device-ac" data-block-id="${esc(block.id || "")}">
    <rect x="${block.x}" y="${block.y}" width="${block.width}" height="${block.height}" fill="#ffffff" stroke="#0f172a" stroke-width="0.6"></rect>
    <text x="${block.x + 4}" y="${block.y + 7.6}" font-size="${f.title}" font-weight="700" fill="#0f172a">${esc(title)}</text>
    <text x="${block.x + 4}" y="${block.y + 14.4}" font-size="${f.label}" font-weight="700" fill="#0f172a">ID1 / QAC1</text>
    <text x="${block.x + 4}" y="${block.y + 19.8}" font-size="${f.small}" fill="#0f172a">SPD1 Type 2</text>
    <text x="${block.x + 4}" y="${block.y + block.height - 3}" font-size="${f.small}" fill="#0f172a">${esc(block.label || "-")}</text>
  </g>`;
}

function drawAcCabinetMonoV10(block = {}) {
  const compact = block.compact === true;
  if (compact) {
    return drawAcCabinetPortraitV11(block, "COFFRET AC MONO");
  }
  return `<g class="es-device es-device-ac" data-block-id="${esc(block.id || "")}">
    <rect x="${block.x}" y="${block.y}" width="${block.width}" height="${block.height}" fill="#ffffff" stroke="#0f172a" stroke-width="1.5"></rect>
    <text x="${block.x + (compact ? 4 : 14)}" y="${block.y + (compact ? 7 : 30)}" font-size="${compactSize(compact, 13, 3.0)}" font-weight="600" fill="#0f172a">COFFRET AC MONO</text>
    <text x="${block.x + (compact ? 4 : 14)}" y="${block.y + (compact ? 14 : 56)}" font-size="${compactSize(compact, 11, 2.3)}" fill="#0f172a">ID1 / QAC1</text>
    <text x="${block.x + (compact ? 4 : 14)}" y="${block.y + (compact ? 21 : 78)}" font-size="${compactSize(compact, 11, 2.3)}" fill="#0f172a">SPD1 Type 2</text>
    <text x="${block.x + (compact ? 4 : 14)}" y="${block.y + (compact ? 28 : 144)}" font-size="${compactSize(compact, 10, 2.2)}" fill="#0f172a">${esc(block.label || "-")}</text>
  </g>`;
}

function drawAcCabinetTriV10(block = {}) {
  const compact = block.compact === true;
  if (compact) {
    return drawAcCabinetPortraitV11(block, "COFFRET AC TRI");
  }
  return `<g class="es-device es-device-ac" data-block-id="${esc(block.id || "")}">
    <rect x="${block.x}" y="${block.y}" width="${block.width}" height="${block.height}" fill="#ffffff" stroke="#0f172a" stroke-width="1.5"></rect>
    <text x="${block.x + 4}" y="${block.y + 7}" font-size="${compactSize(compact, 13, 3.0)}" font-weight="600" fill="#0f172a">COFFRET AC TRI</text>
    <text x="${block.x + 4}" y="${block.y + 14}" font-size="${compactSize(compact, 11, 2.3)}" fill="#0f172a">ID1 / QAC1</text>
    <text x="${block.x + 4}" y="${block.y + 20}" font-size="${compactSize(compact, 11, 2.3)}" fill="#0f172a">SPD1 Type 2</text>
    <text x="${block.x + 4}" y="${block.y + block.height - 3}" font-size="${compactSize(compact, 10, 2.2)}" fill="#0f172a">${esc(block.label || "-")}</text>
  </g>`;
}

function drawMainBoardV10(block = {}) {
  const compact = block.compact === true;
  if (compact) {
    const f = PORTRAIT_FONT_V11;
    return `<g class="es-device es-device-board" data-block-id="${esc(block.id || "")}">
    <rect x="${block.x}" y="${block.y}" width="${block.width}" height="${block.height}" fill="#ffffff" stroke="#0f172a" stroke-width="0.45"></rect>
    <text x="${block.x + 4}" y="${block.y + 7.6}" font-size="${f.title}" font-weight="700" fill="#0f172a">TABLEAU PRINCIPAL</text>
    <text x="${block.x + 4}" y="${block.y + 14.4}" font-size="${f.small}" fill="#0f172a">Départs protégés</text>
    <line x1="${block.x + 4}" y1="${block.y + block.height - 4}" x2="${block.x + block.width - 4}" y2="${block.y + block.height - 4}" stroke="#0f172a" stroke-width="0.45"></line>
  </g>`;
  }
  return `<g class="es-device es-device-board" data-block-id="${esc(block.id || "")}">
    <rect x="${block.x}" y="${block.y}" width="${block.width}" height="${block.height}" fill="#ffffff" stroke="#0f172a" stroke-width="0.45"></rect>
    <text x="${block.x + 4}" y="${block.y + 7}" font-size="${compactSize(compact, 12, 3.0)}" font-weight="600" fill="#0f172a">TABLEAU PRINCIPAL</text>
    <text x="${block.x + 4}" y="${block.y + 17}" font-size="${compactSize(compact, 10, 2.3)}" fill="#0f172a">Départs protégés</text>
    <line x1="${block.x + 4}" y1="${block.y + block.height - 4}" x2="${block.x + block.width - 4}" y2="${block.y + block.height - 4}" stroke="#0f172a" stroke-width="0.45"></line>
  </g>`;
}

function drawAgcpV10(block = {}) {
  const compact = block.compact === true;
  const inset = compact ? 4 : 14;
  return `<g class="es-device es-device-agcp" data-block-id="${esc(block.id || "")}">
    <rect x="${block.x}" y="${block.y}" width="${block.width}" height="${block.height}" fill="#ffffff" stroke="#0f172a" stroke-width="1.3"></rect>
    <line x1="${block.x + inset}" y1="${block.y + block.height / 2}" x2="${block.x + block.width - inset}" y2="${block.y + block.height / 2}" stroke="#0f172a" stroke-width="${compact ? 0.42 : 2}"></line>
    <text x="${block.x + block.width / 2}" y="${block.y + 5}" font-size="${compactSize(compact, 11, 2.5)}" font-weight="600" text-anchor="middle" fill="#0f172a">AGCP</text>
  </g>`;
}

function drawLinkyV10(block = {}) {
  const compact = block.compact === true;
  const cx = block.x + block.width / 2;
  const cy = compact ? block.y + block.height * 0.62 : block.y + block.height / 2;
  const radius = compact ? block.height * 0.26 : 19;
  const handLength = compact ? radius * 0.8 : 11;
  return `<g class="es-device es-device-linky" data-block-id="${esc(block.id || "")}">
    <rect x="${block.x}" y="${block.y}" width="${block.width}" height="${block.height}" fill="#ffffff" stroke="#0f172a" stroke-width="${compact ? 0.6 : 1.3}"></rect>
    <circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="#0f172a" stroke-width="${compact ? 0.5 : 1.6}"></circle>
    <line x1="${cx}" y1="${cy}" x2="${cx + handLength}" y2="${cy - (compact ? radius * 0.6 : 8)}" stroke="#0f172a" stroke-width="${compact ? 0.42 : 1.5}"></line>
    <text x="${cx}" y="${block.y + (compact ? 5 : 3)}" font-size="${compactSize(compact, 11, PORTRAIT_FONT_V11.label)}" font-weight="700" text-anchor="middle" fill="#0f172a">LINKY</text>
  </g>`;
}

function drawEarthBusV10(symbol = {}) {
  return `<g class="es-earth-bus" data-symbol-id="${esc(symbol.id || "")}">
    <line x1="${symbol.x1}" y1="${symbol.y}" x2="${symbol.x2}" y2="${symbol.y}" stroke="#218a42" stroke-width="2.4" data-circuit-id="earth-bus"></line>
  </g>`;
}

function drawGridSymbolV10(symbol = {}) {
  const compact = symbol?.compact === true;
  const x = Number(symbol.x || 170);
  const y = Number(symbol.y || 251);
  const radius = compact ? 6 : 13;
  const labelX = Number(symbol.labelX || x + 9);
  return `<g class="es-grid-symbol" data-symbol-id="${esc(symbol.id || "")}">
    <circle cx="${x}" cy="${y}" r="${radius}" fill="none" stroke="#0f172a" stroke-width="${compact ? 0.5 : 1.5}"></circle>
    <line x1="${x - (compact ? 9 : 18)}" y1="${y}" x2="${x - radius}" y2="${y}" stroke="#0f172a" stroke-width="${compact ? 0.42 : 1.5}"></line>
    <line x1="${x + radius}" y1="${y}" x2="${x + (compact ? 9 : 18)}" y2="${y}" stroke="#0f172a" stroke-width="${compact ? 0.42 : 1.5}"></line>
    <text x="${labelX}" y="${y + (compact ? 1.2 : 4)}" font-size="${compact ? PORTRAIT_FONT_V11.label : 10}" font-weight="700" fill="#0f172a">RÉSEAU</text>
  </g>`;
}

function renderSymbols(symbols = [], compact = false) {
  return (Array.isArray(symbols) ? symbols : []).map((symbol) => {
    if (symbol?.kind === "panel-module-v10") {
      return drawPanelModuleV10(symbol);
    }
    if (symbol?.kind === "earth-bus") {
      return drawEarthBusV10(symbol);
    }
    if (symbol?.kind === "grid") {
      return drawGridSymbolV10({ ...symbol, compact });
    }
    return "";
  }).join("");
}

function renderBlocks(blocks = []) {
  return (Array.isArray(blocks) ? blocks : []).map((block) => {
    switch (block?.kind) {
      case "roofStringGroup":
        return drawRoofStringGroupV10(block);
      case "dcCabinet":
        return drawDcCabinetV10(block);
      case "deyeInverter":
        return drawDeyeInverterV10(block);
      case "batteryCabinet":
        return drawBatteryCabinetV10(block);
      case "batteryModule":
        return drawBatteryModuleV10(block);
      case "acCabinetMono":
        return drawAcCabinetMonoV10(block);
      case "acCabinetTri":
        return drawAcCabinetTriV10(block);
      case "mainBoard":
        return drawMainBoardV10(block);
      case "agcp":
        return "";
      case "linky":
        return drawLinkyV10(block);
      default:
        return "";
    }
  }).join("");
}

function buildPortraitVisualModel(blocks = [], symbols = [], renderStrings = [], panelInfo = {}) {
  const visualBlocks = blocks.map((block) => ({ ...block, compact: true }));
  const stringBlocks = visualBlocks
    .filter((block) => block.kind === "roofStringGroup")
    .sort((left, right) => String(left.stringId || left.id).localeCompare(String(right.stringId || right.id), undefined, { numeric: true }));
  const columnCount = Math.max(1, Math.min(3, stringBlocks.length || renderStrings.length || 1));
  const layout = buildPortraitLayoutV11(stringBlocks.length > 0);
  const stringsZone = layout.blocks.strings;
  const gap = columnCount === 1 ? 0 : 8;
  const stringWidth = (stringsZone.width - gap * (columnCount - 1)) / columnCount;
  const stringX = (index) => stringsZone.x + index * (stringWidth + gap);
  stringBlocks.forEach((block, index) => {
    block.x = stringX(index % columnCount);
    block.y = stringsZone.y;
    block.width = stringWidth;
    block.height = stringsZone.height;
    const source = renderStrings.find((entry) => String(entry?.stringId || "") === String(block.stringId || "") || String(entry?.label || "").trim().startsWith(`${block.stringId} `)) || {};
    const sourceProduct = source.panelProduct || source.product || {};
    block.panelManufacturer = source.panelManufacturer || source.panelBrand || source.brand || panelInfo.brand || panelInfo.manufacturer || sourceProduct.brand || sourceProduct.manufacturer || "";
    block.panelModel = source.panelModel || source.panelReference || source.model || panelInfo.model || panelInfo.designation || panelInfo.reference || sourceProduct.model || sourceProduct.designation || sourceProduct.reference || "";
    block.panelPowerWp = source.panelPowerWp || source.powerWp || panelInfo.powerWp || panelInfo.powerW || panelInfo.power || sourceProduct.powerWp || sourceProduct.powerW || sourceProduct.power || "";
  });
  const fixed = layout.blocks;
  visualBlocks.forEach((block) => {
    const target = block.kind === "roofStringGroup" ? null : fixed[block.id];
    if (target) {
      block.x = target.x;
      block.y = target.y;
      block.width = target.width;
      block.height = target.height;
    }
    if (block.id === "inverter") {
      block.product = panelInfo.inverterProduct || panelInfo.inverter || block.product || {};
      block.phase = panelInfo.phase || block.phase || "";
    }
  });
  const visualSymbols = symbols.map((symbol) => ({ ...symbol }));
  const modulesByString = new Map();
  stringBlocks.forEach((block) => modulesByString.set(String(block.stringId || ""), block));
  visualSymbols
    .filter((symbol) => symbol.kind === "panel-module-v10")
    .forEach((symbol) => {
      const block = modulesByString.get(String(symbol.stringId || ""));
      if (!block) return;
      const stringSymbols = visualSymbols.filter((candidate) => candidate.kind === "panel-module-v10" && String(candidate.stringId || "") === String(symbol.stringId || ""));
      const moduleIndex = stringSymbols.indexOf(symbol);
      const perRow = stringSymbols.length > 6 ? 4 : Math.max(1, Math.ceil(Math.sqrt(stringSymbols.length)));
      const rows = Math.ceil(stringSymbols.length / perRow);
      const moduleWidth = 20;
      const moduleHeight = 9;
      const gapX = 3;
      const gapY = 1;
      const gridWidth = perRow * moduleWidth + (perRow - 1) * gapX;
      const gridHeight = rows * moduleHeight + (rows - 1) * gapY;
          const panelZoneTop = block.y + 22;
          const panelZoneBottom = block.y + block.height - 11;
      const panelZoneHeight = Math.max(1, panelZoneBottom - panelZoneTop);
      symbol.width = moduleWidth;
      symbol.height = moduleHeight;
      symbol.x = block.x + (block.width - gridWidth) / 2 + (moduleIndex % perRow) * (moduleWidth + gapX);
      symbol.y = panelZoneTop + Math.max(0, (panelZoneHeight - gridHeight) / 2) + Math.floor(moduleIndex / perRow) * (moduleHeight + gapY);
    });
  visualSymbols.forEach((symbol) => {
    if (symbol.kind === "grid") {
      symbol.x = layout.gridX;
      symbol.y = layout.blocks.linky.y + layout.blocks.linky.height / 2;
      symbol.labelX = layout.gridX + 9;
    }
    if (symbol.kind === "earth-bus") {
      symbol.x1 = layout.earthBusX1;
      symbol.x2 = layout.earthBusX2;
      symbol.y = layout.earthBusY;
    }
  });
  return { blocks: visualBlocks, symbols: visualSymbols, stringBlocks, layout };
}

function drawMpptPair({ index, sourceX, targetX, sourceY, targetY, polarityGap = 18, targetGap = 9 }) {
  return [
    { id: `dc-mppt-plus-${index}`, stroke: "#c62828", width: 0.5, points: [{ x: sourceX, y: sourceY }, { x: targetX - targetGap, y: targetY }] },
    { id: `dc-mppt-minus-${index}`, stroke: "#111827", width: 0.5, points: [{ x: sourceX + polarityGap, y: sourceY }, { x: targetX + targetGap, y: targetY }] }
  ];
}

function buildPortraitVisualPaths(model = {}) {
  const blocks = model.blocks || [];
  const strings = model.stringBlocks || [];
  const layout = model.layout || buildPortraitLayoutV11(strings.length > 0);
  const byId = new Map(blocks.map((block) => [String(block.id || ""), block]));
  const dc = byId.get("dc") || layout.blocks.dc;
  const inverter = byId.get("inverter") || layout.blocks.inverter;
  const battery = byId.get("battery") || null;
  const batteryModule = byId.get("battery-module") || null;
  const ac = byId.get("ac") || layout.blocks.ac;
  const table = byId.get("table") || layout.blocks.table;
  const linky = byId.get("linky") || layout.blocks.linky;
  const earthY = layout.earthBusY;
  const laneY = dc.y - 6;
  const paths = [];
  strings.forEach((block, index) => {
    const sourceX = block.x + block.width / 2 - 2;
    const targetX = dc.x + dc.width * (index % 2 === 0 ? 0.22 : 0.72);
    paths.push({ id: `pv-dc-plus-${index + 1}`, stroke: "#c62828", width: 0.5, points: [{ x: sourceX, y: block.y + block.height }, { x: sourceX, y: laneY }, { x: targetX, y: laneY }, { x: targetX, y: dc.y }] });
    paths.push({ id: `pv-dc-minus-${index + 1}`, stroke: "#111827", width: 0.5, points: [{ x: sourceX + 4, y: block.y + block.height }, { x: sourceX + 4, y: laneY + 2 }, { x: targetX + 4, y: laneY + 2 }, { x: targetX + 4, y: dc.y }] });
    const mpptX = inverter.x + inverter.width * (index % 2 === 0 ? 0.26 : 0.72);
    paths.push(...drawMpptPair({ index: index + 1, sourceX: mpptX - 6, targetX: mpptX, sourceY: dc.y + dc.height, targetY: inverter.y, polarityGap: 12, targetGap: 6 }));
  });
  if (battery && inverter) {
    const plusY = battery.y + layout.batteryPortPlus;
    const minusY = battery.y + layout.batteryPortMinus;
    const fromX = inverter.x + inverter.width;
    const toX = battery.x;
    paths.push({ id: "battery-to-inverter-plus", stroke: "#c62828", width: 0.5, label: "2 × 50 mm²", labelX: (fromX + toX) / 2, labelY: plusY - 4.5, labelAnchor: "middle", points: [{ x: fromX, y: plusY }, { x: toX, y: plusY }] });
    paths.push({ id: "battery-to-inverter-minus", stroke: "#111827", width: 0.5, points: [{ x: fromX, y: minusY }, { x: toX, y: minusY }] });
    if (batteryModule) {
      const centerX = battery.x + battery.width / 2;
      const plusX = centerX - 18;
      const minusX = centerX + 18;
      const topY = battery.y + battery.height;
      const bottomY = batteryModule.y;
      paths.push({ id: "battery-plus", stroke: "#c62828", width: 0.5, label: "2 × 50 mm²", labelX: centerX, labelY: (topY + bottomY) / 2 + 1, labelAnchor: "middle", points: [{ x: plusX, y: topY }, { x: plusX, y: bottomY }] });
      paths.push({ id: "battery-minus", stroke: "#111827", width: 0.5, points: [{ x: minusX, y: topY }, { x: minusX, y: bottomY }] });
    }
  }
  if (inverter && ac && table && linky) {
    const columnX = inverter.x + inverter.width / 2;
    const linkyCenterX = linky.x + linky.width / 2;
    const linkyCenterY = linky.y + linky.height / 2;
    paths.push({ id: "ac-main", stroke: "#1f4a95", width: 0.5, points: [
      { x: columnX, y: inverter.y + inverter.height },
      { x: columnX, y: ac.y },
      { x: columnX, y: ac.y + ac.height },
      { x: columnX, y: table.y },
      { x: columnX, y: table.y + table.height },
      { x: linkyCenterX, y: table.y + table.height },
      { x: linkyCenterX, y: linky.y },
      { x: linkyCenterX, y: linkyCenterY },
      { x: linky.x + linky.width, y: linkyCenterY },
      { x: layout.gridX - 9, y: linkyCenterY }
    ] });
  }
  paths.push({ id: "earth-bus", stroke: "#218a42", width: 0.45, points: [{ x: layout.earthBusX1, y: earthY }, { x: layout.earthBusX2, y: earthY }] });
  [dc, inverter, ac].filter(Boolean).forEach((block) => {
    const laneX = block.x + (layout.earthLanes[String(block.id || "")] ?? 10);
    paths.push({ id: `earth-portrait-${block.id}`, stroke: "#218a42", width: 0.45, points: [{ x: laneX, y: block.y + block.height }, { x: laneX, y: earthY }] });
  });
  return paths;
}

function renderPath(path = {}, compact = false, includeLabels = false) {
  const points = Array.isArray(path?.points) ? path.points : [];
  if (points.length < 2) {
    return "";
  }
  const d = points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
  const hasPolarity = includeLabels && String(path?.polarity || "").trim();
    const polarityLabel = hasPolarity
      ? `<text x="${points[0].x + 4}" y="${points[0].y - (compact ? 1 : 4) + Number(path.polarityLabelOffsetY || 0)}" font-size="${compact ? 2.4 : 10}" font-weight="700" fill="${esc(path.stroke || "#111111")}">${esc(path.polarity)}</text>`
    : "";
  const labelX = Number(path?.labelX || 0);
  const labelY = Number(path?.labelY || 0);
    const labelFontSize = compact ? 2.1 : 11;
  const labelWidth = estimateTextWidth(path?.label || "", labelFontSize) + (compact ? 5 : 16);
  const labelSvg = includeLabels && path?.label && labelX > 0 && labelY > 0
    ? `<rect x="${labelX - (compact ? 2 : 6)}" y="${labelY - (compact ? 3 : 14)}" width="${labelWidth}" height="${compact ? 5 : 18}" rx="${compact ? 0.7 : 2}" ry="${compact ? 0.7 : 2}" fill="#ffffff" stroke="#d8e1de" stroke-width="${compact ? 0.25 : 0.8}"></rect><text x="${labelX}" y="${labelY}" font-size="${compact ? 2.3 : 11.4}" font-weight="700" fill="#111827" stroke="#ffffff" stroke-width="${compact ? 0.35 : 1.2}" paint-order="stroke">${esc(path.label)}</text>`
    : "";
  const pathId = String(path?.id || "");
  const strokeWidth = compact
    ? (pathId.startsWith("earth-") ? 0.45 : 0.5)
    : Number(path.width || 2);
  return `<g class="es-path" data-path-id="${esc(pathId)}" data-circuit-id="${esc(pathId)}">
    <path d="${d}" fill="none" stroke="${esc(path.stroke || "#111111")}" stroke-width="${strokeWidth}" stroke-linejoin="miter" stroke-linecap="square" data-circuit-id="${esc(pathId)}"></path>
    ${polarityLabel}
    ${labelSvg}
  </g>`;
}

function renderPathLayer(paths = [], compact = false, predicate = () => true) {
  return paths.filter(predicate).map((path) => renderPath(path, compact, false)).join("");
}

function buildSimplifiedAcPath(blocks = [], compact = false) {
  if (!compact) {
    return null;
  }
  const inverter = blocks.find((block) => block.id === "inverter");
  const ac = blocks.find((block) => block.id === "ac");
  const table = blocks.find((block) => block.id === "table");
  const agcp = blocks.find((block) => block.id === "agcp");
  const linky = blocks.find((block) => block.id === "linky");
  if (!inverter || !ac || !table || !agcp || !linky) {
    return null;
  }
  const centerX = (block) => block.x + block.width / 2;
  const agcpCenterX = centerX(agcp);
  const linkyCenterX = centerX(linky);
  return {
    id: "ac-main",
    stroke: "#0f5132",
    width: 0.5,
    points: [
      { x: centerX(inverter), y: inverter.y + inverter.height },
      { x: centerX(inverter), y: ac.y },
      { x: centerX(ac), y: ac.y + ac.height },
      { x: centerX(ac), y: table.y },
      { x: centerX(table), y: table.y },
      { x: centerX(table), y: table.y + table.height },
      { x: centerX(table), y: agcp.y - 4 },
      { x: agcpCenterX, y: agcp.y - 4 },
      { x: agcpCenterX, y: agcp.y },
      { x: agcpCenterX, y: agcp.y + agcp.height + 4 },
      { x: linkyCenterX, y: agcp.y + agcp.height + 4 },
      { x: linkyCenterX, y: linky.y },
      { x: linkyCenterX, y: linky.y + linky.height + 4 },
      { x: 181, y: linky.y + linky.height + 4 },
      { x: 181, y: 245 }
    ]
  };
}

function buildSimplifiedPortraitPaths(paths = [], blocks = []) {
  const kept = paths.filter((path) => {
    const id = String(path?.id || "");
    return /^(pv-dc|dc-mppt|battery-(?:plus|minus)|battery-to-inverter(?:-(?:plus|minus))?|earth-portrait-|earth-\d+)/.test(id);
  });
  const acPath = buildSimplifiedAcPath(blocks, true);
  if (acPath) {
    kept.push(acPath);
  }
  return kept;
}

function renderPathLabels(paths = [], compact = false) {
  return paths.map((path) => {
    const points = Array.isArray(path?.points) ? path.points : [];
    if (points.length < 2) {
      return "";
    }
    const pathLabelCompact = String(path?.label || "").trim();
    if (compact) {
      const compactX = Number(path?.labelX || 0);
      const compactY = Number(path?.labelY || 0);
      if (!pathLabelCompact || compactX <= 0 || compactY <= 0) {
        return "";
      }
      return `<text x="${compactX}" y="${compactY}" font-size="${PORTRAIT_FONT_V11.cable}" font-weight="700" text-anchor="${esc(path.labelAnchor || "middle")}" fill="#111827">${esc(pathLabelCompact)}</text>`;
    }
    const hasPolarity = String(path?.polarity || "").trim();
    const polarityLabel = hasPolarity
      ? `<text x="${points[0].x + 4}" y="${points[0].y - (compact ? 1 : 4) + Number(path.polarityLabelOffsetY || 0)}" font-size="${compact ? 2.4 : 10}" font-weight="700" fill="${esc(path.stroke || "#111111")}">${esc(path.polarity)}</text>`
      : "";
    const labelX = Number(path?.labelX || 0);
    const labelY = Number(path?.labelY || 0);
    const pathLabel = String(path?.label || "").trim();
    const isBatterySectionLabel = String(path?.id || "") === "battery-plus" && pathLabel === "2 × 50 mm²";
    if (/^S\d+\s*(?:[-→>]|->)\s*MPPT\s*\d+/i.test(pathLabel)
      || /^\d+G\?/i.test(pathLabel)
      || /^5G\?/i.test(pathLabel)
      || /^2\s*[x×]\s*4\s*mm(?:2|²)$/i.test(pathLabel)) {
      return polarityLabel;
    }
    if (!path?.label || labelX <= 0 || labelY <= 0) {
      return polarityLabel;
    }
    if (isBatterySectionLabel) {
      return `${polarityLabel}<text x="${labelX}" y="${labelY}" font-size="${compact ? 2.4 : 11.4}" font-weight="700" text-anchor="middle" fill="#111827">${esc(path.label)}</text>`;
    }
      const labelFontSize = compact ? 2.1 : 11;
    const labelWidth = estimateTextWidth(path.label, labelFontSize) + (compact ? 5 : 16);
    return `${polarityLabel}<rect x="${labelX - (compact ? 2 : 6)}" y="${labelY - (compact ? 3 : 14)}" width="${labelWidth}" height="${compact ? 5 : 18}" rx="${compact ? 0.7 : 2}" ry="${compact ? 0.7 : 2}" fill="#ffffff" stroke="none"></rect><text x="${labelX}" y="${labelY}" font-size="${compact ? 2.1 : 11.4}" font-weight="500" fill="#111827" stroke="#ffffff" stroke-width="${compact ? 0.35 : 1.2}" paint-order="stroke">${esc(path.label)}</text>`;
  }).join("");
}

function normalizePortraitStrokeWidths(markup = "") {
  return markup.replace(/stroke-width="([0-9]+(?:\.[0-9]+)?)"/g, (_match, raw) => {
    const width = Number(raw);
    if (!Number.isFinite(width) || width <= 0.7) {
      return `stroke-width="${raw}"`;
    }
    return `stroke-width="0.55"`;
  });
}

function renderTexts(texts = [], compact = false, portraitLayout = null) {
  const entries = Array.isArray(texts) ? texts : [];
  if (compact) {
    // V11: en A4 portrait seuls les libelles de page sont conserves, places par la composition.
    const layout = portraitLayout || buildPortraitLayoutV11(false);
    const nodes = [];
    if (entries.some((entry) => String(entry?.text || "").trim().toUpperCase().startsWith("STRINGS NON DEFINIS"))) {
      nodes.push(`<text x="${layout.blocks.strings.x + layout.blocks.strings.width / 2}" y="${layout.blocks.dc.y - 7}" font-size="3.4" font-weight="700" text-anchor="middle" fill="#b45309">STRINGS NON DÉFINIS</text>`);
    }
    if (entries.some((entry) => String(entry?.text || "").trim() === "BARRE PRINCIPALE PE / TERRE")) {
      nodes.push(`<text x="${layout.peLabelX}" y="${layout.peLabelY}" font-size="${PORTRAIT_FONT_V11.label}" font-weight="700" text-anchor="middle" fill="#0f172a">BARRE PRINCIPALE PE / TERRE</text>`);
    }
    return nodes.join("");
  }
  let cable4Index = 0;
  return entries
    .filter((text) => !/^(?:S\d+\s*)?(?:[-→>]|->)\s*MPPT\s*\d+/i.test(String(text?.text || "")))
    .filter((text) => !/^S\d+\s*(?:[-→>]|->)\s*MPPT\s*\d+/i.test(String(text?.text || "")))
    .filter((text) => !/^5G\?/i.test(String(text?.text || "")))
    .filter((text) => !/^\d+G\?/i.test(String(text?.text || "")))
    .filter((text) => !/^2\s*[x×]\s*4\s*mm(?:2|²)$/i.test(String(text?.text || "")))
    .filter((text) => !/^2\s*[x×]\s*50\s*mm(?:2|²)$/i.test(String(text?.text || "")))
    .map((text) => {
    const rawText = String(text.text || "");
    const isCable4 = /^2\s*x\s*4\s*mm2$/i.test(rawText.replace(/×/g, "x"));
    const isPeLabel = compact && rawText === "BARRE PRINCIPALE PE / TERRE";
    const cable4Position = isCable4 ? cable4Index++ : -1;
    const displayText = compact && rawText.startsWith("STRINGS NON DEFINIS")
      ? "STRINGS NON DEFINIS"
      : rawText;
    const fontSize = compact
      ? Math.min(2.8, Math.max(1.9, Number(text.fontSize || 2.2)))
      : Math.max(11.5, Number(text.fontSize || 12));
    const width = estimateTextWidth(displayText, fontSize) + (compact ? 2 : 12);
    const height = compact ? Math.max(5, Math.round(fontSize * 1.5)) : Math.max(18, Math.round(fontSize * 1.5));
    const x = isPeLabel ? 105 : (compact && cable4Position >= 0 ? (cable4Position % 2 === 0 ? 38 : 132) : Number(text.x || 0));
    const y = isPeLabel ? 269 : (compact && cable4Position >= 0 ? 94 : Number(text.y || 0));
    const anchor = resolveTextAnchorFromAlign(text.align);
    const textX = resolveLabelXByAnchor(x, width, anchor);
    if (isPeLabel) {
      return `<g class="es-safe-label"><text x="${x}" y="${y}" font-size="2.3" font-weight="700" fill="#0f172a" text-anchor="middle">${esc(displayText)}</text></g>`;
    }
    return `<g class="es-safe-label">
      <rect x="${x}" y="${y - height + (compact ? 1 : 4)}" width="${width}" height="${height}" rx="${compact ? 0.8 : 2}" ry="${compact ? 0.8 : 2}" fill="#ffffff" stroke="#d8e1de" stroke-width="${compact ? 0.25 : 0.8}"></rect>
      <text x="${textX}" y="${y}" font-size="${fontSize}" font-weight="${Math.max(600, Number(text.fontWeight || 600))}" fill="#0f172a" text-anchor="${anchor}" stroke="#ffffff" stroke-width="${compact ? 0.35 : 1.2}" paint-order="stroke">${esc(displayText)}</text>
    </g>`;
    }).join("");
}

export function renderElectricalSchemaSvgV1(scene = {}, options = {}) {
  console.info("[SCHEMA_RENDER_EXECUTED]", {
    renderer: "ElectricalSchemaSvgRendererV1",
    version: "V11-a4-composition",
    buildDate: "2026-08-26",
    projectId: scene?.meta?.projectId || null,
    sceneHeight: scene?.meta?.height || 1188,
    layoutMode: scene?.meta?.layoutMode || "landscape"
  });
  console.count("[RENDER_SVG_V10_CALL]");
  if (typeof window !== "undefined") {
    window.__SCTD_RENDER_SVG_V10_CALL_COUNT__ = Number(window.__SCTD_RENDER_SVG_V10_CALL_COUNT__ || 0) + 1;
  }
  console.trace("[RENDER_SVG_V10_CALL_STACK]", {
    electricalStringsCount: Array.isArray(scene?.renderStrings) ? scene.renderStrings.length : 0,
    projectId: scene?.meta?.projectId || null,
    options,
    source: scene?.meta?.layoutMode || null
  });
  const isPortrait = scene?.meta?.layoutMode === "a4-portrait";
  const width = isPortrait ? 210 : Number(scene?.meta?.width || 1680);
  const height = isPortrait ? 297 : Number(scene?.meta?.height || 1188);
  const blocks = Array.isArray(scene?.blocks) ? scene.blocks : [];
  const paths = Array.isArray(scene?.paths) ? scene.paths : [];
  const texts = Array.isArray(scene?.texts) ? scene.texts : [];
  const symbols = Array.isArray(scene?.symbols) ? scene.symbols : [];
  const renderStrings = Array.isArray(scene?.renderStrings) ? scene.renderStrings : [];
  const renderStringIds = new Set(renderStrings.map((stringEntry) => `S${Number(stringEntry?.index || 0)}`));
  const renderableBlocks = blocks.filter((block) => block?.kind !== "roofStringGroup" || renderStringIds.has(String(block?.stringId || "")));
  const renderableSymbols = symbols.filter((symbol) => symbol?.kind !== "panel-module-v10" || renderStringIds.has(String(symbol?.stringId || "")));
  const obstacles = Array.isArray(scene?.obstacles) ? scene.obstacles : [];
  const showRouting = options?.showRouting === true;
  const title = `Schéma unifilaire SCTD - projet ${String(scene?.meta?.projectId || "")}`;
  const status = String(scene?.meta?.schemaStatus || "needs_validation");
  const staticMarker = scene?.meta?.staticMasterTest ? " | test statique master V10" : "";
  const pageMargin = isPortrait ? 12 : 38;
  const headerHeight = isPortrait ? 18 : 70;
  const titleSize = isPortrait ? 4 : 22;
  const subtitleSize = isPortrait ? 2.2 : 12;
  const meta = scene?.meta || {};
  const headerTitle = isPortrait
    ? "SCHÉMA UNIFILAIRE ÉLECTRIQUE"
    : "SCHÉMA UNIFILAIRE PHOTOVOLTAÏQUE - SCTD";
  const headerSubtitle = isPortrait
    ? [`Référence : ${String(meta.projectReference || meta.projectId || "-")} | Client : ${String(meta.clientName || "-")}`, `Puissance : ${String(meta.powerKwc || "-")} | Réseau : ${phaseLabel(meta.phase)}`]
    : `Chaîne PV -> Coffret DC -> Onduleur -> Coffret AC -> Tableau -> AGCP -> Linky -> Réseau | statut ${esc(status)}${esc(staticMarker)}`;

  const debugRoutingSvg = showRouting
    ? obstacles.map((item) => `<rect x="${item.x}" y="${item.y}" width="${item.width}" height="${item.height}" fill="rgba(0,0,0,0.02)" stroke="rgba(200,0,0,0.25)" stroke-width="0.7"></rect>`).join("")
    : "";

  const panelInfo = {
    ...resolveSceneProductV1(scene, "panel"),
    inverterProduct: resolveSceneProductV1(scene, "inverter"),
    phase: meta.phase || resolveSceneProductV1(scene, "inverter")?.phase || ""
  };
  const portraitModel = isPortrait
    ? buildPortraitVisualModel(renderableBlocks, renderableSymbols, renderStrings, panelInfo)
    : null;
  const visualBlocks = portraitModel ? portraitModel.blocks : renderableBlocks;
  const visualSymbols = portraitModel ? portraitModel.symbols : renderableSymbols;
  const activePaths = isPortrait
    ? buildPortraitVisualPaths(portraitModel)
      .filter((path) => renderStrings.length > 0 || !/^(pv-dc|dc-mppt)/.test(String(path?.id || "")))
      .filter((path) => !((String(path?.stroke || "").toLowerCase() === "#218a42" || String(path?.stroke || "").toLowerCase() === "green") && !String(path?.id || "").startsWith("earth-")))
    : paths;
  const componentsLayer = renderBlocks(visualBlocks);
  const symbolsLayer = isPortrait ? "" : renderSymbols(visualSymbols.filter((symbol) => symbol?.kind === "panel-module-v10"), isPortrait);
  const technicalSymbolsLayer = renderSymbols(visualSymbols.filter((symbol) => symbol?.kind !== "panel-module-v10" && symbol?.kind !== "earth-bus"), isPortrait);
  const dcWiresLayer = renderPathLayer(activePaths, isPortrait, (path) => /^(pv-dc|dc-mppt)/.test(String(path?.id || "")));
  const acWiresLayer = renderPathLayer(activePaths, isPortrait, (path) => String(path?.id || "") === "ac-main");
  const peWiresLayer = renderPathLayer(activePaths, isPortrait, (path) => String(path?.id || "").startsWith("earth-"));
  const otherWiresLayer = renderPathLayer(activePaths, isPortrait, (path) => !/^(pv-dc|dc-mppt|ac-main|earth-)/.test(String(path?.id || "")));
  const labelsLayer = `${renderTexts(texts, isPortrait, portraitModel?.layout || null)}${renderPathLabels(activePaths, isPortrait)}`;
  const svgMarkup = `<?xml version="1.0" encoding="UTF-8"?>
  <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}" data-render-strings="${renderStrings.length}">
    <rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"></rect>
    <rect x="${pageMargin}" y="${pageMargin}" width="${width - pageMargin * 2}" height="${headerHeight}" fill="none" stroke="#0f172a" stroke-width="${isPortrait ? 0.45 : 1.4}"></rect>
    <text x="${pageMargin + (isPortrait ? 4 : 20)}" y="${isPortrait ? 18 : 66}" font-size="${titleSize}" font-weight="700" fill="#0f172a">${esc(headerTitle)}</text>
    ${isPortrait
      ? `<text x="${pageMargin + 4}" y="${isPortrait ? 24 : 90}" font-size="${subtitleSize}" fill="#0f172a">${esc(headerSubtitle[0])}</text><text x="${pageMargin + 4}" y="27.5" font-size="${subtitleSize}" fill="#0f172a">${esc(headerSubtitle[1])}</text>`
      : `<text x="${pageMargin + 20}" y="90" font-size="${subtitleSize}" fill="#0f172a">${esc(headerSubtitle)}</text>`}
    <g id="dc-wires">${dcWiresLayer}</g>
    <g id="ac-wires">${acWiresLayer}</g>
    <g id="other-wires">${otherWiresLayer}</g>
    <g id="pe-wires">${peWiresLayer}</g>
    <g id="components">${componentsLayer}</g>
    <g id="symbols">${symbolsLayer}${technicalSymbolsLayer}</g>
    <g id="labels">${labelsLayer}</g>
    ${debugRoutingSvg}
  </svg>`;
  return isPortrait ? normalizePortraitStrokeWidths(svgMarkup) : svgMarkup;
}

function phaseLabel(value = "") {
  return String(value || "").toLowerCase() === "triphase" ? "TRIPHASE" : "MONOPHASE";
}
