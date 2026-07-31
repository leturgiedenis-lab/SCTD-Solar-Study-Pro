import { isQuoteVisibleInMainLists } from "../shared/quoteStatus.js";

const DP_STORAGE_PREFIX = "dp-mairie-v1";
const DP_LAST_KEY = `${DP_STORAGE_PREFIX}:last`;

const DP_TABS = [
  { key: "information", label: "Informations" },
  { key: "quote", label: "Devis lié" },
  { key: "location", label: "Localisation GPS" },
  { key: "cadastre", label: "Cadastre" },
  { key: "layout", label: "Calepinage" },
  { key: "photos", label: "Photos" },
  { key: "cerfa", label: "CERFA" },
  { key: "pieces", label: "Pièces DP" },
  { key: "preview", label: "Aperçu" },
  { key: "validation", label: "Validation" },
  { key: "history", label: "Historique" }
];

const PIECE_LABELS = ["DP1", "DP2", "DP3", "DP4", "DP5", "DP6", "DP7", "DP8", "DP11"];
const REQUIRED_PIECES = ["DP1", "DP2", "DP4", "DP5", "DP6", "DP7", "DP8", "DP11"];
const PREVIEW_PIECES = ["CERFA", "DP1", "DP2", "DP4", "DP6", "DP7", "DP8", "DP11"];
const PIECE_META = {
  CERFA: { title: "CERFA", subtitle: "Formulaire administratif officiel prérempli" },
  DP1: { title: "DP1 - Plan de situation", subtitle: "Plan de situation du terrain" },
  DP2: { title: "DP2 - Plan de masse cadastral", subtitle: "Plan de masse cadastral avec implantation" },
  DP4: { title: "DP4 - Plan des toitures", subtitle: "Plan des toitures avec calepinage photovoltaïque" },
  DP6: { title: "DP6 - Insertion paysagère", subtitle: "Insertion paysagère du projet" },
  DP7: { title: "DP7 - Photos proches", subtitle: "Photographies de l'environnement proche" },
  DP8: { title: "DP8 - Photos lointaines", subtitle: "Photographies de l'environnement lointain" },
  DP11: { title: "DP11 - Fiche technique", subtitle: "Fiche technique du panneau photovoltaïque" }
};

function clearElement(element) {
  while (element.firstChild) {
    element.removeChild(element.firstChild);
  }
}

function safeText(value, fallback = "-") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function safeNumber(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

function isQuoteEligibleForDp(quote, includeDrafts = false) {
  return isQuoteVisibleInMainLists(quote?.status || quote?.statusRaw, includeDrafts);
}

function formatMoneyFr2(value) {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(safeNumber(value));
}

function formatKwcFr2(value) {
  return `${safeNumber(value).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kWc`;
}

function formatDateFr(value) {
  if (!value) return "-";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return safeText(value, "-");
  return parsed.toLocaleString("fr-FR");
}

function formatPanelCount(value) {
  return `${Math.max(0, Math.round(safeNumber(value))).toLocaleString("fr-FR")}`;
}

function formatDateCell(value) {
  if (!value) {
    return { date: "-", time: "" };
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return { date: safeText(value, "-"), time: "" };
  }
  return {
    date: parsed.toLocaleDateString("fr-FR"),
    time: parsed.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
  };
}

function normalizeStatusCode(status) {
  return String(status || "BROUILLON").toUpperCase().trim();
}

function getStatusLabel(status) {
  const code = normalizeStatusCode(status);
  const map = {
    PIECES_A_PREPARER: "À compléter",
    DONNEES_INCOMPLETES: "À compléter",
    A_VERIFIER: "À vérifier",
    PRET_A_DEPOSER: "Prête à finaliser",
    VALIDE_INTERNE: "Prête à finaliser",
    CALEPINAGE_A_FAIRE: "À compléter",
    BROUILLON: "Brouillon",
    DEPOSE: "Déposé",
    GENERATED: "À vérifier",
    EN_ATTENTE_VALIDATION_VISUELLE: "À vérifier",
    READY: "Prête à finaliser",
    FINALISEE: "Finalisée",
    ARCHIVEE: "Archivée",
    ACCEPTEE: "Acceptée",
    REFUSEE: "Refusée"
  };
  return map[code] || safeText(status, "Brouillon");
}

function getFriendlyErrorMessage(rawMessage) {
  const message = String(rawMessage || "").trim();
  if (!message) return "";
  if (message.includes("DP_GPS_NOT_VALIDATED")) {
    return "Le point GPS du chantier n'est pas encore validé.";
  }
  if (message.includes("DP_CADASTRAL_PARCEL_NOT_VALIDATED")) {
    return "La parcelle cadastrale n'est pas encore validée.";
  }
  if (message.includes("DP_INPUTS_MISSING")) {
    return "Certaines informations sont necessaires avant de pouvoir generer la Declaration Prealable.";
  }
  return message;
}

function getPreviewPieceMeta(piece) {
  return PIECE_META[String(piece || "").toUpperCase()] || { title: String(piece || ""), subtitle: "Piece du dossier DP" };
}

function getPreviewStatusFromTechnicalStatus(technicalStatus) {
  const code = String(technicalStatus || "").toUpperCase();
  if (!code || code === "NON_GENERE") return { label: "A generer", token: "a-generer" };
  if (["GENERATING", "IN_PROGRESS", "PENDING"].includes(code)) return { label: "En cours", token: "en-cours" };
  if (["GENERATED", "READY", "AVAILABLE"].includes(code)) return { label: "Generee", token: "generee" };
  if (["NEEDS_REVIEW", "A_VERIFIER"].includes(code)) return { label: "A verifier", token: "a-verifier" };
  if (["VALIDATED", "CONFORME"].includes(code)) return { label: "Conforme", token: "conforme" };
  if (["NON_CONFORME", "REJECTED"].includes(code)) return { label: "Non conforme", token: "non-conforme" };
  if (["BLOCKED", "BLOQUEE"].includes(code)) return { label: "Bloquee", token: "bloquee" };
  return { label: "A generer", token: "a-generer" };
}

function getPreviewPieceStatus(dossier, piece) {
  const generated = dossier?.generated || {};
  const pieceStatuses = generated.dpPiecesStatus || {};
  const key = String(piece || "").toLowerCase();
  const visual = dossier?.validation?.visual || {};
  const decision = String(visual?.[`${key}Decision`] || "").toUpperCase();

  if (decision === "NON_CONFORME") return { label: "Non conforme", token: "non-conforme" };
  if (decision === "CONFORME") return { label: "Conforme", token: "conforme" };

  if (String(piece).toUpperCase() === "CERFA") {
    return generated?.cerfaPdfBase64
      ? { label: "Generee", token: "generee" }
      : { label: "A generer", token: "a-generer" };
  }

  const technical = String(pieceStatuses?.[piece]?.status || "").toUpperCase();
  if (technical) {
    return getPreviewStatusFromTechnicalStatus(technical);
  }
  if (piecePreviewExists(dossier, piece)) {
    return { label: "Generee", token: "generee" };
  }
  return { label: "A generer", token: "a-generer" };
}

function renderDossierSummaryCompact(dossier) {
  const checklist = evaluateDossierInputChecklist(dossier);
  const fields = [
    ["Client", safeText(dossier?.clientSnapshot?.fullName || dossier?.clientSnapshot?.name, "Non renseigne")],
    ["Adresse chantier", safeText(dossier?.quoteSnapshot?.address || dossier?.clientSnapshot?.address, "Non renseigne")],
    ["Devis", `${safeText(dossier?.quoteSnapshot?.reference, "Non renseigne")} - V${safeText(dossier?.quoteVersion || dossier?.quoteSnapshot?.quoteVersion || 1, "1")}`],
    ["Puissance", dossier?.quoteSnapshot?.powerKwc ? formatKwcFr2(dossier.quoteSnapshot.powerKwc) : "A completer"],
    ["Panneaux", dossier?.quoteSnapshot?.panelCount ? formatPanelCount(dossier.quoteSnapshot.panelCount) : "A completer"],
    ["Calepinage", checklist.items.find((item) => item.key === "layoutId")?.ok ? "Valide" : "A completer"],
    ["Version DP", getStatusLabel(dossier?.status || "BROUILLON")]
  ];

  const box = document.createElement("section");
  box.className = "dp-dossier-summary";
  const title = document.createElement("h4");
  title.textContent = "DOSSIER EN COURS";
  box.appendChild(title);
  const grid = document.createElement("div");
  grid.className = "dp-dossier-summary-grid";
  fields.forEach(([label, value]) => {
    const card = document.createElement("div");
    card.className = "dp-dossier-summary-card";
    const strong = document.createElement("strong");
    strong.textContent = label;
    const span = document.createElement("span");
    span.textContent = safeText(value, "Non renseigne");
    card.appendChild(strong);
    card.appendChild(span);
    grid.appendChild(card);
  });
  box.appendChild(grid);
  return box;
}

function getVisualValidationState(dossier) {
  const visual = dossier?.validation?.visual || {};
  return {
    dp1: visual.dp1 === true,
    dp2: visual.dp2 === true,
    dp4: visual.dp4 === true,
    dp1Decision: safeText(visual.dp1Decision, "").toUpperCase(),
    dp2Decision: safeText(visual.dp2Decision, "").toUpperCase(),
    dp4Decision: safeText(visual.dp4Decision, "").toUpperCase(),
    dp1Comment: safeText(visual.dp1Comment, ""),
    dp2Comment: safeText(visual.dp2Comment, ""),
    dp4Comment: safeText(visual.dp4Comment, ""),
    updatedAt: visual.updatedAt || null,
    updatedBy: visual.updatedBy || null
  };
}

function piecePreviewExists(dossier, key) {
  const delivery = dossier?.generated?.visualDelivery || {};
  const upper = String(key || "").toUpperCase();
  const lower = String(key || "").toLowerCase();
  return Boolean(delivery?.[`${lower}PdfBase64`] || delivery?.[`${lower}PngBase64`] || delivery?.[`${upper}PdfBase64`] || delivery?.[`${upper}PngBase64`]);
}

function isPieceVisualValidationComplete(dossier, key) {
  const visual = getVisualValidationState(dossier);
  const lower = String(key || "").toLowerCase();
  const decision = String(visual?.[`${lower}Decision`] || "").toUpperCase();
  const comment = String(visual?.[`${lower}Comment`] || "").trim();
  const checked = visual?.[lower] === true;
  return piecePreviewExists(dossier, key) && checked && decision === "CONFORME" && comment.length > 0;
}

function isVisualValidationComplete(dossier) {
  return ["dp1", "dp2", "dp4"].every((key) => isPieceVisualValidationComplete(dossier, key));
}

function getStatusClassToken(status) {
  return normalizeText(normalizeStatusCode(status)) || "brouillon";
}

function normalizeText(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function pointFromAny(value) {
  if (!value) return null;
  if (Array.isArray(value) && value.length >= 2) {
    const x = Number(value[0]);
    const y = Number(value[1]);
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
  }
  if (typeof value === "object") {
    const x = Number(value.x ?? value.lat ?? value.latitude ?? value.lon);
    const y = Number(value.y ?? value.lng ?? value.longitude ?? value.lon);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      return { x, y };
    }
  }
  return null;
}

function polygonFromAny(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => pointFromAny(entry))
    .filter((point) => point && Number.isFinite(point.x) && Number.isFinite(point.y));
}

function centroid(points) {
  const list = Array.isArray(points) ? points : [];
  if (!list.length) return null;
  let sx = 0;
  let sy = 0;
  let count = 0;
  list.forEach((point) => {
    const x = Number(point?.x);
    const y = Number(point?.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    sx += x;
    sy += y;
    count += 1;
  });
  if (!count) return null;
  return { x: sx / count, y: sy / count };
}

function bbox(points) {
  const list = Array.isArray(points) ? points : [];
  if (!list.length) return null;
  const xs = list.map((point) => Number(point.x)).filter(Number.isFinite);
  const ys = list.map((point) => Number(point.y)).filter(Number.isFinite);
  if (!xs.length || !ys.length) return null;
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys)
  };
}

function pointInPolygon(point, polygon) {
  const p = pointFromAny(point);
  const ring = polygonFromAny(polygon);
  if (!p || ring.length < 3) return false;
  const x = p.x;
  const y = p.y;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const xi = ring[i].x;
    const yi = ring[i].y;
    const xj = ring[j].x;
    const yj = ring[j].y;
    const intersects = ((yi > y) !== (yj > y))
      && (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi);
    if (intersects) inside = !inside;
  }
  return inside;
}

function mapSvgFromGeoContext(geo = {}) {
  const parcelCandidates = Array.isArray(geo.cadastralParcels) ? geo.cadastralParcels : [];
  const selectedGeometry = polygonFromAny(geo.selectedParcelGeometry);
  const roofPolygons = Array.isArray(geo.roofGeometries)
    ? geo.roofGeometries.map((roof) => polygonFromAny(roof?.points)).filter((ring) => ring.length)
    : [];
  const buildingPolygon = polygonFromAny(geo.buildingGeometry);
  const gpsPoint = pointFromAny({ x: geo.gpsLatitude, y: geo.gpsLongitude });

  const allPoints = [];
  parcelCandidates.forEach((parcel) => allPoints.push(...polygonFromAny(parcel?.geometry)));
  allPoints.push(...selectedGeometry);
  roofPolygons.forEach((roof) => allPoints.push(...roof));
  allPoints.push(...buildingPolygon);
  if (gpsPoint) allPoints.push(gpsPoint);

  const fullBounds = bbox(allPoints);
  if (!fullBounds) {
    return "";
  }

  const width = 900;
  const height = 520;
  const pad = 24;
  const dx = Math.max(fullBounds.maxX - fullBounds.minX, 1e-9);
  const dy = Math.max(fullBounds.maxY - fullBounds.minY, 1e-9);

  const toSvg = (point) => {
    const x = pad + ((point.x - fullBounds.minX) / dx) * (width - pad * 2);
    const y = height - pad - ((point.y - fullBounds.minY) / dy) * (height - pad * 2);
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  };

  const parcelPolys = parcelCandidates.map((parcel) => {
    const poly = polygonFromAny(parcel?.geometry || []);
    if (!poly.length) return "";
    return `<polygon points="${poly.map(toSvg).join(" ")}" fill="#d9f0d4" stroke="#2f7d32" stroke-width="1.4" opacity="0.55"></polygon>`;
  }).join("\n");

  const selectedPoly = selectedGeometry.length
    ? `<polygon points="${selectedGeometry.map(toSvg).join(" ")}" fill="#fff0b2" stroke="#cf7b00" stroke-width="3" opacity="0.85"></polygon>`
    : "";

  const roofSvg = roofPolygons.map((roof) => `<polygon points="${roof.map(toSvg).join(" ")}" fill="#ffd4a8" stroke="#bf5d00" stroke-width="2" opacity="0.85"></polygon>`).join("\n");
  const buildingSvg = buildingPolygon.length
    ? `<polygon points="${buildingPolygon.map(toSvg).join(" ")}" fill="#b9b2aa" stroke="#6c6257" stroke-width="1.5" opacity="0.95"></polygon>`
    : "";

  const gpsSvg = gpsPoint
    ? (() => {
      const [cx, cy] = toSvg(gpsPoint).split(",");
      return `<circle cx="${cx}" cy="${cy}" r="6" fill="#d40000" stroke="#7f0000" stroke-width="2"></circle>`;
    })()
    : "";

  return `
  <svg viewBox="0 0 ${width} ${height}" class="dp-geo-map-svg" role="img" aria-label="Carte de contrôle géographique">
    <rect x="0" y="0" width="${width}" height="${height}" fill="#eef3f7"></rect>
    ${parcelPolys}
    ${selectedPoly}
    ${buildingSvg}
    ${roofSvg}
    ${gpsSvg}
    <text x="20" y="24" fill="#0f2437" font-size="14" font-family="Arial">Contrôle géographique: GPS, toiture, bâtiment, parcelles</text>
  </svg>`;
}

function toOuiNon(value) {
  return value ? "OUI" : "NON";
}

function evaluateDossierInputChecklist(dossier) {
  const geo = dossier?.dpGeoContext || {};
  const validation = geo?.validation || {};
  const quote = dossier?.quoteSnapshot || {};
  const roofs = Array.isArray(geo.roofGeometries) ? geo.roofGeometries : [];
  const panelGeometries = Array.isArray(geo.panelGeometries) ? geo.panelGeometries : [];
  const panelCount = Math.max(Number(quote?.panelCount || 0), panelGeometries.length);
  const panelDimensionsOk = Boolean(
    Number.isFinite(Number(quote?.panelWidthM || quote?.panelWidth || quote?.moduleWidth))
    && Number.isFinite(Number(quote?.panelHeightM || quote?.panelHeight || quote?.moduleHeight))
  );
  const panelSheetOk = Boolean(
    Array.isArray(dossier?.technicalDocuments)
    && dossier.technicalDocuments.some((doc) => /fiche|datasheet|module|panneau/i.test(String(doc?.name || doc?.type || doc?.title || "")))
  );

  const items = [
    { key: "gps", label: "GPS chantier", ok: Number.isFinite(Number(geo.gpsLatitude)) && Number.isFinite(Number(geo.gpsLongitude)) },
    { key: "gpsValidated", label: "validation GPS", ok: validation.gpsValidated === true },
    { key: "parcelFound", label: "parcelle trouvée", ok: Array.isArray(geo.cadastralParcels) && geo.cadastralParcels.length > 0 },
    { key: "parcelValidated", label: "validation parcelle", ok: validation.cadastralValidated === true },
    { key: "roof", label: "toiture validée", ok: roofs.length > 0 },
    { key: "layoutId", label: "layoutId", ok: Boolean(dossier?.layoutId) },
    { key: "layoutVersion", label: "layoutVersion", ok: Number.isFinite(Number(dossier?.layoutVersion)) && Number(dossier?.layoutVersion) > 0 },
    { key: "panelCount", label: "nombre panneaux", ok: panelCount > 0 },
    { key: "panelDimensions", label: "dimensions panneaux", ok: panelDimensionsOk },
    { key: "linkedQuote", label: "devis lié", ok: Boolean(dossier?.quoteId || quote?.quoteId || quote?.reference) },
    { key: "panelSheet", label: "fiche panneau", ok: panelSheetOk }
  ];

  return {
    items,
    missing: items.filter((item) => !item.ok),
    ready: items.every((item) => item.ok)
  };
}

function projectStorageKey(projectId) {
  return `${DP_STORAGE_PREFIX}:${projectId}`;
}

function loadStoredProjects() {
  if (!window?.localStorage) return [];
  const rows = [];
  for (let index = 0; index < window.localStorage.length; index += 1) {
    const key = window.localStorage.key(index);
    if (!key || !key.startsWith(`${DP_STORAGE_PREFIX}:`) || key === DP_LAST_KEY) continue;
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        rows.push(parsed);
      }
    } catch {
      // ignore corrupted payloads
    }
  }
  return rows;
}

function saveStoredProject(payload) {
  if (!window?.localStorage || !payload?.projectId) return;
  const snapshot = {
    ...payload,
    updatedAt: new Date().toISOString(),
    version: Number(payload.version || 1)
  };
  window.localStorage.setItem(projectStorageKey(snapshot.projectId), JSON.stringify(snapshot));
  window.localStorage.setItem(DP_LAST_KEY, projectStorageKey(snapshot.projectId));
}

function getStoredProject(projectId) {
  if (!window?.localStorage || !projectId) return null;
  try {
    const raw = window.localStorage.getItem(projectStorageKey(projectId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function apiJson(path, options = {}) {
  const response = await fetch(path, {
    method: options.method || "GET",
    headers: {
      "Content-Type": "application/json",
      "X-SCTD-User-Id": "dp-mairie-ui",
      "X-SCTD-Permissions": "crm.clients.read,crm.clients.update,crm.clients.documents.read,crm.clients.documents.write,supplier.wattuneed.read"
    },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(String(body?.detail || `HTTP ${response.status}`));
  }
  return body;
}

function makeCard(title, bodyText, tone = "neutral") {
  const card = document.createElement("section");
  card.className = `dp-card dp-card--${tone}`;
  const heading = document.createElement("h4");
  heading.textContent = title;
  const body = document.createElement("p");
  body.textContent = bodyText;
  card.appendChild(heading);
  card.appendChild(body);
  return card;
}

function createStatusBadge(status) {
  const badge = document.createElement("span");
  badge.className = `dp-status dp-status--${getStatusClassToken(status)}`;
  badge.textContent = getStatusLabel(status);
  return badge;
}

function detectDossierStatus(dossier) {
  const generated = dossier?.generated;
  const cerfaVisible = Boolean(generated?.cerfaPdfBase64);
  const piecesStatus = dossier?.generated?.dpPiecesStatus || {};
  const hasBlockingPiece = REQUIRED_PIECES.some((piece) => {
    const pieceStatus = String(piecesStatus?.[piece]?.status || "").toUpperCase();
    return pieceStatus === "BLOCKED" || pieceStatus === "NEEDS_REVIEW";
  });
  if (!dossier?.quoteId) return "BROUILLON";
  if (!dossier?.layoutId) return "CALEPINAGE_A_FAIRE";
  if (!cerfaVisible) return "PIECES_A_PREPARER";
  if (hasBlockingPiece) return "A_VERIFIER";
  if (generated?.visualDelivery && !isVisualValidationComplete(dossier)) return "EN_ATTENTE_VALIDATION_VISUELLE";
  if (dossier?.depositReadiness?.readyToDeposit) return "PRET_A_DEPOSER";
  return "VALIDE_INTERNE";
}

function buildRowSearchBlob(row) {
  return normalizeText([
    row?.fullName,
    row?.company,
    row?.email,
    row?.phone,
    row?.address,
    row?.postalCode,
    row?.city,
    row?.projectReference,
    row?.clientReference,
    row?.reference
  ].join(" "));
}

function normalizeQuote(quote, fallbackProjectReference = "") {
  const totals = quote?.totals || quote?.quotationTotals || {};
  const quoteVersion = Number(quote?.quoteVersion || quote?.version || quote?.quote_version || quote?.revision || 1);
  const quoteId = quote?.quoteId || quote?.id || quote?.reference || quote?.quoteReference || fallbackProjectReference;
  const quoteNumber = quote?.quoteNumber || quote?.reference || quote?.quoteReference || quote?.id || "-";
  return {
    id: quoteId,
    quoteId,
    quoteNumber,
    reference: quoteNumber,
    version: quoteVersion,
    quoteVersion,
    date: quote?.date || quote?.createdAt || quote?.updatedAt || null,
    status: quote?.status || "draft",
    totalHt: safeNumber(totals.ht || totals.totalHt || quote?.totalHt),
    vat: safeNumber(totals.vat || totals.totalVat || quote?.totalVat),
    totalTtc: safeNumber(totals.ttc || totals.totalTtc || quote?.totalTtc),
    powerKwc: safeNumber(quote?.powerKwc || quote?.installedPowerKwp || quote?.power || quote?.summary?.powerKwc),
    panelCount: safeNumber(quote?.panelCount || quote?.summary?.panelCount),
    battery: Boolean(quote?.battery || quote?.withBattery),
    panelLabel: safeText(quote?.panelLabel || quote?.productName || quote?.panel || quote?.material),
    inverterLabel: safeText(quote?.inverterLabel || quote?.inverter || quote?.onduleur),
    batteryLabel: safeText(quote?.batteryLabel || quote?.battery || quote?.accumulator),
    address: safeText(quote?.siteAddress || quote?.address || quote?.chantierAddress),
    layoutId: quote?.layoutId || quote?.summary?.layoutId || quote?.layout?.id || null,
    layoutVersion: Number(quote?.layoutVersion || quote?.summary?.layoutVersion || quote?.layout?.version || 1)
  };
}

function normalizeClientRow(row) {
  return {
    clientId: row?.clientId || row?.id || "",
    projectId: row?.projectId || row?.project?.id || row?.projectReference || row?.clientReference || row?.id || "",
    projectReference: row?.projectReference || row?.reference || row?.clientReference || row?.projectId || "-",
    clientReference: row?.clientReference || row?.reference || row?.clientId || row?.id || "-",
    fullName: row?.fullName || `${row?.firstName || ""} ${row?.lastName || ""}`.trim() || "Client",
    firstName: row?.firstName || "",
    lastName: row?.lastName || "",
    company: row?.company || "",
    email: row?.email || "",
    phone: row?.phone || "",
    address: row?.address || "",
    postalCode: row?.postalCode || "",
    city: row?.city || "",
    status: row?.status || "PROSPECT",
    updatedAt: row?.updatedAt || null,
    installationPowerKwc: safeNumber(row?.installationPowerKwc || row?.powerKwc),
    remainingToPay: safeNumber(row?.remainingToPay),
    quotations: Array.isArray(row?.quotations) ? row.quotations.map((quote) => normalizeQuote(quote, row?.projectReference)) : [],
    supplierOrders: Array.isArray(row?.supplierOrders) ? row.supplierOrders : [],
    documents: Array.isArray(row?.documents) ? row.documents : [],
    sourceRow: row
  };
}

function extractProjectGeoContext(projectState = {}, clientRow = {}, quote = {}) {
  const layout = projectState?.calepinageV41 || projectState?.layoutV41 || {};
  const dpContext = projectState?.dpMairieV1 || {};
  const geoValidation = dpContext?.geoValidation || {};
  const cadastre = projectState?.cadastre || {};
  const site = projectState?.site || {};
  const gps = projectState?.gps || {};
  return {
    projectId: clientRow?.projectId || projectState?.projectId || "",
    clientId: clientRow?.clientId || projectState?.crm?.client?.clientId || "",
    quoteId: quote?.quoteId || quote?.id || quote?.reference || "",
    layoutId: quote?.layoutId || layout?.layoutId || layout?.id || clientRow?.projectId || "",
    layoutVersion: quote?.layoutVersion || layout?.version || 1,
    siteAddress: site?.address?.line1 || clientRow?.address || "",
    sitePostalCode: site?.address?.postalCode || clientRow?.postalCode || "",
    siteCity: site?.address?.city || clientRow?.city || "",
    gpsLatitude: gps?.latitude ?? cadastre?.latitude ?? null,
    gpsLongitude: gps?.longitude ?? cadastre?.longitude ?? null,
    gpsSource: gps?.status || "project_state",
    mapCenter: layout?.mapCenter || layout?.map?.center || null,
    mapZoom: layout?.mapZoom || layout?.map?.zoom || null,
    roofGeometries: Array.isArray(layout?.roofs) ? layout.roofs : Array.isArray(layout?.roofPolygons) ? layout.roofPolygons : [],
    panelGeometries: Array.isArray(layout?.panels) ? layout.panels : [],
    cadastralParcels: Array.isArray(cadastre?.parcels) ? cadastre.parcels : [],
    selectedParcel: cadastre?.selectedParcel || null,
    selectedParcelGeometry: cadastre?.selectedParcel?.geometry?.polygon || cadastre?.geometry?.polygon || cadastre?.polygon || [],
    parcelSection: cadastre?.selectedParcel?.section || cadastre?.section || "",
    parcelNumber: cadastre?.selectedParcel?.number || cadastre?.number || "",
    parcelArea: cadastre?.selectedParcel?.surface || cadastre?.surface || cadastre?.areaM2 || null,
    northBearing: site?.northDeg ?? 0,
    validation: {
      gpsValidated: geoValidation?.gpsValidated === true,
      gpsValidatedAt: geoValidation?.gpsValidatedAt || null,
      gpsValidatedBy: geoValidation?.gpsValidatedBy || null,
      cadastralValidated: geoValidation?.cadastralValidated === true,
      cadastralValidatedAt: geoValidation?.cadastralValidatedAt || null,
      cadastralValidatedBy: geoValidation?.cadastralValidatedBy || null
    }
  };
}

function buildDossierSnapshotFromSelection(clientRow, quote, folder = null) {
  const projectState = folder?.projectState || {};
  const quotation = projectState?.quotation || quote?.sourceQuote || {};
  const layout = projectState?.calepinageV41 || projectState?.layoutV41 || {};
  const installation = projectState?.installation || {};
  const clientInfo = folder?.clientInfo || projectState?.crm?.client || {};
  const geoContext = extractProjectGeoContext(projectState, clientRow, quote);

  return {
    id: clientRow.projectId,
    reference: clientRow.projectReference,
    clientId: clientRow.clientId,
    projectId: clientRow.projectId,
    quoteId: quote?.quoteId || quote?.id || quote?.reference || "",
    quoteVersion: quote?.quoteVersion || quote?.version || 1,
    layoutId: quote?.layoutId || layout?.layoutId || layout?.id || clientRow.projectId,
    layoutVersion: quote?.layoutVersion || layout?.version || 1,
    status: detectDossierStatus({ quoteId: quote?.id, layoutId: layout?.layoutId || layout?.id, generated: null }),
    currentVersion: 1,
    clientSnapshot: clientInfo,
    quoteSnapshot: quote,
    installationSnapshot: installation,
    layoutSnapshot: layout,
    cadastralData: projectState?.cadastre || {},
    dpGeoContext: geoContext,
    photos: Array.isArray(projectState?.photos) ? projectState.photos : [],
    technicalDocuments: Array.isArray(projectState?.documents) ? projectState.documents : [],
    cerfa: null,
    pieces: [],
    validation: { status: "BROUILLON", items: [] },
    depositReadiness: { status: "BLOCKED", blockers: ["DOSSIER_NON_GENERE"], readyToDeposit: false },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    createdBy: "dp-mairie-ui",
    updatedBy: "dp-mairie-ui",
    source: {
      clientReference: clientRow.clientReference,
      projectReference: clientRow.projectReference,
      quoteReference: quote?.quoteNumber || quote?.reference || "",
      folderProjectStateVersion: folder?.projectStateVersion || 0
    }
  };
}

function extractProjectQuotesFromFolder(folder, fallbackQuotes = []) {
  const projectState = folder?.projectState || {};
  const quotation = projectState?.quotation || {};
  const savedQuotes = Array.isArray(quotation?.savedQuotes) ? quotation.savedQuotes : [];
  const normalizedSaved = savedQuotes.map((item) => normalizeQuote(item, folder?.projectReference || ""));
  const merged = [...normalizedSaved];

  (Array.isArray(fallbackQuotes) ? fallbackQuotes : []).forEach((quote) => {
    const normalized = normalizeQuote(quote, folder?.projectReference || "");
    const key = `${normalized.quoteId || normalized.id}-${normalized.quoteVersion || normalized.version}`;
    if (!merged.some((entry) => `${entry.quoteId || entry.id}-${entry.quoteVersion || entry.version}` === key)) {
      merged.push(normalized);
    }
  });

  return merged.sort((a, b) => {
    const byVersion = Number(b.quoteVersion || b.version || 0) - Number(a.quoteVersion || a.version || 0);
    if (byVersion !== 0) return byVersion;
    return String(b.date || "").localeCompare(String(a.date || ""));
  });
}

export function createDpMairieWorkspace(options = {}) {
  const pageRoot = options.pageRoot;
  const getState = typeof options.getState === "function" ? options.getState : () => ({});
  const onOpenPage = typeof options.onOpenPage === "function" ? options.onOpenPage : () => {};
  const openStudyQuote = typeof options.openStudyQuote === "function" ? options.openStudyQuote : () => {};
  const openLayout = typeof options.openLayout === "function" ? options.openLayout : () => {};
  const openClient = typeof options.openClient === "function" ? options.openClient : () => {};

  const state = {
    loading: true,
    error: "",
    filter: "active",
    search: "",
    quoteSearch: "",
    includeDraftQuotes: false,
    archiveSearch: "",
    clients: [],
    dossiers: [],
    selectedClientId: "",
    selectedProjectId: "",
    selectedQuoteId: "",
    selectedDossierId: "",
    wizardOpen: false,
    wizardStep: 1,
    selectedClientRow: null,
    selectedProjectRow: null,
    selectedProjectQuotes: [],
    selectedQuote: null,
    selectedQuoteCandidate: null,
    selectedFolder: null,
    generated: null,
    activePieceDialog: null,
    activeTab: "information",
    lastPreviewUrl: "",
    showArchives: false,
    autoSaveLabel: ""
  };

  function setError(message) {
    state.error = String(message || "");
  }

  function markAutoSaved() {
    const now = new Date();
    state.autoSaveLabel = `Brouillon enregistré à ${now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`;
  }

  function saveAndRefreshDossiers(dossier) {
    if (!dossier) return;
    saveStoredProject(dossier);
    markAutoSaved();
    state.dossiers = loadStoredProjects();
  }

  function setWizardStep(step) {
    const dossier = getSelectedDossier();
    if (dossier) {
      saveAndRefreshDossiers(dossier);
    }
    state.wizardOpen = true;
    state.wizardStep = step;
    render();
  }

  function isArchivedStatus(status) {
    return normalizeStatusCode(status) === "ARCHIVEE";
  }

  function archiveDossier(dossier) {
    if (!dossier) return;
    dossier.status = "ARCHIVEE";
    dossier.archivedAt = new Date().toISOString();
    dossier.updatedAt = new Date().toISOString();
    dossier.updatedBy = "dp-mairie-ui";
    saveAndRefreshDossiers(dossier);
  }

  function restoreDossier(dossier) {
    if (!dossier) return;
    dossier.status = normalizeStatusCode(dossier.status) === "ARCHIVEE" ? "BROUILLON" : dossier.status;
    dossier.archivedAt = null;
    dossier.updatedAt = new Date().toISOString();
    dossier.updatedBy = "dp-mairie-ui";
    saveAndRefreshDossiers(dossier);
  }

  function downloadFromBase64(base64, fileName, mimeType) {
    const payload = String(base64 || "").trim();
    if (!payload) {
      setError("Aucun fichier à télécharger pour ce dossier.");
      render();
      return;
    }
    const link = document.createElement("a");
    link.href = `data:${mimeType};base64,${payload}`;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  function getPieceDocumentBase64(dossier, piece) {
    const generated = dossier?.generated || {};
    const delivery = generated.visualDelivery || {};
    const key = String(piece || "").toLowerCase();
    if (String(piece).toUpperCase() === "CERFA") {
      return generated.cerfaPdfBase64 || "";
    }
    return delivery?.[`${key}PdfBase64`] || "";
  }

  function getPieceThumbnailData(dossier, piece) {
    const generated = dossier?.generated || {};
    const delivery = generated.visualDelivery || {};
    const key = String(piece || "").toLowerCase();
    if (String(piece).toUpperCase() === "CERFA") {
      return null;
    }
    return delivery?.[`${key}PngBase64`] || null;
  }

  function getPieceStatusLabelSimple(dossier, piece) {
    const generated = dossier?.generated || {};
    const pieceStatuses = generated.dpPiecesStatus || {};
    if (String(piece).toUpperCase() === "CERFA") {
      return generated.cerfaPdfBase64 ? "Disponible" : "À générer";
    }
    return piecePreviewExists(dossier, piece)
      ? "Disponible"
      : safeText(pieceStatuses?.[piece]?.status, "À générer");
  }

  function openPieceDialog(piece) {
    state.activePieceDialog = String(piece || "").toUpperCase();
    render();
  }

  function closePieceDialog() {
    state.activePieceDialog = null;
    render();
  }

  function flattenQuoteCandidates(query = "") {
    const normalizedQuery = normalizeText(query);
    const rows = [];
    state.clients.forEach((client) => {
      const quotes = Array.isArray(client.quotations) ? client.quotations : [];
      quotes.forEach((quote) => {
        if (!isQuoteEligibleForDp(quote, state.includeDraftQuotes)) {
          return;
        }
        const entry = {
          client,
          quote,
          blob: normalizeText([
            client.fullName,
            client.address,
            quote.reference,
            quote.quoteNumber,
            quote.status
          ].join(" "))
        };
        rows.push(entry);
      });
    });

    loadStoredProjects().forEach((dossier) => {
      const quote = normalizeQuote(dossier?.quoteSnapshot || {}, dossier?.reference || "");
      if (!quote?.reference || quote.reference === "-") return;
      if (!isQuoteEligibleForDp(quote, state.includeDraftQuotes)) return;
      const client = {
        clientId: dossier?.clientId || "",
        projectId: dossier?.projectId || "",
        projectReference: dossier?.reference || "",
        fullName: dossier?.clientSnapshot?.fullName || dossier?.clientSnapshot?.name || "Client",
        address: dossier?.quoteSnapshot?.address || dossier?.clientSnapshot?.address || "",
        quotations: [quote]
      };
      rows.push({
        client,
        quote,
        blob: normalizeText([
          client.fullName,
          client.address,
          quote.reference,
          quote.quoteNumber,
          quote.status
        ].join(" "))
      });
    });

    if (!normalizedQuery) return rows;
    return rows.filter((entry) => entry.blob.includes(normalizedQuery));
  }

  function readAppCurrentProject() {
    const appState = getState() || {};
    return {
      projectReference: appState.projectReference || appState.project?.reference || "-",
      clientFullName: [appState.client?.firstName, appState.client?.lastName].filter(Boolean).join(" ") || appState.client?.fullName || "Client non renseigne",
      clientAddress: appState.client?.confirmedAddress || appState.client?.address || "-",
      quotePower: safeNumber(appState.quote?.totals?.powerKwp || appState.quotation?.summary?.powerKwc),
      quotePanelCount: safeNumber(appState.quote?.totals?.panelCount || appState.quotation?.summary?.panelCount),
      quoteVersion: appState.quote?.version || appState.quotation?.version || 1
    };
  }

  async function loadClients() {
    state.loading = true;
    state.error = "";
    render();
    try {
      const payload = await apiJson("/api/crm/clients/v1?page=1&page_size=200&sort_by=updatedAt&sort_dir=desc");
      const rows = Array.isArray(payload?.rows) ? payload.rows : [];
      state.clients = rows.map(normalizeClientRow);
      state.dossiers = loadStoredProjects();
      const lastDossier = window?.localStorage?.getItem(DP_LAST_KEY);
      if (lastDossier) {
        const payloadRaw = window.localStorage.getItem(lastDossier);
        if (payloadRaw) {
          try {
            const parsed = JSON.parse(payloadRaw);
            state.selectedDossierId = parsed?.projectId || "";
          } catch {
            // ignore
          }
        }
      }
      state.loading = false;
      render();
    } catch (error) {
      state.loading = false;
      state.error = error instanceof Error ? error.message : "Impossible de charger les clients CRM.";
      render();
    }
  }

  async function loadClientFolder(clientId) {
    if (!clientId) return null;
    const payload = await apiJson(`/api/crm/clients/v1/${encodeURIComponent(clientId)}`);
    return payload;
  }

  function normalizeParcelCandidates(payload) {
    const source = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.features)
        ? payload.features
        : Array.isArray(payload?.parcels)
          ? payload.parcels
          : [];

    return source
      .map((entry) => {
        const props = entry?.properties || entry || {};
        const geometry = polygonFromAny(
          entry?.geometry?.coordinates?.[0]
          || props?.geometry?.polygon
          || props?.polygon
          || entry?.geometry
        );
        return {
          id: String(props?.id || props?.identifier || props?.parcelle || props?.code || "").trim(),
          section: String(props?.section || props?.codeSection || "").trim(),
          number: String(props?.numero || props?.number || props?.num || "").trim(),
          surface: Number(props?.surface || props?.area || props?.contenance || 0) || null,
          commune: String(props?.commune || props?.nomCommune || props?.city || "").trim(),
          geometry,
          raw: entry
        };
      })
      .filter((item) => item.geometry.length >= 3);
  }

  function roofGpsAnchor(geo) {
    const roofs = Array.isArray(geo?.roofGeometries)
      ? geo.roofGeometries.map((roof) => polygonFromAny(roof?.points)).filter((ring) => ring.length)
      : [];
    const firstRoof = roofs[0] || [];
    const center = centroid(firstRoof);
    if (center) {
      return { latitude: center.x, longitude: center.y, source: "roof_centroid" };
    }
    const lat = Number(geo?.gpsLatitude);
    const lng = Number(geo?.gpsLongitude);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      return { latitude: lat, longitude: lng, source: "project_gps" };
    }
    return null;
  }

  async function searchParcelsAroundGps(dossier, geo) {
    const anchor = roofGpsAnchor(geo);
    if (!anchor) {
      throw new Error("DP_GPS_MISSING");
    }

    const lat = anchor.latitude;
    const lon = anchor.longitude;
    const urls = [
      `https://apicarto.ign.fr/api/cadastre/parcelle?lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lon))}`,
      `https://apicarto.ign.fr/api/cadastre/parcelle?geom=${encodeURIComponent(`POINT(${lon} ${lat})`)}`
    ];

    let normalized = [];
    let rawPayload = null;
    for (const url of urls) {
      try {
        const response = await fetch(url);
        if (!response.ok) continue;
        const body = await response.json();
        rawPayload = body;
        normalized = normalizeParcelCandidates(body);
        if (normalized.length) break;
      } catch {
        // fallback to existing project cadastre
      }
    }

    if (!normalized.length) {
      normalized = normalizeParcelCandidates(dossier?.cadastralData?.parcels || dossier?.dpGeoContext?.cadastralParcels || []);
      rawPayload = rawPayload || dossier?.cadastralData || {};
    }

    geo.gpsLatitude = lat;
    geo.gpsLongitude = lon;
    geo.gpsSource = anchor.source;
    geo.cadastralParcels = normalized.map((parcel) => ({
      id: parcel.id,
      section: parcel.section,
      number: parcel.number,
      surface: parcel.surface,
      commune: parcel.commune,
      geometry: parcel.geometry
    }));

    const roof = Array.isArray(geo.roofGeometries) && geo.roofGeometries.length
      ? polygonFromAny(geo.roofGeometries[0]?.points)
      : [];
    const roofCenter = centroid(roof);
    const selected = normalized.find((parcel) => roofCenter && pointInPolygon(roofCenter, parcel.geometry)) || normalized[0] || null;

    if (selected) {
      geo.selectedParcel = {
        id: selected.id,
        section: selected.section,
        number: selected.number,
        surface: selected.surface,
        commune: selected.commune
      };
      geo.selectedParcelGeometry = selected.geometry;
      geo.parcelSection = selected.section;
      geo.parcelNumber = selected.number;
      geo.parcelArea = selected.surface;
    }

    dossier.dpGeoContext = geo;
    dossier.cadastralData = {
      ...(dossier.cadastralData || {}),
      parcels: geo.cadastralParcels,
      selectedParcel: geo.selectedParcel,
      section: geo.parcelSection,
      number: geo.parcelNumber,
      surface: geo.parcelArea,
      latitude: geo.gpsLatitude,
      longitude: geo.gpsLongitude,
      sourcePayload: rawPayload
    };
  }

  async function refreshDossierInputs(current) {
    const folder = await loadClientFolder(current.clientId);
    state.selectedFolder = folder;
    const row = state.clients.find((entry) => String(entry.clientId) === String(current.clientId) || String(entry.projectId) === String(current.projectId)) || state.selectedClientRow;
    if (!row) {
      throw new Error("Client introuvable pour actualisation.");
    }
    state.selectedClientRow = row;
    const quotes = extractProjectQuotesFromFolder(folder, row.quotations || []);
    const selectedQuote = quotes.find((entry) => String(entry.quoteId || entry.id) === String(current.quoteId) && Number(entry.quoteVersion || entry.version || 1) === Number(current.quoteVersion || 1)) || quotes[0] || current.quoteSnapshot;

    const rebuilt = buildDossierSnapshotFromSelection(row, selectedQuote, folder);
    rebuilt.validation = current.validation || rebuilt.validation;
    rebuilt.generated = current.generated || rebuilt.generated;
    rebuilt.depositReadiness = current.depositReadiness || rebuilt.depositReadiness;
    rebuilt.currentVersion = Number(current.currentVersion || rebuilt.currentVersion || 1);
    rebuilt.updatedAt = new Date().toISOString();
    saveStoredProject(rebuilt);
    state.selectedDossierId = rebuilt.projectId;
    state.selectedQuote = selectedQuote;
    state.selectedQuoteId = String(selectedQuote?.quoteId || selectedQuote?.id || selectedQuote?.reference || "");
    state.dossiers = loadStoredProjects();
    return rebuilt;
  }

  async function preselectQuoteSelection(selection = {}) {
    const clientId = String(selection.clientId || "").trim();
    const projectId = String(selection.projectId || "").trim();
    const quoteId = String(selection.quoteId || "").trim();
    const quoteNumber = String(selection.quoteNumber || "").trim();
    const quoteVersion = Number(selection.quoteVersion || 0);

    if (!clientId || !projectId || !quoteId || !quoteVersion) {
      return { ok: false, message: "Preselection DP impossible: identifiants incomplets." };
    }

    if (!Array.isArray(state.clients) || !state.clients.length) {
      await loadClients();
    }

    const row = state.clients.find((entry) => String(entry.clientId) === clientId)
      || state.clients.find((entry) => String(entry.projectId) === projectId);

    if (!row) {
      return { ok: false, message: "Client introuvable dans la liste CRM." };
    }

    const folder = await loadClientFolder(clientId);
    const projectQuotes = extractProjectQuotesFromFolder(folder, row?.quotations || []);
    const selectedQuote = projectQuotes.find((quote) =>
      String(quote.quoteId || quote.id || "") === quoteId
      && Number(quote.quoteVersion || quote.version || 1) === quoteVersion
    ) || projectQuotes.find((quote) => String(quote.quoteId || quote.id || "") === quoteId)
      || projectQuotes.find((quote) =>
        String(quote.quoteNumber || quote.reference || "") === quoteNumber
        && Number(quote.quoteVersion || quote.version || 1) === quoteVersion
      )
      || projectQuotes.find((quote) => String(quote.quoteNumber || quote.reference || "") === quoteNumber)
      || projectQuotes[0]
      || null;

    if (!selectedQuote) {
      return { ok: false, message: "Devis introuvable dans le projet cible." };
    }

    state.selectedClientRow = row;
    state.selectedClientId = clientId;
    state.selectedProjectId = projectId;
    state.selectedProjectRow = {
      projectId,
      projectReference: folder?.projectReference || row?.projectReference || "-",
      clientId
    };
    state.selectedFolder = folder;
    state.selectedProjectQuotes = projectQuotes;
    state.selectedQuote = selectedQuote;
    state.selectedQuoteId = String(selectedQuote.quoteId || selectedQuote.id || selectedQuote.reference || "");
    state.wizardOpen = true;
    state.wizardStep = 3;
    state.error = "Devis présélectionné. Vérifiez puis cliquez sur Créer le dossier DP.";
    render();
    return { ok: true };
  }

  function filteredClients() {
    const query = normalizeText(state.search);
    return state.clients.filter((row) => {
      const dossier = getStoredProject(row.projectId);
      if (state.filter === "active" && dossier && isArchivedStatus(dossier.status)) return false;
      if (state.filter === "archived" && (!dossier || !isArchivedStatus(dossier.status))) return false;
      if (!query) return true;
      return buildRowSearchBlob(row).includes(query);
    });
  }

  function getSelectedDossier() {
    if (!state.selectedDossierId) return null;
    return getStoredProject(state.selectedDossierId) || null;
  }

  function selectClient(row) {
    state.selectedClientRow = row;
    state.selectedClientId = row?.clientId || "";
    state.selectedProjectId = row?.projectId || "";
    state.selectedProjectRow = {
      projectId: row?.projectId || "",
      projectReference: row?.projectReference || "-",
      clientId: row?.clientId || ""
    };
    state.selectedProjectQuotes = [];
    state.selectedQuote = null;
    state.selectedQuoteId = "";
    state.selectedFolder = null;
    state.wizardStep = 2;
    state.wizardOpen = true;
    state.error = "";
    render();
    loadClientFolder(row.clientId)
      .then((folder) => {
        state.selectedFolder = folder;
        const projectId = folder?.projectId || row?.projectId || "";
        state.selectedProjectId = projectId;
        state.selectedProjectRow = {
          projectId,
          projectReference: folder?.projectReference || row?.projectReference || "-",
          clientId: row?.clientId || ""
        };
        state.selectedProjectQuotes = extractProjectQuotesFromFolder(folder, row?.quotations || []).filter((quote) =>
          isQuoteEligibleForDp(quote, state.includeDraftQuotes)
        );
        state.wizardStep = 2;
        render();
      })
      .catch((error) => {
        state.error = error instanceof Error ? error.message : "Impossible de charger le dossier client.";
        render();
      });
  }

  function selectProject() {
    if (!state.selectedProjectId) {
      state.error = "Aucun projet enregistré pour ce client.";
      render();
      return;
    }
    state.wizardStep = 3;
    render();
  }

  function selectQuote(quote) {
    state.selectedQuote = quote;
    state.selectedQuoteId = quote?.quoteId || quote?.id || quote?.reference || "";
    render();
  }

  function createDossierFromSelection() {
    if (!state.selectedClientRow || !state.selectedQuote) {
      setError("Sélection client/devis incomplète.");
      render();
      return;
    }
    if (!state.selectedProjectId) {
      setError("Aucun projet sélectionné.");
      render();
      return;
    }
    if (!state.selectedQuote?.quoteId && !state.selectedQuote?.id) {
      setError("Devis non enregistré : quoteId manquant.");
      render();
      return;
    }
    const folder = state.selectedFolder || null;
    const selectedClient = {
      ...state.selectedClientRow,
      projectId: state.selectedProjectId,
      projectReference: state.selectedProjectRow?.projectReference || state.selectedClientRow.projectReference
    };
    const dossier = buildDossierSnapshotFromSelection(selectedClient, state.selectedQuote, folder);
    dossier.status = detectDossierStatus(dossier);
    dossier.lastSyncedFromQuoteAt = new Date().toISOString();
    saveStoredProject(dossier);
    state.selectedDossierId = dossier.projectId;
    state.wizardOpen = false;
    state.wizardStep = 1;
    state.dossiers = loadStoredProjects();
    render();
  }

  async function generateSelectedDossier() {
    const dossier = getSelectedDossier() || (state.selectedClientRow && state.selectedQuote ? buildDossierSnapshotFromSelection(state.selectedClientRow, state.selectedQuote, state.selectedFolder) : null);
    if (!dossier?.projectId) {
      setError("Aucun projet DP sélectionné.");
      render();
      return;
    }
    if (!dossier.clientId || !dossier.projectId || !dossier.quoteId || !Number(dossier.quoteVersion)) {
      setError("Création DP bloquée: client/projet/devis non enregistrés ou identifiants incomplets.");
      render();
      return;
    }
    const readiness = evaluateDossierInputChecklist(dossier);
    if (!readiness.ready) {
      const missingLabels = readiness.missing.map((item) => item.label).join(", ");
      setError(`DP_INPUTS_MISSING: ${missingLabels}`);
      render();
      return;
    }
    const geoValidation = dossier?.dpGeoContext?.validation || {};
    if (geoValidation.gpsValidated !== true) {
      setError("DP_GPS_NOT_VALIDATED");
      render();
      return;
    }
    if (geoValidation.cadastralValidated !== true) {
      setError("DP_CADASTRAL_PARCEL_NOT_VALIDATED");
      render();
      return;
    }
    if (!dossier.layoutId && String(dossier.status || "").toUpperCase() !== "BROUILLON") {
      setError("Création DP bloquée: calepinage absent.");
      render();
      return;
    }
    try {
      const payload = await apiJson(`/api/extensions/dp-mairie-v1/projects/${encodeURIComponent(dossier.projectId)}/generate?actor=dp-mairie-ui`, { method: "POST" });
      dossier.generated = payload.documents || {};
      dossier.depositReadiness = payload.depositReadiness || dossier.depositReadiness;
      dossier.dpPiecesStatus = payload.dpPiecesStatus || {};
      dossier.dpVisualReadiness = payload.dpVisualReadiness || {};
      dossier.generatedAt = new Date().toISOString();
      dossier.status = detectDossierStatus(dossier);
      dossier.currentVersion = Number(dossier.currentVersion || 1) + 1;
      dossier.updatedAt = new Date().toISOString();
      dossier.updatedBy = "dp-mairie-ui";
      saveStoredProject(dossier);
      state.dossiers = loadStoredProjects();
      state.selectedDossierId = dossier.projectId;
      state.generated = payload;
      render();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Generation DP impossible.");
      render();
    }
  }

  function openSelectedDossier() {
    if (!state.selectedDossierId && state.selectedClientRow) {
      state.selectedDossierId = state.selectedClientRow.projectId;
    }
    state.wizardOpen = false;
    render();
  }

  function switchFilter(filter) {
    state.filter = filter;
    render();
  }

  function renderWizardProgress(currentDossier) {
    const steps = ["Devis", "Etude et calepinage", "Previsualisation", "Finalisation"];
    const nav = document.createElement("nav");
    nav.className = "dp-wizard-progress";
    const maxAccessible = currentDossier ? 4 : 1;

    steps.forEach((label, index) => {
      const stepNumber = index + 1;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "dp-wizard-progress-item";
      if (stepNumber < state.wizardStep) button.classList.add("is-done");
      if (stepNumber === state.wizardStep) button.classList.add("is-active");
      if (stepNumber > state.wizardStep) button.classList.add("is-future");

      const canAccess = stepNumber <= Math.max(state.wizardStep, maxAccessible);
      button.disabled = !canAccess;
      button.addEventListener("click", () => {
        if (!canAccess) return;
        state.activePieceDialog = null;
        setWizardStep(stepNumber);
      });

      const circle = document.createElement("span");
      circle.className = "dp-wizard-progress-circle";
      circle.textContent = stepNumber < state.wizardStep ? "\u2713" : String(stepNumber);
      const text = document.createElement("span");
      text.className = "dp-wizard-progress-label";
      text.textContent = label;

      button.appendChild(circle);
      button.appendChild(text);
      nav.appendChild(button);
    });

    return nav;
  }

  function renderWizard(panel) {
    const stepTitle = document.createElement("h3");
    stepTitle.textContent = "Nouvelle DP";
    panel.appendChild(stepTitle);

    const currentDossier = getSelectedDossier();
    panel.appendChild(renderWizardProgress(currentDossier));

    if (state.wizardStep === 1) {
      const stepHeading = document.createElement("h4");
      stepHeading.textContent = "Choisir le devis";
      panel.appendChild(stepHeading);

      const search = document.createElement("input");
      search.type = "search";
      search.placeholder = "Nom client, numéro devis ou adresse";
      search.value = state.quoteSearch;
      search.addEventListener("input", () => {
        state.quoteSearch = search.value;
        render();
      });
      panel.appendChild(search);

      const includeDraftLabel = document.createElement("label");
      includeDraftLabel.className = "dp-filter-inline";
      const includeDraftInput = document.createElement("input");
      includeDraftInput.type = "checkbox";
      includeDraftInput.checked = state.includeDraftQuotes === true;
      includeDraftInput.addEventListener("change", () => {
        state.includeDraftQuotes = includeDraftInput.checked;
        render();
      });
      const includeDraftText = document.createElement("span");
      includeDraftText.textContent = "Afficher aussi les brouillons";
      includeDraftLabel.appendChild(includeDraftInput);
      includeDraftLabel.appendChild(includeDraftText);
      panel.appendChild(includeDraftLabel);

      const list = document.createElement("div");
      list.className = "dp-quote-list";
      const candidates = flattenQuoteCandidates(state.quoteSearch);
      if (!candidates.length) {
        list.appendChild(makeCard("Devis", "Aucun devis enregistré trouvé.", "warning"));
      } else {
        candidates.slice(0, 80).forEach((entry) => {
          const card = document.createElement("div");
          card.className = "dp-quote-card";
          const quote = entry.quote;
          const client = entry.client;
          card.innerHTML = `
            <strong>${safeText(quote.reference, "-")}</strong>
            <small>${safeText(client.fullName, "-")}</small>
            <small>${safeText(quote.address || client.address, "-")}</small>
            <small>${formatKwcFr2(quote.powerKwc)} | ${formatPanelCount(quote.panelCount)} panneaux</small>
            <small>Calepinage ${quote.layoutId ? "présent" : "absent"}</small>
          `;
          const selectBtn = document.createElement("button");
          selectBtn.type = "button";
          selectBtn.className = "primary-action";
          selectBtn.textContent = "Sélectionner";
          selectBtn.addEventListener("click", async () => {
            try {
              state.selectedQuoteCandidate = entry;
              state.selectedClientRow = client;
              state.selectedQuote = quote;
              state.selectedQuoteId = String(quote.quoteId || quote.id || quote.reference || "");
              state.selectedClientId = client.clientId;
              state.selectedProjectId = client.projectId;
              state.selectedFolder = await loadClientFolder(client.clientId).catch(() => null);
              const dossier = buildDossierSnapshotFromSelection(client, quote, state.selectedFolder);
              dossier.status = detectDossierStatus(dossier);
              dossier.lastSyncedFromQuoteAt = new Date().toISOString();
              saveAndRefreshDossiers(dossier);
              state.selectedDossierId = dossier.projectId;
              state.error = "";
              setWizardStep(2);
            } catch (error) {
              setError(error instanceof Error ? error.message : "Impossible de sélectionner ce devis.");
              render();
            }
          });
          card.appendChild(selectBtn);
          list.appendChild(card);
        });
      }
      panel.appendChild(list);
      return;
    }

    if (!currentDossier) {
      panel.appendChild(makeCard("Dossier", "Sélectionnez d'abord un devis.", "warning"));
      return;
    }

    if (state.wizardStep === 2) {
      const stepHeading = document.createElement("h4");
      stepHeading.textContent = "Etude et calepinage";
      panel.appendChild(stepHeading);
      panel.appendChild(makeCard("Information", "Le devis a ete recupere avec succes.", "ok"));

      const checklist = evaluateDossierInputChecklist(currentDossier);
      const photos = Array.isArray(currentDossier.photos) ? currentDossier.photos : [];
      const hasBattery = Boolean(currentDossier.quoteSnapshot?.battery || currentDossier.installationSnapshot?.battery);
      const autoRows = [
        ["Client", Boolean(currentDossier.clientSnapshot?.fullName || currentDossier.clientSnapshot?.name)],
        ["Projet", Boolean(currentDossier.projectId || currentDossier.reference)],
        ["Étude", Boolean(currentDossier.installationSnapshot)],
        ["Devis", Boolean(currentDossier.quoteSnapshot?.reference)],
        ["Calepinage", checklist.items.find((item) => item.key === "layoutId")?.ok === true],
        ["GPS", checklist.items.find((item) => item.key === "gps")?.ok === true],
        ["Photos", photos.length > 0],
        ["Panneaux", checklist.items.find((item) => item.key === "panelCount")?.ok === true],
        ["Onduleur", Boolean(currentDossier.installationSnapshot?.inverter || currentDossier.quoteSnapshot?.inverterModel || currentDossier.quoteSnapshot?.inverterLabel)],
        ["Batterie", hasBattery],
        ["Fiche technique", checklist.items.find((item) => item.key === "panelSheet")?.ok === true]
      ];

      const recoveredList = document.createElement("div");
      recoveredList.className = "dp-validation-list";
      autoRows.forEach(([label, ok]) => {
        const row = document.createElement("div");
        row.className = "dp-validation-row";
        const title = document.createElement("strong");
        title.textContent = String(label);
        const status = document.createElement("span");
        status.textContent = ok ? "✓" : "À compléter";
        row.appendChild(title);
        row.appendChild(status);
        recoveredList.appendChild(row);
      });
      panel.appendChild(recoveredList);

      const actionBar = document.createElement("div");
      actionBar.className = "dp-action-row";

      const back = document.createElement("button");
      back.type = "button";
      back.className = "secondary-action";
      back.textContent = "Retour";
      back.addEventListener("click", () => setWizardStep(1));

      const refresh = document.createElement("button");
      refresh.type = "button";
      refresh.className = "secondary-action";
      refresh.textContent = "Actualiser les donnees";
      refresh.addEventListener("click", async () => {
        try {
          const refreshed = await refreshDossierInputs(currentDossier);
          saveAndRefreshDossiers(refreshed);
          setError("");
          render();
        } catch (error) {
          setError(error instanceof Error ? error.message : "Actualisation impossible.");
          render();
        }
      });

      const next = document.createElement("button");
      next.type = "button";
      next.className = "primary-action";
      next.textContent = "Continuer vers la previsualisation";
      next.addEventListener("click", () => setWizardStep(3));

      actionBar.appendChild(back);
      actionBar.appendChild(refresh);
      actionBar.appendChild(next);
      panel.appendChild(actionBar);
      return;
    }

    if (state.wizardStep === 3) {
      const stepHeading = document.createElement("h4");
      stepHeading.textContent = "Previsualisation";
      panel.appendChild(stepHeading);

      panel.appendChild(renderDossierSummaryCompact(currentDossier));

      const checklist = evaluateDossierInputChecklist(currentDossier);
      const missingInfos = [
        [checklist.items.find((item) => item.key === "gpsValidated")?.ok !== true, "Localisation du chantier a confirmer"],
        [checklist.items.find((item) => item.key === "parcelFound")?.ok !== true || checklist.items.find((item) => item.key === "parcelValidated")?.ok !== true, "Parcelle cadastrale a selectionner"],
        [checklist.items.find((item) => item.key === "layoutId")?.ok !== true || checklist.items.find((item) => item.key === "roof")?.ok !== true, "Calepinage a valider"],
        [checklist.items.find((item) => item.key === "panelDimensions")?.ok !== true, "Dimensions des panneaux a recuperer"],
        [checklist.items.find((item) => item.key === "panelSheet")?.ok !== true, "Fiche technique du panneau a associer"]
      ].filter((item) => item[0]);

      if (missingInfos.length) {
        const missingBlock = document.createElement("section");
        missingBlock.className = "dp-missing-block";
        const missingTitle = document.createElement("h4");
        missingTitle.textContent = "Informations a completer";
        const missingText = document.createElement("p");
        missingText.textContent = "Certaines informations sont necessaires avant de pouvoir generer la Declaration Prealable.";
        missingBlock.appendChild(missingTitle);
        missingBlock.appendChild(missingText);

        const missingList = document.createElement("div");
        missingList.className = "dp-missing-list";
        missingInfos.forEach((item) => {
          const row = document.createElement("div");
          row.className = "dp-missing-row";
          const icon = document.createElement("span");
          icon.className = "dp-alert-icon";
          icon.textContent = "!";
          const label = document.createElement("strong");
          label.textContent = String(item[1]);
          const action = document.createElement("button");
          action.type = "button";
          action.className = "secondary-action";
          action.textContent = "Corriger";
          action.addEventListener("click", () => setWizardStep(2));
          row.appendChild(icon);
          row.appendChild(label);
          row.appendChild(action);
          missingList.appendChild(row);
        });
        missingBlock.appendChild(missingList);

        const correctAll = document.createElement("button");
        correctAll.type = "button";
        correctAll.className = "primary-action";
        correctAll.textContent = "Corriger les informations";
        correctAll.addEventListener("click", () => setWizardStep(2));
        missingBlock.appendChild(correctAll);
        panel.appendChild(missingBlock);
      }

      const grid = document.createElement("div");
      grid.className = "dp-preview-grid";

      PREVIEW_PIECES.forEach((piece) => {
        const meta = getPreviewPieceMeta(piece);
        const statusData = getPreviewPieceStatus(currentDossier, piece);
        const pdfData = getPieceDocumentBase64(currentDossier, piece);
        const thumbData = getPieceThumbnailData(currentDossier, piece);
        const card = document.createElement("section");
        card.className = "dp-preview-card";
        card.setAttribute("role", "button");
        card.tabIndex = 0;

        const thumb = document.createElement("div");
        thumb.className = "dp-preview-thumb";
        if (thumbData) {
          const image = document.createElement("img");
          image.src = `data:image/png;base64,${thumbData}`;
          image.alt = `Miniature ${piece}`;
          thumb.appendChild(image);
        } else if (pdfData) {
          const frame = document.createElement("iframe");
          frame.className = "dp-preview-pdf";
          frame.src = `data:application/pdf;base64,${pdfData}`;
          frame.title = `Apercu ${piece}`;
          thumb.appendChild(frame);
        } else {
          const placeholder = document.createElement("div");
          placeholder.className = "dp-preview-placeholder";
          placeholder.innerHTML = `<span class="dp-preview-doc-icon">DOC</span><span>Apercu non encore genere</span>`;
          thumb.appendChild(placeholder);
        }

        const title = document.createElement("strong");
        title.className = "dp-preview-title";
        title.textContent = meta.title;
        const status = document.createElement("span");
        status.className = `dp-preview-badge dp-preview-badge--${statusData.token}`;
        status.textContent = statusData.label;
        const description = document.createElement("p");
        description.className = "dp-preview-description";
        description.textContent = meta.subtitle;

        card.appendChild(thumb);
        card.appendChild(title);
        card.appendChild(status);
        card.appendChild(description);
        card.addEventListener("click", () => openPieceDialog(piece));
        card.addEventListener("keydown", (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openPieceDialog(piece);
          }
        });
        grid.appendChild(card);
      });
      panel.appendChild(grid);

      if (state.activePieceDialog) {
        const piece = state.activePieceDialog;
        const key = piece.toLowerCase();
        const meta = getPreviewPieceMeta(piece);
        const modal = document.createElement("div");
        modal.className = "dp-piece-modal";
        const windowEl = document.createElement("div");
        windowEl.className = "dp-piece-modal-window";
        const heading = document.createElement("h4");
        heading.textContent = meta.title;
        const preview = document.createElement("div");
        preview.className = "dp-preview-thumb dp-preview-thumb--large";
        const pdfData = getPieceDocumentBase64(currentDossier, piece);
        const thumbData = getPieceThumbnailData(currentDossier, piece);
        if (thumbData) {
          const image = document.createElement("img");
          image.src = `data:image/png;base64,${thumbData}`;
          image.alt = `Miniature ${piece}`;
          preview.appendChild(image);
        } else if (pdfData) {
          const frame = document.createElement("iframe");
          frame.className = "dp-preview-pdf";
          frame.src = `data:application/pdf;base64,${pdfData}`;
          frame.title = `Apercu ${piece}`;
          preview.appendChild(frame);
        } else {
          const placeholder = document.createElement("div");
          placeholder.className = "dp-preview-placeholder";
          placeholder.innerHTML = `<span class="dp-preview-doc-icon">DOC</span><span>Apercu non encore genere</span>`;
          preview.appendChild(placeholder);
        }

        const controls = document.createElement("div");
        controls.className = "dp-action-row";
        const openBtn = document.createElement("button");
        openBtn.type = "button";
        openBtn.className = "secondary-action";
        openBtn.textContent = "Ouvrir";
        openBtn.addEventListener("click", () => {
          const pdf = getPieceDocumentBase64(currentDossier, piece);
          if (!pdf) {
            setError("Pièce non disponible pour ouverture.");
            render();
            return;
          }
          window.open(`data:application/pdf;base64,${pdf}`, "_blank");
        });

        const regenBtn = document.createElement("button");
        regenBtn.type = "button";
        regenBtn.className = "secondary-action";
        regenBtn.textContent = "Régénérer";
        regenBtn.addEventListener("click", async () => {
          try {
            await generateSelectedDossier();
            state.activePieceDialog = piece;
            render();
          } catch (error) {
            setError(error instanceof Error ? error.message : "Régénération impossible.");
            render();
          }
        });

        const commentLabel = document.createElement("label");
        commentLabel.textContent = "Commentaire";
        const comment = document.createElement("textarea");
        comment.className = "dp-comment-input";
        comment.rows = 3;
        comment.value = String(currentDossier.validation?.visual?.[`${key}Comment`] || "");

        const setDecision = (decision) => {
          currentDossier.validation = currentDossier.validation || { status: "BROUILLON", items: [] };
          currentDossier.validation.visual = {
            ...(currentDossier.validation.visual || {}),
            [`${key}`]: decision === "CONFORME",
            [`${key}Decision`]: decision,
            [`${key}Comment`]: String(comment.value || "").trim(),
            updatedAt: new Date().toISOString(),
            updatedBy: "dp-mairie-ui"
          };
          currentDossier.validation.items = Array.isArray(currentDossier.validation.items)
            ? currentDossier.validation.items
            : [];
          if (decision === "CONFORME" && !currentDossier.validation.items.includes(piece)) {
            currentDossier.validation.items.push(piece);
          }
          saveAndRefreshDossiers(currentDossier);
          closePieceDialog();
        };

        const validateBtn = document.createElement("button");
        validateBtn.type = "button";
        validateBtn.className = "primary-action";
        validateBtn.textContent = "Valider";
        validateBtn.addEventListener("click", () => setDecision("CONFORME"));

        const rejectBtn = document.createElement("button");
        rejectBtn.type = "button";
        rejectBtn.className = "secondary-action";
        rejectBtn.textContent = "Non conforme";
        rejectBtn.addEventListener("click", () => setDecision("NON_CONFORME"));

        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "secondary-action";
        closeBtn.textContent = "Fermer";
        closeBtn.addEventListener("click", () => closePieceDialog());

        controls.appendChild(openBtn);
        controls.appendChild(regenBtn);
        controls.appendChild(validateBtn);
        controls.appendChild(rejectBtn);
        controls.appendChild(closeBtn);

        windowEl.appendChild(heading);
        windowEl.appendChild(preview);
        windowEl.appendChild(commentLabel);
        windowEl.appendChild(comment);
        windowEl.appendChild(controls);
        modal.appendChild(windowEl);
        panel.appendChild(modal);
      }

      const actionBar = document.createElement("div");
      actionBar.className = "dp-step3-actions";
      const back = document.createElement("button");
      back.type = "button";
      back.className = "secondary-action";
      back.textContent = "Retour";
      back.addEventListener("click", () => setWizardStep(2));

      const save = document.createElement("button");
      save.type = "button";
      save.className = "secondary-action";
      save.textContent = "Enregistrer";
      save.addEventListener("click", () => {
        currentDossier.status = "BROUILLON";
        saveAndRefreshDossiers(currentDossier);
        render();
      });

      const next = document.createElement("button");
      next.type = "button";
      next.className = "primary-action";
      next.textContent = "Continuer vers la finalisation";
      next.addEventListener("click", () => {
        state.activePieceDialog = null;
        setWizardStep(4);
      });

      actionBar.appendChild(back);
      actionBar.appendChild(save);
      actionBar.appendChild(next);
      panel.appendChild(actionBar);
      return;
    }
    const stepHeading = document.createElement("h4");
    stepHeading.textContent = "Finalisation";
    panel.appendChild(stepHeading);
    panel.appendChild(renderDossierSummaryCompact(currentDossier));

    const readiness = evaluateDossierInputChecklist(currentDossier);
    const statuses = PREVIEW_PIECES.map((piece) => ({ piece, status: getPreviewPieceStatus(currentDossier, piece) }));
    const hasNonConforme = statuses.some((item) => item.status.token === "non-conforme");
    const hasBlocked = statuses.some((item) => item.status.token === "bloquee");
    const generatedReady = statuses.every((item) => ["generee", "a-verifier", "conforme"].includes(item.status.token));
    const devisSync = Boolean(currentDossier.lastSyncedFromQuoteAt);
    const calepinageOk = readiness.items.find((item) => item.key === "layoutId")?.ok === true;

    const reasons = [];
    if (!readiness.ready) reasons.push("Des donnees obligatoires sont manquantes.");
    if (!generatedReady) reasons.push("Une piece obligatoire n'est pas encore generee.");
    if (hasNonConforme) reasons.push("Une piece est marquee non conforme.");
    if (!devisSync) reasons.push("Le devis n'est pas synchronise.");
    if (!calepinageOk) reasons.push("Le calepinage associe n'est pas reconnu.");
    if (hasBlocked) reasons.push("Certaines pieces sont bloquees.");

    const canGenerate = reasons.length === 0;
    const finalPdfGenerated = Boolean(currentDossier.generated?.pdfMairieCompletBase64 || currentDossier.generated?.cerfaPdfBase64);
    const visualValid = isVisualValidationComplete(currentDossier);
    const canFinalize = canGenerate && finalPdfGenerated && visualValid;

    const piecesBox = document.createElement("section");
    piecesBox.className = "dp-final-status-list";
    const piecesTitle = document.createElement("h4");
    piecesTitle.textContent = "Statut des pieces";
    piecesBox.appendChild(piecesTitle);
    statuses.forEach((item) => {
      const row = document.createElement("div");
      row.className = "dp-final-status-row";
      const label = document.createElement("strong");
      label.textContent = getPreviewPieceMeta(item.piece).title;
      const badge = document.createElement("span");
      badge.className = `dp-preview-badge dp-preview-badge--${item.status.token}`;
      badge.textContent = item.status.label;
      row.appendChild(label);
      row.appendChild(badge);
      piecesBox.appendChild(row);
    });
    panel.appendChild(piecesBox);

    const validation = document.createElement("section");
    validation.className = "dp-missing-block";
    const vt = document.createElement("h4");
    vt.textContent = "Validation globale";
    const vp = document.createElement("p");
    vp.textContent = canFinalize
      ? "Les apercus sont prets a etre verifies."
      : "Certaines conditions de finalisation ne sont pas remplies.";
    validation.appendChild(vt);
    validation.appendChild(vp);
    if (reasons.length) {
      const list = document.createElement("div");
      list.className = "dp-missing-list";
      reasons.forEach((reason) => {
        const row = document.createElement("div");
        row.className = "dp-missing-row";
        const icon = document.createElement("span");
        icon.className = "dp-alert-icon";
        icon.textContent = "!";
        const text = document.createElement("strong");
        text.textContent = reason;
        row.appendChild(icon);
        row.appendChild(text);
        list.appendChild(row);
      });
      validation.appendChild(list);
    }
    panel.appendChild(validation);

    const actionBar = document.createElement("div");
    actionBar.className = "dp-action-row";

    const saveDraft = document.createElement("button");
    saveDraft.type = "button";
    saveDraft.className = "secondary-action";
    saveDraft.textContent = "Enregistrer le brouillon";
    saveDraft.addEventListener("click", () => {
      currentDossier.status = "BROUILLON";
      saveAndRefreshDossiers(currentDossier);
      render();
    });

    const generateDp = document.createElement("button");
    generateDp.type = "button";
    generateDp.className = "primary-action";
    generateDp.textContent = "Generer la DP";
    generateDp.disabled = !canGenerate;
    generateDp.addEventListener("click", async () => {
      await generateSelectedDossier();
    });

    const finalize = document.createElement("button");
    finalize.type = "button";
    finalize.className = "primary-action";
    finalize.textContent = "Finaliser et archiver";
    finalize.disabled = !canFinalize;
    finalize.addEventListener("click", () => {
      if (!canFinalize) {
        setError("Les conditions de finalisation ne sont pas encore remplies.");
        render();
        return;
      }
      const latest = getSelectedDossier() || currentDossier;
      latest.status = "FINALISEE";
      latest.finalizedAt = new Date().toISOString();
      latest.currentVersion = Number(latest.currentVersion || 1) + 1;
      archiveDossier(latest);
      state.wizardOpen = false;
      state.wizardStep = 1;
      render();
    });

    actionBar.appendChild(saveDraft);
    actionBar.appendChild(generateDp);
    actionBar.appendChild(finalize);
    panel.appendChild(actionBar);
  }

  function renderDossierDetail(section) {
    const dossier = getSelectedDossier();
    const current = dossier || (state.selectedClientRow && state.selectedQuote ? buildDossierSnapshotFromSelection(state.selectedClientRow, state.selectedQuote, state.selectedFolder) : null);
    if (!current) {
      section.appendChild(makeCard("Dossier DP", "Sélectionnez un client puis un devis pour créer un dossier.", "warning"));
      return;
    }

    const title = document.createElement("h3");
    title.className = "dp-detail-title";
    title.textContent = "Dossier DP";
    section.appendChild(title);

    const generated = current.generated || state.generated || null;

    async function persistGeoValidationPatch(nextValidation) {
      const patchPayload = {
        gpsValidated: nextValidation?.gpsValidated === true,
        gpsValidatedAt: nextValidation?.gpsValidatedAt || null,
        gpsValidatedBy: nextValidation?.gpsValidatedBy || null,
        cadastralValidated: nextValidation?.cadastralValidated === true,
        cadastralValidatedAt: nextValidation?.cadastralValidatedAt || null,
        cadastralValidatedBy: nextValidation?.cadastralValidatedBy || null
      };
      await apiJson(`/api/internal/projects/${encodeURIComponent(current.projectId)}/state`, {
        method: "PATCH",
        body: {
          sourceModule: "dpMairieV1",
          eventType: "dp.mairie.geo.validation.updated",
          actor: "dp-mairie-ui",
          changes: {
            dpMairieV1: {
              geoValidation: patchPayload
            }
          },
          payload: {
            module: "dp-mairie-ui"
          }
        }
      });
    }

    function ensureGeoContext() {
      if (!current.dpGeoContext || typeof current.dpGeoContext !== "object") {
        current.dpGeoContext = extractProjectGeoContext(state.selectedFolder?.projectState || {}, state.selectedClientRow || {}, current.quoteSnapshot || {});
      }
      if (!current.dpGeoContext.validation || typeof current.dpGeoContext.validation !== "object") {
        current.dpGeoContext.validation = {
          gpsValidated: false,
          gpsValidatedAt: null,
          gpsValidatedBy: null,
          cadastralValidated: false,
          cadastralValidatedAt: null,
          cadastralValidatedBy: null
        };
      }
      return current.dpGeoContext;
    }

    function renderChecklistPanel(container) {
      const checklistState = evaluateDossierInputChecklist(current);
      const checklist = checklistState.items;
      const panel = document.createElement("section");
      panel.className = "dp-input-checklist";
      const title = document.createElement("h4");
      title.textContent = "Checklist intrants dossier réel";
      panel.appendChild(title);

      const list = document.createElement("div");
      list.className = "dp-input-checklist-grid";
      checklist.forEach((item) => {
        const row = document.createElement("div");
        row.className = `dp-input-checklist-row ${item.ok ? "is-ok" : "is-missing"}`;
        const name = document.createElement("strong");
        name.textContent = item.label;
        const status = document.createElement("span");
        status.textContent = item.ok ? "OK" : "MANQUANT";
        row.appendChild(name);
        row.appendChild(status);
        list.appendChild(row);
      });
      panel.appendChild(list);

      const actions = document.createElement("div");
      actions.className = "dp-action-row";
      const actionSpecs = [
        ["Ouvrir la localisation", () => { state.activeTab = "location"; render(); }],
        ["Rechercher la parcelle", async () => {
          const geo = ensureGeoContext();
          await searchParcelsAroundGps(current, geo);
          current.updatedAt = new Date().toISOString();
          saveStoredProject(current);
          state.error = "Recherche cadastrale terminée.";
          render();
        }],
        ["Valider la parcelle", async () => {
          const geo = ensureGeoContext();
          if (!Array.isArray(geo.selectedParcelGeometry) || !geo.selectedParcelGeometry.length) {
            state.error = "Aucune parcelle sélectionnée.";
            render();
            return;
          }
          const nextValidation = {
            ...(geo.validation || {}),
            cadastralValidated: true,
            cadastralValidatedAt: new Date().toISOString(),
            cadastralValidatedBy: "dp-mairie-ui"
          };
          geo.validation = nextValidation;
          current.dpGeoContext = geo;
          await persistGeoValidationPatch(nextValidation);
          saveStoredProject(current);
          state.error = "Parcelle validée.";
          render();
        }],
        ["Ouvrir le calepinage", () => openLayout()],
        ["Synchroniser le devis", async () => {
          await refreshDossierInputs(current);
          state.error = "Devis synchronisé.";
          render();
        }],
        ["Actualiser les données", async () => {
          await refreshDossierInputs(current);
          state.error = "Données actualisées.";
          render();
        }]
      ];
      actionSpecs.forEach(([label, handler]) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "secondary-action";
        button.textContent = label;
        button.addEventListener("click", async () => {
          try {
            await handler();
          } catch (error) {
            state.error = error instanceof Error ? error.message : `Action impossible: ${label}`;
            render();
          }
        });
        actions.appendChild(button);
      });
      panel.appendChild(actions);

      const matrix = document.createElement("pre");
      matrix.className = "dp-readiness-matrix";
      matrix.textContent = [
        "MATRICE DE PRÉPARATION DOSSIER",
        ...checklist.map((item) => `${item.label}: ${toOuiNon(item.ok)}`),
        `DOSSIER COMPLET: ${toOuiNon(checklistState.ready)}`
      ].join("\n");
      panel.appendChild(matrix);

      container.appendChild(panel);
      return checklistState;
    }

    renderChecklistPanel(section);
    const summary = document.createElement("div");
    summary.className = "dp-summary-grid";
    const appProject = readAppCurrentProject();
    [
      ["Client", current.clientSnapshot?.fullName || current.clientSnapshot?.name || current.fullName || selectedLabel(appProject.clientFullName, "-")],
      ["clientId", current.clientId || "-"],
      ["projectId", current.projectId || "-"],
      ["Devis", current.quoteSnapshot?.reference || "-"],
      ["quoteId", current.quoteId || current.quoteSnapshot?.quoteId || current.quoteSnapshot?.id || "-"],
      ["Version devis", `V${current.quoteVersion || current.quoteSnapshot?.quoteVersion || current.quoteSnapshot?.version || 1}`],
      ["layoutId", current.layoutId || current.quoteSnapshot?.layoutId || "-"],
      ["Version calepinage", `V${current.layoutVersion || current.quoteSnapshot?.layoutVersion || 1}`],
      ["Statut", getStatusLabel(current.status || detectDossierStatus(current))],
      ["Puissance", formatKwcFr2(current.quoteSnapshot?.powerKwc || appProject.quotePower)],
      ["Panneaux", formatPanelCount(current.quoteSnapshot?.panelCount || appProject.quotePanelCount)]
    ].forEach(([label, value]) => {
      const item = document.createElement("div");
      item.className = "dp-summary-item";
      const strong = document.createElement("strong");
      strong.textContent = label;
      const span = document.createElement("span");
      span.textContent = safeText(value, "-");
      item.appendChild(strong);
      item.appendChild(span);
      summary.appendChild(item);
    });
    section.appendChild(summary);

    const tabBar = document.createElement("div");
    tabBar.className = "dp-tab-bar";
    DP_TABS.forEach((tab) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `dp-tab ${state.activeTab === tab.key ? "is-active" : ""}`;
      button.textContent = tab.label;
      button.addEventListener("click", () => {
        state.activeTab = tab.key;
        render();
      });
      tabBar.appendChild(button);
    });
    section.appendChild(tabBar);

    const tabContent = document.createElement("div");
    tabContent.className = "dp-tab-content";
    if (state.activeTab === "information") {
      tabContent.appendChild(makeCard("Déclarant", `${current.clientSnapshot?.fullName || "Non renseigné"} | ${current.clientSnapshot?.email || "-"} | ${current.clientSnapshot?.phone || "-"}`));
      tabContent.appendChild(makeCard("Terrain", `${current.clientSnapshot?.address || "Adresse chantier non renseignée"}`));
      tabContent.appendChild(makeCard("Projet", `${current.quoteSnapshot?.powerKwc || 0} kWc | ${current.quoteSnapshot?.panelCount || 0} panneaux | ${current.quoteSnapshot?.battery ? "avec batterie" : "sans batterie"}`));
    } else if (state.activeTab === "quote") {
      const quote = current.quoteSnapshot || {};
      const box = document.createElement("div");
      box.className = "dp-quote-detail";
      box.appendChild(makeCard("Numéro", safeText(quote.reference, "-")));
      box.appendChild(makeCard("Version", `V${safeText(quote.version, 1)}`));
      box.appendChild(makeCard("Date", formatDateFr(quote.date)));
      box.appendChild(makeCard("Statut", safeText(quote.status, "draft")));
      box.appendChild(makeCard("Montant HT", formatMoneyFr2(quote.totalHt)));
      box.appendChild(makeCard("TVA", formatMoneyFr2(quote.vat)));
      box.appendChild(makeCard("TTC", formatMoneyFr2(quote.totalTtc)));
      box.appendChild(makeCard("Puissance", `${safeNumber(quote.powerKwc)} kWc`));
      box.appendChild(makeCard("Panneaux", `${safeNumber(quote.panelCount)} panneaux`));
      tabContent.appendChild(box);
      const actions = document.createElement("div");
      actions.className = "dp-action-row";
      const open = document.createElement("button");
      open.type = "button";
      open.className = "secondary-action";
      open.textContent = "Ouvrir le devis";
      open.addEventListener("click", () => openStudyQuote());
      const callQuote = document.createElement("button");
      callQuote.type = "button";
      callQuote.className = "secondary-action";
      callQuote.textContent = "Appeler un devis";
      callQuote.addEventListener("click", async () => {
        if (!current.clientId || !current.projectId) {
          state.error = "Client/projet non liés. Impossible d'appeler un devis.";
          render();
          return;
        }
        const folder = await loadClientFolder(current.clientId).catch(() => null);
        const compatibleQuotes = extractProjectQuotesFromFolder(folder, []);
        if (!compatibleQuotes.length) {
          state.error = "Aucun devis compatible disponible pour ce client/projet.";
          render();
          return;
        }
        state.selectedClientRow = state.selectedClientRow || { clientId: current.clientId, projectId: current.projectId, projectReference: current.reference };
        state.selectedFolder = folder;
        state.selectedProjectId = current.projectId;
        state.selectedProjectQuotes = compatibleQuotes;
        state.wizardOpen = true;
        state.wizardStep = 3;
        render();
      });
      const change = document.createElement("button");
      change.type = "button";
      change.className = "secondary-action";
      change.textContent = "Changer de devis";
      change.addEventListener("click", async () => {
        const folder = await loadClientFolder(current.clientId).catch(() => null);
        const compatibleQuotes = extractProjectQuotesFromFolder(folder, []);
        const candidate = compatibleQuotes.find((entry) => String(entry.quoteId || entry.id) !== String(current.quoteId || current.quoteSnapshot?.quoteId || current.quoteSnapshot?.id));
        if (!candidate) {
          state.error = "Aucune autre version de devis compatible à appliquer.";
          render();
          return;
        }
        const diffs = [
          ["Puissance", `${safeNumber(current.quoteSnapshot?.powerKwc)} -> ${safeNumber(candidate.powerKwc)}`],
          ["Panneaux", `${safeNumber(current.quoteSnapshot?.panelCount)} -> ${safeNumber(candidate.panelCount)}`],
          ["Modèle", `${safeText(current.quoteSnapshot?.panelLabel, "-")} -> ${safeText(candidate.panelLabel, "-")}`],
          ["Batterie", `${current.quoteSnapshot?.battery ? "Oui" : "Non"} -> ${candidate.battery ? "Oui" : "Non"}`],
          ["Montant TTC", `${formatMoneyFr2(current.quoteSnapshot?.totalTtc)} -> ${formatMoneyFr2(candidate.totalTtc)}`],
          ["Calepinage", `${safeText(current.layoutId || current.quoteSnapshot?.layoutId, "-")} -> ${safeText(candidate.layoutId, "-")}`]
        ];
        const confirmText = `Le dossier DP sera synchronisé avec le devis sélectionné. Une nouvelle version de la DP sera créée. Continuer ?\n\n${diffs.map(([label, value]) => `${label}: ${value}`).join("\n")}`;
        if (!window.confirm(confirmText)) {
          return;
        }
        current.quoteId = candidate.quoteId || candidate.id;
        current.quoteVersion = candidate.quoteVersion || candidate.version || 1;
        current.quoteSnapshot = candidate;
        current.layoutId = candidate.layoutId || current.layoutId;
        current.layoutVersion = candidate.layoutVersion || current.layoutVersion;
        current.currentVersion = Number(current.currentVersion || 1) + 1;
        current.lastSyncedFromQuoteAt = new Date().toISOString();
        saveStoredProject(current);
        state.selectedDossierId = current.projectId;
        state.dossiers = loadStoredProjects();
        render();
      });
      const refresh = document.createElement("button");
      refresh.type = "button";
      refresh.className = "primary-action";
      refresh.textContent = "Actualiser depuis le devis";
      refresh.addEventListener("click", async () => {
        const folder = await loadClientFolder(current.clientId).catch(() => null);
        const compatibleQuotes = extractProjectQuotesFromFolder(folder, []);
        const selectedQuote = compatibleQuotes.find((entry) => String(entry.quoteId || entry.id) === String(current.quoteId || current.quoteSnapshot?.quoteId || current.quoteSnapshot?.id) && Number(entry.quoteVersion || entry.version || 1) === Number(current.quoteVersion || current.quoteSnapshot?.quoteVersion || current.quoteSnapshot?.version || 1));
        if (!selectedQuote) {
          state.error = "Le devis a été modifié depuis la dernière synchronisation de la DP.";
          render();
          return;
        }
        current.quoteSnapshot = selectedQuote;
        current.layoutId = selectedQuote.layoutId || current.layoutId;
        current.layoutVersion = selectedQuote.layoutVersion || current.layoutVersion;
        current.lastSyncedFromQuoteAt = new Date().toISOString();
        saveStoredProject(current);
        state.dossiers = loadStoredProjects();
        await generateSelectedDossier();
      });
      actions.appendChild(open);
      actions.appendChild(callQuote);
      actions.appendChild(change);
      actions.appendChild(refresh);
      tabContent.appendChild(actions);
      const syncLabel = current.lastSyncedFromQuoteAt
        ? `Dernière synchronisation: ${formatDateFr(current.lastSyncedFromQuoteAt)}`
        : "Aucune synchronisation enregistrée.";
      tabContent.appendChild(makeCard("Synchronisation", syncLabel, current.lastSyncedFromQuoteAt ? "ok" : "warning"));
    } else if (state.activeTab === "location") {
      const geo = ensureGeoContext();
      const validation = geo.validation || {};
      tabContent.appendChild(makeCard("Point GPS chantier", `${safeText(geo.gpsLatitude, "-")} / ${safeText(geo.gpsLongitude, "-")} (${safeText(geo.gpsSource, "-")})`, geo.gpsLatitude != null && geo.gpsLongitude != null ? "ok" : "warning"));
      tabContent.appendChild(makeCard("Adresse chantier", `${safeText(geo.siteAddress, "-")} ${safeText(geo.sitePostalCode, "")} ${safeText(geo.siteCity, "")}`.trim() || "-"));
      tabContent.appendChild(makeCard("Toiture détectée", `${Array.isArray(geo.roofGeometries) ? geo.roofGeometries.length : 0} toiture(s) source`, Array.isArray(geo.roofGeometries) && geo.roofGeometries.length ? "ok" : "warning"));
      tabContent.appendChild(makeCard("Parcelle détectée", `${safeText(geo.parcelSection, "-")} ${safeText(geo.parcelNumber, "-")} (${safeText(geo.parcelArea, "-")} m2)`));

      const statusLabel = validation.gpsValidated
        ? `Validée le ${formatDateFr(validation.gpsValidatedAt)}`
        : "Non validée";
      tabContent.appendChild(makeCard("Validation localisation", statusLabel, validation.gpsValidated ? "ok" : "warning"));

      const actions = document.createElement("div");
      actions.className = "dp-action-row";
      const validateButton = document.createElement("button");
      validateButton.type = "button";
      validateButton.className = "primary-action";
      validateButton.textContent = "Valider la localisation du chantier";
      validateButton.disabled = !(geo.gpsLatitude != null && geo.gpsLongitude != null);
      validateButton.addEventListener("click", async () => {
        try {
          const nextValidation = {
            ...validation,
            gpsValidated: true,
            gpsValidatedAt: new Date().toISOString(),
            gpsValidatedBy: "dp-mairie-ui"
          };
          geo.validation = nextValidation;
          current.dpGeoContext = geo;
          await persistGeoValidationPatch(nextValidation);
          saveStoredProject(current);
          state.error = "Localisation GPS validée.";
          render();
        } catch (error) {
          state.error = error instanceof Error ? error.message : "Impossible de valider la localisation.";
          render();
        }
      });
      actions.appendChild(validateButton);
      tabContent.appendChild(actions);
    } else if (state.activeTab === "cadastre") {
      const geo = ensureGeoContext();
      const validation = geo.validation || {};
      tabContent.appendChild(makeCard("Cadastre", current.cadastralData?.reference || current.cadastralData?.section || "Aucune géométrie cadastrale saisie.", current.cadastralData?.reference ? "ok" : "warning"));
      tabContent.appendChild(makeCard("Coordonnées GPS", `${safeText(current.clientSnapshot?.latitude, current.cadastralData?.latitude || "-")} / ${safeText(current.clientSnapshot?.longitude, current.cadastralData?.longitude || "-")}`));
      const parcelActions = document.createElement("div");
      parcelActions.className = "dp-action-row";
      const findParcel = document.createElement("button");
      findParcel.type = "button";
      findParcel.className = "primary-action";
      findParcel.textContent = "Rechercher la parcelle autour du GPS toiture";
      findParcel.addEventListener("click", async () => {
        try {
          await searchParcelsAroundGps(current, geo);
          saveStoredProject(current);
          state.error = "Parcelles mises à jour.";
          render();
        } catch (error) {
          state.error = error instanceof Error ? error.message : "Recherche cadastrale impossible.";
          render();
        }
      });
      parcelActions.appendChild(findParcel);
      tabContent.appendChild(parcelActions);

      const parcels = Array.isArray(geo.cadastralParcels) ? geo.cadastralParcels : [];
      if (parcels.length) {
        const mapCard = document.createElement("div");
        mapCard.className = "dp-geo-map-card";
        mapCard.innerHTML = mapSvgFromGeoContext(geo);
        tabContent.appendChild(mapCard);

        const selector = document.createElement("select");
        selector.className = "dp-filter-select";
        const currentKey = `${safeText(geo.parcelSection, "")}-${safeText(geo.parcelNumber, "")}`;
        parcels.forEach((parcel, index) => {
          const option = document.createElement("option");
          const key = `${safeText(parcel.section, "")}-${safeText(parcel.number, "")}`;
          option.value = String(index);
          option.selected = key === currentKey;
          option.textContent = `${safeText(parcel.section, "-")} ${safeText(parcel.number, "-")} | ${safeText(parcel.surface, "-")} m2`;
          selector.appendChild(option);
        });
        selector.addEventListener("change", () => {
          const chosen = parcels[Number(selector.value)] || null;
          if (!chosen) return;
          geo.selectedParcel = {
            id: chosen.id,
            section: chosen.section,
            number: chosen.number,
            surface: chosen.surface,
            commune: chosen.commune
          };
          geo.selectedParcelGeometry = polygonFromAny(chosen.geometry);
          geo.parcelSection = chosen.section;
          geo.parcelNumber = chosen.number;
          geo.parcelArea = chosen.surface;
          current.dpGeoContext = geo;
          current.cadastralData = {
            ...(current.cadastralData || {}),
            section: chosen.section,
            number: chosen.number,
            surface: chosen.surface,
            selectedParcel: geo.selectedParcel
          };
          saveStoredProject(current);
          render();
        });
        tabContent.appendChild(makeCard("Parcelle sélectionnée", `${safeText(geo.parcelSection, "-")} ${safeText(geo.parcelNumber, "-")} (${safeText(geo.parcelArea, "-")} m2)`));
        tabContent.appendChild(selector);
      }

      const confirm = document.createElement("label");
      confirm.className = "dp-confirm-box";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = validation.cadastralValidated === true;
      checkbox.addEventListener("change", async () => {
        try {
          const nextValidation = {
            ...validation,
            cadastralValidated: checkbox.checked,
            cadastralValidatedAt: checkbox.checked ? new Date().toISOString() : null,
            cadastralValidatedBy: checkbox.checked ? "dp-mairie-ui" : null
          };
          geo.validation = nextValidation;
          current.dpGeoContext = geo;
          await persistGeoValidationPatch(nextValidation);
          saveStoredProject(current);
          state.error = checkbox.checked
            ? "Validation cadastrale enregistrée."
            : "Validation cadastrale retirée.";
          render();
        } catch (error) {
          state.error = error instanceof Error ? error.message : "Impossible de sauvegarder la validation cadastrale.";
          render();
        }
      });
      const caption = document.createElement("span");
      caption.textContent = " Je confirme que cette parcelle correspond au chantier.";
      confirm.appendChild(checkbox);
      confirm.appendChild(caption);
      tabContent.appendChild(confirm);
    } else if (state.activeTab === "layout") {
      tabContent.appendChild(makeCard("Calepinage validé", current.layoutSnapshot?.version ? `Version ${current.layoutSnapshot.version}` : "Aucun calepinage validé.", current.layoutSnapshot?.version ? "ok" : "warning"));
      const buttons = document.createElement("div");
      buttons.className = "dp-action-row";
      const open = document.createElement("button");
      open.type = "button";
      open.className = "secondary-action";
      open.textContent = "Créer ou modifier le calepinage";
      open.addEventListener("click", () => openLayout());
      const refresh = document.createElement("button");
      refresh.type = "button";
      refresh.className = "primary-action";
      refresh.textContent = "Actualiser le calepinage DP";
      refresh.addEventListener("click", () => generateSelectedDossier());
      buttons.appendChild(open);
      buttons.appendChild(refresh);
      tabContent.appendChild(buttons);
    } else if (state.activeTab === "photos") {
      const photos = Array.isArray(current.photos) ? current.photos : [];
      if (!photos.length) {
        tabContent.appendChild(makeCard("Photos", "Aucune photo disponible.", "warning"));
      } else {
        photos.forEach((photo, index) => {
          tabContent.appendChild(makeCard(`Photo ${index + 1}`, `${safeText(photo.fileName || photo.filename)} | ${safeText(photo.distanceType || photo.type)} | ${safeText(photo.comment || photo.source || "-")}`));
        });
      }
    } else if (state.activeTab === "cerfa") {
      if (!generated?.cerfaPdfBase64) {
        tabContent.appendChild(makeCard("CERFA", "Préremplissez le CERFA pour afficher le PDF officiel.", "warning"));
      } else {
        const iframe = document.createElement("iframe");
        iframe.className = "dp-pdf-preview";
        iframe.src = `data:application/pdf;base64,${generated.cerfaPdfBase64}`;
        iframe.title = "CERFA officiel rempli";
        tabContent.appendChild(iframe);
      }
    } else if (state.activeTab === "pieces") {
      const statuses = current.generated?.dpPiecesStatus || {};
      PIECE_LABELS.forEach((piece) => {
        const pieceStatus = statuses?.[piece]?.status || (piece === "DP3" ? "NON_GENERE" : "NON_GENERE");
        const card = document.createElement("div");
        card.className = "dp-piece-card";
        card.appendChild(createStatusBadge(pieceStatus));
        const title = document.createElement("strong");
        title.textContent = piece;
        card.appendChild(title);
        const meta = document.createElement("small");
        meta.textContent = statuses?.[piece]?.warnings?.length ? statuses[piece].warnings.join(" | ") : "Aucune alerte";
        card.appendChild(meta);
        tabContent.appendChild(card);
      });
    } else if (state.activeTab === "preview") {
      const delivery = generated?.visualDelivery || null;
      if (!generated?.pdfMairieCompletBase64 && !delivery) {
        tabContent.appendChild(makeCard("Aperçu", "Générez le dossier pour afficher les aperçus DP1/DP2/DP4.", "warning"));
      } else {
        const visual = current.validation?.visual || {};
        const visualBlocks = [
          ["dp1", "DP1", delivery?.dp1PdfBase64, delivery?.dp1PngBase64],
          ["dp2", "DP2", delivery?.dp2PdfBase64, delivery?.dp2PngBase64],
          ["dp4", "DP4", delivery?.dp4PdfBase64, delivery?.dp4PngBase64]
        ];
        visualBlocks.forEach(([key, label, pdfBase64, pngBase64]) => {
          const block = document.createElement("section");
          block.className = "dp-visual-piece";
          const title = document.createElement("h4");
          title.textContent = `Aperçu ${label}`;
          block.appendChild(title);
          if (pdfBase64) {
            const iframe = document.createElement("iframe");
            iframe.className = "dp-pdf-preview dp-pdf-preview--large";
            iframe.src = `data:application/pdf;base64,${pdfBase64}`;
            iframe.title = `Aperçu PDF ${label}`;
            block.appendChild(iframe);
          } else if (pngBase64) {
            const image = document.createElement("img");
            image.className = "dp-pdf-preview dp-pdf-preview--large";
            image.alt = `Aperçu ${label}`;
            image.src = `data:image/png;base64,${pngBase64}`;
            block.appendChild(image);
          } else {
            block.appendChild(makeCard(label, `${label} non générée.`, "warning"));
          }

          const controls = document.createElement("div");
          controls.className = "dp-action-row";
          const conformBtn = document.createElement("button");
          conformBtn.type = "button";
          conformBtn.className = "secondary-action";
          conformBtn.textContent = "Conforme";
          conformBtn.addEventListener("click", () => {
            current.validation = current.validation || { status: "BROUILLON", items: [] };
            current.validation.visual = {
              ...(current.validation.visual || {}),
              [`${key}Decision`]: "CONFORME",
              [`${key}`]: true,
              updatedAt: new Date().toISOString(),
              updatedBy: "dp-mairie-ui"
            };
            saveStoredProject(current);
            render();
          });
          const rejectBtn = document.createElement("button");
          rejectBtn.type = "button";
          rejectBtn.className = "secondary-action";
          rejectBtn.textContent = "Non conforme";
          rejectBtn.addEventListener("click", () => {
            current.validation = current.validation || { status: "BROUILLON", items: [] };
            current.validation.visual = {
              ...(current.validation.visual || {}),
              [`${key}Decision`]: "NON_CONFORME",
              [`${key}`]: false,
              updatedAt: new Date().toISOString(),
              updatedBy: "dp-mairie-ui"
            };
            saveStoredProject(current);
            render();
          });
          const comment = document.createElement("textarea");
          comment.className = "dp-comment-input";
          comment.rows = 2;
          comment.placeholder = `Commentaire ${label}`;
          comment.value = String(visual?.[`${key}Comment`] || "");
          comment.addEventListener("change", () => {
            current.validation = current.validation || { status: "BROUILLON", items: [] };
            current.validation.visual = {
              ...(current.validation.visual || {}),
              [`${key}Comment`]: comment.value,
              updatedAt: new Date().toISOString(),
              updatedBy: "dp-mairie-ui"
            };
            saveStoredProject(current);
          });
          controls.appendChild(conformBtn);
          controls.appendChild(rejectBtn);
          controls.appendChild(comment);
          block.appendChild(controls);
          tabContent.appendChild(block);
        });

        if (generated?.pdfMairieCompletBase64) {
          const pdfTitle = document.createElement("h4");
          pdfTitle.textContent = "Aperçu PDF mairie complet";
          const pdf = document.createElement("iframe");
          pdf.className = "dp-pdf-preview dp-pdf-preview--large";
          pdf.src = `data:application/pdf;base64,${generated.pdfMairieCompletBase64}`;
          pdf.title = "PDF mairie complet";
          tabContent.appendChild(pdfTitle);
          tabContent.appendChild(pdf);
        }
      }
    } else if (state.activeTab === "validation") {
      const visualState = getVisualValidationState(current);
      const readinessState = evaluateDossierInputChecklist(current);
      const pieceRows = ["dp1", "dp2", "dp4"].map((key) => ({
        key,
        label: key.toUpperCase(),
        hasPreview: piecePreviewExists(current, key),
        decision: String(visualState?.[`${key}Decision`] || ""),
        commentOk: String(visualState?.[`${key}Comment`] || "").trim().length > 0,
        complete: isPieceVisualValidationComplete(current, key)
      }));

      const checklist = document.createElement("div");
      checklist.className = "dp-validation-list";
      const rows = [
        ["CERFA visible et rempli", Boolean(generated?.cerfaPdfBase64)],
        ["Intrants dossier complets", readinessState.ready],
        ["DP1 preview + conformité + commentaire", pieceRows[0].complete],
        ["DP2 preview + conformité + commentaire", pieceRows[1].complete],
        ["DP4 preview + conformité + commentaire", pieceRows[2].complete],
        ["Aucune page vide", pieceRows.every((item) => item.hasPreview)]
      ];
      rows.forEach(([label, ok]) => {
        const row = document.createElement("div");
        row.className = "dp-validation-row";
        row.innerHTML = `<strong>${label}</strong><span>${ok ? "Conforme" : "Non conforme"}</span><small>${ok ? "OK" : "Bloquant"}</small>`;
        checklist.appendChild(row);
      });
      tabContent.appendChild(checklist);

      const matrix = document.createElement("pre");
      matrix.className = "dp-readiness-matrix";
      matrix.textContent = [
        "MATRICE FINALE (OUI/NON)",
        ...evaluateDossierInputChecklist(current).items.map((item) => `${item.label}: ${toOuiNon(item.ok)}`),
        `dp1 conforme: ${toOuiNon(pieceRows[0].complete)}`,
        `dp2 conforme: ${toOuiNon(pieceRows[1].complete)}`,
        `dp4 conforme: ${toOuiNon(pieceRows[2].complete)}`,
        `DOSSIER PRÊT: ${toOuiNon(readinessState.ready && pieceRows.every((item) => item.complete))}`
      ].join("\n");
      tabContent.appendChild(matrix);

      const visualSection = document.createElement("div");
      visualSection.className = "dp-validation-list";
      const visualTitle = document.createElement("h4");
      visualTitle.textContent = "Validation visuelle obligatoire";
      visualSection.appendChild(visualTitle);

      [
        ["dp1", "DP1 validé visuellement"],
        ["dp2", "DP2 validé visuellement"],
        ["dp4", "DP4 validé visuellement"]
      ].forEach(([key, label]) => {
        const previewOk = piecePreviewExists(current, key);
        const keyUpper = String(key).toUpperCase();
        const commentText = String(visualState?.[`${key}Comment`] || "").trim();
        const row = document.createElement("label");
        row.className = "dp-confirm-box";
        const input = document.createElement("input");
        input.type = "checkbox";
        input.checked = Boolean(visualState[key]);
        input.disabled = !previewOk;
        input.addEventListener("change", async () => {
          if (input.checked && !previewOk) {
            state.error = `${keyUpper} non disponible: générez et vérifiez l'aperçu avant validation.`;
            input.checked = false;
            render();
            return;
          }
          if (input.checked && !commentText) {
            state.error = `${keyUpper} bloqué: ajoutez un commentaire dans l'onglet Aperçu.`;
            input.checked = false;
            render();
            return;
          }
          current.validation = current.validation || { status: "BROUILLON", items: [] };
          current.validation.visual = {
            ...(current.validation.visual || {}),
            [key]: input.checked,
            [`${key}Decision`]: input.checked ? "CONFORME" : current.validation.visual?.[`${key}Decision`] || "",
            updatedAt: new Date().toISOString(),
            updatedBy: "dp-mairie-ui"
          };
          try {
            await apiJson(`/api/internal/projects/${encodeURIComponent(current.projectId)}/state`, {
              method: "PATCH",
              body: {
                sourceModule: "dpMairieV1",
                eventType: "dp.mairie.visual.validation.updated",
                actor: "dp-mairie-ui",
                changes: {
                  dpMairieV1: {
                    visualValidation: {
                      dp1: current.validation.visual.dp1 === true,
                      dp2: current.validation.visual.dp2 === true,
                      dp4: current.validation.visual.dp4 === true,
                      updatedAt: current.validation.visual.updatedAt,
                      updatedBy: current.validation.visual.updatedBy
                    }
                  }
                },
                payload: {
                  module: "dp-mairie-ui"
                }
              }
            });
          } catch (error) {
            state.error = error instanceof Error ? error.message : "Impossible de sauvegarder la validation visuelle.";
          }
          saveStoredProject(current);
          state.dossiers = loadStoredProjects();
          render();
        });
        const caption = document.createElement("span");
        caption.textContent = ` ${label}${previewOk ? "" : " (aperçu absent)"}`;
        row.appendChild(input);
        row.appendChild(caption);
        visualSection.appendChild(row);
      });
      tabContent.appendChild(visualSection);

      const visualDone = isVisualValidationComplete(current);
      tabContent.appendChild(
        makeCard(
          "Statut visuel",
          visualDone
            ? "DP1, DP2 et DP4 sont validés visuellement."
            : "Validation visuelle incomplète: décisions conformes et commentaires requis pour DP1/DP2/DP4.",
          visualDone ? "ok" : "warning"
        )
      );

      const button = document.createElement("button");
      button.type = "button";
      button.className = "primary-action";
      button.textContent = "Valider le dossier";
      button.disabled = !generated?.depositReadiness?.readyToDeposit || !visualDone || !readinessState.ready;
      tabContent.appendChild(button);
    } else if (state.activeTab === "history") {
      const history = loadStoredProjects().filter((item) => item.clientId === current.clientId || item.projectId === current.projectId);
      if (!history.length) {
        tabContent.appendChild(makeCard("Historique", "Aucune version enregistrée.", "warning"));
      } else {
        history.sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""))).forEach((item) => {
          tabContent.appendChild(makeCard(`Version ${item.currentVersion || 1}`, `${formatDateFr(item.updatedAt)} | ${safeText(item.status, "-")} | ${safeText(item.quoteSnapshot?.reference, "-")}`));
        });
      }
    }

    section.appendChild(tabContent);
  }

  function selectedLabel(value, fallback) {
    const text = String(value || "").trim();
    return text || fallback;
  }

  function render() {
    if (!pageRoot) return;
    clearElement(pageRoot);

    const shell = document.createElement("section");
    shell.className = "dp-mairie-workspace";

    const header = document.createElement("header");
    header.className = "dp-mairie-header";
    header.innerHTML = `<div><h1>DP MAIRIE</h1></div>`;
    shell.appendChild(header);

    const actionBar = document.createElement("div");
    actionBar.className = "dp-action-row dp-action-row--top";
    const newDpBtn = document.createElement("button");
    newDpBtn.type = "button";
    newDpBtn.className = "primary-action";
    newDpBtn.textContent = "+ Nouvelle DP";
    newDpBtn.addEventListener("click", () => {
      state.showArchives = false;
      state.error = "";
      setWizardStep(1);
    });
    const archivesBtn = document.createElement("button");
    archivesBtn.type = "button";
    archivesBtn.className = "secondary-action";
    archivesBtn.textContent = "Archives";
    archivesBtn.addEventListener("click", () => {
      state.showArchives = true;
      state.wizardOpen = false;
      state.filter = "archived";
      render();
    });
    actionBar.appendChild(newDpBtn);
    actionBar.appendChild(archivesBtn);

    if (state.showArchives) {
      const backBtn = document.createElement("button");
      backBtn.type = "button";
      backBtn.className = "secondary-action";
      backBtn.textContent = "Retour";
      backBtn.addEventListener("click", () => {
        state.showArchives = false;
        state.filter = "active";
        render();
      });
      actionBar.appendChild(backBtn);
    }

    shell.appendChild(actionBar);

    if (state.error) {
      shell.appendChild(makeCard("Information", getFriendlyErrorMessage(state.error), "warning"));
    }

    const body = document.createElement("div");
    body.className = "dp-mairie-body";

    const mainSection = document.createElement("section");
    mainSection.className = "dp-mairie-list";

    if (state.wizardOpen) {
      renderWizard(mainSection);
      const closeWizard = document.createElement("button");
      closeWizard.type = "button";
      closeWizard.className = "secondary-action";
      closeWizard.textContent = "Fermer";
      closeWizard.addEventListener("click", () => {
        state.wizardOpen = false;
        render();
      });
      mainSection.appendChild(closeWizard);
      body.appendChild(mainSection);
      shell.appendChild(body);
      clearElement(pageRoot);
      pageRoot.appendChild(shell);
      return;
    }

    const listHeader = document.createElement("div");
    listHeader.className = "dp-list-header";
    const listTitle = document.createElement("h3");
    listTitle.textContent = state.showArchives ? "Archives" : "DP enregistrées";
    listHeader.appendChild(listTitle);
    const search = document.createElement("input");
    search.type = "search";
    search.placeholder = state.showArchives
      ? "Rechercher client, référence DP, devis, adresse, date"
      : "Rechercher client, référence DP, devis ou adresse";
    search.value = state.showArchives ? state.archiveSearch : state.search;
    search.addEventListener("input", () => {
      if (state.showArchives) {
        state.archiveSearch = search.value;
      } else {
        state.search = search.value;
      }
      render();
    });
    listHeader.appendChild(search);
    mainSection.appendChild(listHeader);

    const storedRows = loadStoredProjects();
    const filteredRows = storedRows.filter((dossier) => {
      const isArchived = isArchivedStatus(dossier.status);
      if (state.showArchives && !isArchived) return false;
      if (!state.showArchives && isArchived) return false;
      const query = normalizeText(state.showArchives ? state.archiveSearch : state.search);
      if (!query) return true;
      return normalizeText([
        dossier.reference,
        dossier.clientSnapshot?.fullName,
        dossier.clientSnapshot?.address,
        dossier.quoteSnapshot?.reference,
        dossier.updatedAt,
        dossier.finalizedAt
      ].join(" ")).includes(query);
    });

    if (state.loading) {
      mainSection.appendChild(makeCard("Chargement", "Récupération des dossiers DP...", "info"));
      body.appendChild(mainSection);
      shell.appendChild(body);
      clearElement(pageRoot);
      pageRoot.appendChild(shell);
      return;
    }

    const table = document.createElement("table");
    table.className = "dp-mairie-table";
    table.innerHTML = state.showArchives
      ? `
        <thead>
          <tr>
            <th>Référence</th>
            <th>Client</th>
            <th>Adresse</th>
            <th>Devis</th>
            <th>Date finalisation</th>
            <th>Date archivage</th>
            <th>Statut</th>
            <th>Actions</th>
          </tr>
        </thead>`
      : `
        <thead>
          <tr>
            <th>Référence</th>
            <th>Client</th>
            <th>Adresse chantier</th>
            <th>Devis</th>
            <th>Date</th>
            <th>Statut</th>
            <th>Version</th>
            <th>Actions</th>
          </tr>
        </thead>`;

    const tbody = document.createElement("tbody");
    filteredRows.sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""))).forEach((dossier) => {
      const tr = document.createElement("tr");
      if (state.showArchives) {
        tr.innerHTML = `
          <td>${safeText(dossier.reference, "-")}</td>
          <td>${safeText(dossier.clientSnapshot?.fullName, "-")}</td>
          <td>${safeText(dossier.quoteSnapshot?.address || dossier.clientSnapshot?.address, "-")}</td>
          <td>${safeText(dossier.quoteSnapshot?.reference, "-")}</td>
          <td>${formatDateFr(dossier.finalizedAt)}</td>
          <td>${formatDateFr(dossier.archivedAt)}</td>
          <td>${getStatusLabel(dossier.status)}</td>
          <td></td>
        `;
      } else {
        tr.innerHTML = `
          <td>${safeText(dossier.reference, "-")}</td>
          <td>${safeText(dossier.clientSnapshot?.fullName, "-")}</td>
          <td>${safeText(dossier.quoteSnapshot?.address || dossier.clientSnapshot?.address, "-")}</td>
          <td>${safeText(dossier.quoteSnapshot?.reference, "-")}</td>
          <td>${formatDateFr(dossier.updatedAt)}</td>
          <td>${getStatusLabel(dossier.status)}</td>
          <td>V${safeText(dossier.currentVersion, 1)}</td>
          <td></td>
        `;
      }
      const actionsCell = tr.lastElementChild;
      const actionsWrap = document.createElement("div");
      actionsWrap.className = "dp-action-row";

      const open = document.createElement("button");
      open.type = "button";
      open.className = "secondary-action";
      open.textContent = "Ouvrir";
      open.addEventListener("click", () => {
        state.selectedDossierId = dossier.projectId;
        state.wizardOpen = true;
        state.wizardStep = 3;
        render();
      });
      actionsWrap.appendChild(open);

      if (state.showArchives) {
        const download = document.createElement("button");
        download.type = "button";
        download.className = "secondary-action";
        download.textContent = "Télécharger";
        download.addEventListener("click", () => {
          const pdfPayload = dossier.generated?.pdfMairieCompletBase64 || dossier.generated?.cerfaPdfBase64;
          if (pdfPayload) {
            downloadFromBase64(pdfPayload, `${safeText(dossier.reference, "dp")}_archive.pdf`, "application/pdf");
            return;
          }
          downloadFromBase64(dossier.generated?.archiveZipBase64 || dossier.generated?.zipBase64, `${safeText(dossier.reference, "dp")}_archive.zip`, "application/zip");
        });

        const restore = document.createElement("button");
        restore.type = "button";
        restore.className = "secondary-action";
        restore.textContent = "Restaurer";
        restore.addEventListener("click", () => {
          restoreDossier(dossier);
          render();
        });
        actionsWrap.appendChild(download);
        actionsWrap.appendChild(restore);
      } else {
        const download = document.createElement("button");
        download.type = "button";
        download.className = "secondary-action";
        download.textContent = "Télécharger";
        download.addEventListener("click", () => {
          downloadFromBase64(dossier.generated?.pdfMairieCompletBase64 || dossier.generated?.cerfaPdfBase64, `${safeText(dossier.reference, "dp")}.pdf`, "application/pdf");
        });

        const archive = document.createElement("button");
        archive.type = "button";
        archive.className = "secondary-action";
        archive.textContent = "Archiver";
        archive.addEventListener("click", () => {
          archiveDossier(dossier);
          render();
        });
        actionsWrap.appendChild(download);
        actionsWrap.appendChild(archive);
      }

      actionsCell.appendChild(actionsWrap);
      tbody.appendChild(tr);
    });

    table.appendChild(tbody);
    if (!filteredRows.length) {
      mainSection.appendChild(
        makeCard(
          state.showArchives ? "Archives" : "Dossiers DP",
          state.showArchives ? "Aucun dossier archivé pour le moment." : "Aucun dossier enregistré pour le moment.",
          "info"
        )
      );
    } else {
      mainSection.appendChild(table);
    }
    body.appendChild(mainSection);
    shell.appendChild(body);

    clearElement(pageRoot);
    pageRoot.appendChild(shell);
  }

  return {
    mount() {
      loadClients();
    },
    refresh() {
      state.dossiers = loadStoredProjects();
      render();
    },
    setFilter(filter) {
      state.filter = filter;
      render();
    },
    selectProjectById(projectId) {
      const stored = getStoredProject(projectId);
      if (stored) {
        state.selectedDossierId = stored.projectId;
        state.wizardOpen = false;
        state.activeTab = "information";
        render();
      }
    },
    openSelectedProject() {
      openClient();
    },
    async preselectQuoteSelection(selection) {
      return preselectQuoteSelection(selection);
    }
  };
}
