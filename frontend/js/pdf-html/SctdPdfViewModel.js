import {
  formatCurrencyFr,
  formatDateFr,
  formatEnergyKwh,
  formatNumberFr,
  formatPercentFr,
  formatPhoneFr,
  formatPowerKwc,
  formatNullable,
  formatVatRateFr
} from "./SctdPdfFormatters.js";
import { normalizeFrenchAddress, sanitizeHtmlText, sanitizeNullableText, sanitizePdfText } from "./SctdPdfSanitizer.js";
import { buildSctdDocumentCoverV1 } from "./SctdDocumentCoverV1.js";
import { SCTD_CGV_2026_TEXT } from "./SctdCgvText2026.js";
import { buildIndependentQuoteSetV1, calculateQuoteSectionTotalsV1, isBatteryQuoteLineV1, getBatteryQuoteNumber } from "../study-quote/QuoteSectionRoutingV1.js";
import { distributeAnnualConsumptionByMonthV1, buildMonthlyProductionChartV1, buildMonthlyProductionConsumptionChartV1, buildBatteryComparisonChartV1, buildTypicalDayChartV1 } from "./SctdPdfChartsV1.js";

function safeNumber(value) {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "string" && value.trim() === "") {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseLocalizedDecimal(value) {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  const raw = String(value).trim();
  if (!raw) {
    return null;
  }
  const normalized = raw
    .replace(/\s+/g, "")
    .replace(/€/g, "")
    .replace(/kwh/gi, "")
    .replace(/,/g, ".");
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function hasText(value) {
  return String(value || "").trim().length > 0;
}

function normalizeNumeric(value, digits = 3) {
  const parsed = safeNumber(value);
  return parsed === null ? null : Number(parsed.toFixed(digits));
}

function normalizeTextToken(value) {
  return sanitizePdfText(value || "").toLowerCase();
}

function splitFrenchAddressParts(rawAddress = "", explicitPostalCode = "", explicitCity = "") {
  const normalizedRaw = normalizeFrenchAddress(sanitizeNullableText(rawAddress, ""));
  const normalizedPostal = sanitizeNullableText(explicitPostalCode, "");
  const normalizedCity = sanitizeNullableText(explicitCity, "");

  const parsed = normalizedRaw.match(/^(.*?)(?:,\s*)?(\d{5})\s+([A-Za-zÀ-ÖØ-öø-ÿ' -]+)$/);
  const parsedStreet = parsed ? sanitizePdfText(parsed[1]).replace(/[;,]+$/g, "").trim() : normalizedRaw;
  const parsedPostal = parsed ? sanitizePdfText(parsed[2]).trim() : "";
  const parsedCity = parsed ? sanitizePdfText(parsed[3]).trim() : "";

  const postalCode = normalizedPostal || parsedPostal;
  const city = normalizedCity || parsedCity;

  let street = parsedStreet || normalizedRaw;
  if (street && postalCode && city) {
    const escapedCity = city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const trailingPostalCity = new RegExp(`(?:,\\s*)?${postalCode}\\s+${escapedCity}$`, "i");
    street = street.replace(trailingPostalCity, "").replace(/[;,]+$/g, "").trim();
  }

  return {
    street: sanitizePdfText(street),
    postalCode,
    city
  };
}

function hasPositiveNumber(value) {
  return Number.isFinite(Number(value)) && Number(value) > 0;
}

function hasMonthlyValues(values = []) {
  return Array.isArray(values) && values.some((value) => hasPositiveNumber(value));
}

function normalizeAbsoluteUrl(value = "") {
  const raw = String(value || "").trim();
  if (!raw) {
    return "";
  }
  if (/^https?:\/\//i.test(raw) || /^data:/i.test(raw)) {
    return raw;
  }
  try {
    return new URL(raw, window.location.origin).href;
  } catch {
    return raw;
  }
}

function normalizePublicOnlineUrl(value = "") {
  const normalized = normalizeAbsoluteUrl(value);
  if (!/^https?:\/\//i.test(normalized)) {
    return "";
  }
  try {
    const parsed = new URL(normalized);
    if (isLocalOnlyHost(parsed.hostname)) {
      return "";
    }
    if (String(parsed.pathname || "").startsWith("/api/products/")) {
      return "";
    }
    return normalized;
  } catch {
    return "";
  }
}

function getDocumentPublicBaseUrl() {
  const configured = String(window?.__APP_CONFIG__?.documentPublicBaseUrl || "").trim();
  if (configured) {
    return configured.replace(/\/$/, "");
  }
  return String(window?.location?.origin || "").trim().replace(/\/$/, "");
}

function isLocalOnlyHost(hostname = "") {
  const host = String(hostname || "").trim().toLowerCase();
  return host === "localhost" || host === "127.0.0.1";
}

function normalizeDocumentDownloadUrl(value = "") {
  const raw = String(value || "").trim();
  if (!raw) {
    return "";
  }

  const base = getDocumentPublicBaseUrl();
  if (!base) {
    return "";
  }

  try {
    if (/^https?:\/\//i.test(raw)) {
      const parsed = new URL(raw);
      if (parsed.pathname.startsWith("/api/products/")) {
        return `${base}${parsed.pathname}${parsed.search}${parsed.hash}`;
      }
      if (isLocalOnlyHost(parsed.hostname)) {
        return "";
      }
      return raw;
    }

    const parsedRelative = new URL(raw, base);
    if (parsedRelative.pathname.startsWith("/api/products/")) {
      return `${base}${parsedRelative.pathname}${parsedRelative.search}${parsedRelative.hash}`;
    }
    return "";
  } catch {
    return "";
  }
}

function svgMarkupToDataUrl(svgMarkup = "") {
  const cleanMarkup = String(svgMarkup || "").trim();
  if (!cleanMarkup) {
    return "";
  }
  try {
    const utf8 = unescape(encodeURIComponent(cleanMarkup));
    const base64 = btoa(utf8);
    return `data:image/svg+xml;base64,${base64}`;
  } catch {
    return "";
  }
}

function buildSupplementaryResourcesHtml(sourceContext = {}) {
  const catalogItems = Array.isArray(sourceContext?.productCatalog) ? sourceContext.productCatalog : [];
  const explicitResources = Array.isArray(sourceContext?.resourceDocuments) ? sourceContext.resourceDocuments : [];
  const looksLikeResource = (item = {}) => {
    if (!item || typeof item !== "object") {
      return false;
    }
    if (item?.isResource === true) {
      return true;
    }
    const token = [
      item?.category,
      item?.subCategory,
      item?.resourceType,
      item?.designation,
      item?.description
    ].map((value) => String(value || "").toLowerCase()).join(" ");
    const hasResourceHint = /ressource|document|documentation|catalogue|catalog/.test(token);
    const hasLinkOrFile = Boolean(String(item?.publicUrl || "").trim() || String(item?.datasheetUrl || "").trim());
    return (item?.isProduct === false && hasResourceHint)
      || (hasResourceHint && hasLinkOrFile && item?.isProduct !== true)
      || (String(item?.resourceType || "").trim().length > 0 && item?.isProduct !== true);
  };
  const mergedCandidates = [...catalogItems, ...explicitResources];
  const seenResourceIds = new Set();
  const resources = mergedCandidates
    .filter((item) => looksLikeResource(item))
    .filter((item) => item?.active !== false)
    .filter((item) => {
      const key = String(item?.productId || item?.designation || "").trim().toLowerCase();
      if (!key || seenResourceIds.has(key)) {
        return false;
      }
      seenResourceIds.add(key);
      return true;
    })
    .sort((left, right) => Number(left?.displayOrder || 0) - Number(right?.displayOrder || 0));

  if (!resources.length) {
    return "";
  }

  const rows = resources.map((resource, index) => {
    const title = sanitizeHtmlText(String(resource?.designation || resource?.model || "Document utile").trim() || "Document utile");
    const kind = sanitizeHtmlText(String(resource?.resourceType || "document").trim() || "document");
    const details = sanitizeHtmlText(String(resource?.description || "").trim());
    const downloadUrl = normalizeDocumentDownloadUrl(
      String(resource?.publicUrl || resource?.datasheetUrl || resource?.url || "").trim()
    );
    const downloadLink = downloadUrl
      ? `<a class=\"resources-doc-link\" href=\"${sanitizeHtmlText(downloadUrl)}\" target=\"_blank\" rel=\"noopener noreferrer\">LIEN DE TELECHARGEMENT</a>`
      : "";
    const unavailableMessage = !downloadLink
      ? '<p class="resources-doc-unavailable">Le document n\'est momentanément pas disponible.</p>'
      : "";
    const links = downloadLink;
    return `<article class=\"resources-doc-card\"><h3>${index + 1}. ${title}</h3><p class=\"resources-doc-meta\"><strong>Type:</strong> ${kind}</p>${details ? `<p class=\"resources-doc-description\">${details}</p>` : ""}${links ? `<div class=\"resources-doc-actions\">${links}</div>` : ""}${unavailableMessage}</article>`;
  }).join("\n");

  return `<section class=\"terms-resources\"><div class=\"resources-doc-grid\">${rows}</div></section>`;
}

function buildTermsHtml(cgvText, sourceContext = {}) {
  const blocks = String(cgvText || "").split(/\n\n+/).map((item) => item.trim()).filter(Boolean);
  const termsBlocks = [];
  const withdrawalBlocks = [];
  let inWithdrawal = false;

  blocks.forEach((block) => {
    if (/^BORDEREAU DE R[ÉE]TRACTATION/i.test(block)) {
      inWithdrawal = true;
    }
    if (inWithdrawal) {
      withdrawalBlocks.push(block);
      return;
    }
    termsBlocks.push(block);
  });

  const termsHtmlBody = termsBlocks.map((block) => {
    const safe = sanitizeHtmlText(block).replace(/\n/g, "<br>");
    if (/^CONDITIONS G[ÉE]N[ÉE]RALES DE VENTE/i.test(block)) {
      return `<h2>${safe.replace("VENTESCTD", "VENTE<br>SCTD")}</h2>`;
    }
    if (/^Article\s+\d+/i.test(block)) {
      const parts = safe.split("<br>");
      const title = parts.shift() || safe;
      const body = parts.join("<br>");
      return `<article class="terms-article"><h3>${title}</h3>${body ? `<p>${body}</p>` : ""}</article>`;
    }
    return `<p>${safe}</p>`;
  }).join("\n");

  const termsHtml = termsHtmlBody;

  const withdrawalIntro = withdrawalBlocks.length > 0
    ? withdrawalBlocks
      .map((block, index) => index === 0
        ? `<h2>${sanitizeHtmlText(block)}</h2>`
        : `<p>${sanitizeHtmlText(block).replace(/\n/g, "<br>")}</p>`)
      .join("\n")
    : "";

  const withdrawalHtml = `${withdrawalIntro}
    <section class="withdrawal-form-grid">
      <h3>Formulaire de rétractation</h3>
      <p>(Veuillez completer et renvoyer ce formulaire uniquement si vous souhaitez vous retracter du contrat.)</p>
      <p>Je / Nous (*) vous notifie / notifions (*) par la presente ma / notre (*) retractation du contrat portant sur la prestation ci-dessous :</p>
      <table class="pdf-table withdrawal-form-table">
        <tbody>
          <tr><th>Commande concernee</th><td>.............................................................................................................</td></tr>
          <tr><th>Date de commande</th><td>.............................................................................................................</td></tr>
          <tr><th>Nom du / des client(s)</th><td>.............................................................................................................</td></tr>
          <tr><th>Adresse du / des client(s)</th><td>.............................................................................................................</td></tr>
          <tr><th>Date</th><td>.............................................................................................................</td></tr>
          <tr><th>Signature du / des client(s)</th><td style="height:20mm;">&nbsp;</td></tr>
        </tbody>
      </table>
      <small>(*) Rayez la mention inutile.</small>
    </section>`;

  return { termsHtml, withdrawalHtml };
}


function normalizePositiveIntegerQuantityV1(value) {
  if (value === null || value === undefined || String(value).trim() === "") {
    return null;
  }
  const parsed = Number(String(value).replace(/,/g, "."));
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }
  const rounded = Math.round(parsed);
  if (Math.abs(parsed - rounded) > 0.0001) {
    return null;
  }
  return rounded;
}

function normalizeLineFamilyTokenV1(line = {}) {
  const token = normalizeTextToken(
    line?.productFamily
    || line?.catalogProductMeta?.family
    || line?.family
    || ""
  );
  if (/^(panel|panneau|module|pv|photovoltaic?)$/.test(token)) {
    return "panel";
  }
  if (/^(structure|rail|coffret|inverter|onduleur|battery|batterie|service|other)$/.test(token)) {
    return token;
  }
  return "";
}

function hasPanelStructuredHintsV1(line = {}) {
  const categoryBlob = normalizeTextToken([
    line?.productCategory,
    line?.productSubCategory,
    line?.category,
    line?.subCategory,
    line?.catalogProductMeta?.category,
    line?.catalogProductMeta?.subCategory,
    line?.catalogProductMeta?.family,
    line?.snapshot?.category,
    line?.snapshot?.subCategory,
    line?.snapshot?.family
  ].filter(Boolean).join(" "));
  return /(panel|panneau|photovolta|module|pv)/i.test(categoryBlob);
}

function isExcludedNonPanelLineV1(line = {}, blob = "") {
  const normalized = blob || normalizeTextToken([
    line?.designation,
    line?.description,
    line?.reference,
    line?.productCategory,
    line?.productSubCategory,
    line?.category,
    line?.catalogProductMeta?.category,
    line?.catalogProductMeta?.subCategory
  ].filter(Boolean).join(" "));
  return /(structure|rail|crochet|fixation|support|coffret|onduleur|inverter|micro\s*onduleur|batter|service|prestation|pose|raccordement|mise\s+en\s+service|administrat|livraison|consommable|forfait|protection\s+ac|protection\s+dc|parafoudre|disjoncteur)/i.test(normalized);
}

function isPanelQuoteLineV1(line = {}) {
  if (line?.notice === true) {
    return false;
  }
  const family = normalizeLineFamilyTokenV1(line);
  if (family === "panel") {
    return true;
  }
  if (family) {
    return false;
  }
  if (hasPanelStructuredHintsV1(line)) {
    return true;
  }
  const blob = normalizeTextToken([
    line?.designation,
    line?.description,
    line?.reference
  ].filter(Boolean).join(" "));
  if (!/(panel|panneau|module|photovolta|photovoltaique|pv)/i.test(blob)) {
    return false;
  }
  return !isExcludedNonPanelLineV1(line, blob);
}

function resolveLineQuantityV1(line = {}) {
  const directSnapshot = line?.snapshot && typeof line.snapshot === "object"
    ? line.snapshot
    : (line?.technicalSnapshot && typeof line.technicalSnapshot === "object"
      ? line.technicalSnapshot
      : null);
  const candidates = [
    { source: "snapshot.quantity", value: directSnapshot?.quantity },
    { source: "quantity", value: line?.quantity },
    { source: "qty", value: line?.qty },
    { source: "count", value: line?.count },
    { source: "units", value: line?.units },
    { source: "amount", value: line?.amount },
    { source: "lineQuantity", value: line?.lineQuantity }
  ];

  for (const candidate of candidates) {
    const normalized = normalizePositiveIntegerQuantityV1(candidate.value);
    if (normalized !== null) {
      return {
        quantity: normalized,
        source: candidate.source,
        raw: candidate.value,
        valid: true
      };
    }
  }

  return {
    quantity: null,
    source: "",
    raw: null,
    valid: false
  };
}

function resolveModuleIdCountFallbackV1(quote = {}, panelLines = []) {
  const moduleIds = new Set();
  const quoteModules = Array.isArray(quote?.modules) ? quote.modules : [];
  quoteModules.forEach((module) => {
    const id = String(module?.id || module?.moduleId || module || "").trim();
    if (id) {
      moduleIds.add(id);
    }
  });
  panelLines.forEach((line) => {
    const pool = [
      ...(Array.isArray(line?.modules) ? line.modules : []),
      ...(Array.isArray(line?.moduleIds) ? line.moduleIds : [])
    ];
    pool.forEach((entry) => {
      const id = String(entry?.id || entry?.moduleId || entry || "").trim();
      if (id) {
        moduleIds.add(id);
      }
    });
  });
  return moduleIds.size > 0 ? moduleIds.size : null;
}

function resolvePanelUnitPowerWForLineV1(line = {}) {
  const directCandidates = [
    line?.snapshot?.panelPowerW,
    line?.snapshot?.unitPowerW,
    line?.catalogProductMeta?.powerWp,
    line?.catalogProductMeta?.powerW,
    line?.powerWp,
    line?.powerW
  ];
  for (const candidate of directCandidates) {
    const watts = Number(candidate);
    if (Number.isFinite(watts) && watts > 0) {
      return Number(watts.toFixed(0));
    }
  }
  const textCandidates = [
    line?.snapshot?.designation,
    line?.snapshot?.description,
    line?.designation,
    line?.description,
    line?.reference,
    line?.catalogProductMeta?.power,
    line?.catalogProductMeta?.designation,
    line?.catalogProductMeta?.description
  ];
  for (const candidate of textCandidates) {
    const watts = inferUnitPowerWFromText(candidate);
    if (Number.isFinite(watts) && watts > 0) {
      return Number(watts.toFixed(0));
    }
  }
  return null;
}

function resolvePanelLinesFromQuoteV1(quote = {}) {
  const items = Array.isArray(quote?.items) ? quote.items : [];
  const allPanelLines = [];
  const activePanelLines = [];
  const invalidPanelLines = [];
  const quantityResolution = [];

  items.forEach((item, index) => {
    if (!isPanelQuoteLineV1(item)) {
      return;
    }
    const quantity = resolveLineQuantityV1(item);
    const line = {
      index,
      code: Number(item?.code || 0) || null,
      designation: String(item?.designation || "").trim(),
      selectedProductId: String(item?.selectedProductId || "").trim(),
      modules: Array.isArray(item?.modules) ? item.modules : [],
      moduleIds: Array.isArray(item?.moduleIds) ? item.moduleIds : [],
      quantity: quantity.quantity,
      quantitySource: quantity.source,
      quantityValid: quantity.valid,
      panelPowerW: resolvePanelUnitPowerWForLineV1(item)
    };
    allPanelLines.push(line);
    quantityResolution.push({
      index,
      code: line.code,
      designation: line.designation,
      quantity: line.quantity,
      quantitySource: line.quantitySource,
      quantityValid: line.quantityValid
    });
    if (quantity.valid) {
      activePanelLines.push(line);
    } else {
      invalidPanelLines.push(line);
    }
  });

  return {
    allPanelLines,
    activePanelLines,
    invalidPanelLines,
    quantityResolution
  };
}

export function resolveQuotePanelMetricsV1(quote = {}) {
  const lines = resolvePanelLinesFromQuoteV1(quote);
  const panelCountFromLines = lines.activePanelLines.reduce((sum, line) => sum + Number(line.quantity || 0), 0);
  const panelCountFromModules = resolveModuleIdCountFallbackV1(quote, lines.allPanelLines);
  const panelCount = panelCountFromLines > 0
    ? panelCountFromLines
    : (Number.isFinite(Number(panelCountFromModules)) && Number(panelCountFromModules) > 0 ? Number(panelCountFromModules) : null);
  const panelCountSource = panelCountFromLines > 0
    ? "quote.panel_lines.quantity_sum"
    : (panelCountFromModules ? "quote.modules.count" : "unresolved");

  const unitPowerCandidates = lines.activePanelLines
    .map((line) => Number(line.panelPowerW || 0))
    .filter((value) => Number.isFinite(value) && value > 0);
  const panelPowerW = unitPowerCandidates.length > 0 ? unitPowerCandidates[0] : null;

  const installedPowerWFromLines = lines.activePanelLines.reduce((sum, line) => {
    const qty = Number(line.quantity || 0);
    const powerW = Number(line.panelPowerW || 0);
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(powerW) || powerW <= 0) {
      return sum;
    }
    return sum + (qty * powerW);
  }, 0);

  const installedPowerW = installedPowerWFromLines > 0
    ? Number(installedPowerWFromLines.toFixed(0))
    : (panelCount && panelPowerW ? Number((panelCount * panelPowerW).toFixed(0)) : null);

  return {
    panelCount,
    panelCountSource,
    panelPowerW,
    installedPowerW,
    powerKwc: installedPowerW ? Number((installedPowerW / 1000).toFixed(3)) : null,
    panelLines: lines.allPanelLines,
    detectedPanelLines: lines.activePanelLines,
    invalidPanelLines: lines.invalidPanelLines,
    quantityResolution: lines.quantityResolution,
    hasPanelLines: lines.allPanelLines.length > 0,
    missingPanelQuantity: lines.allPanelLines.length > 0 && lines.activePanelLines.length === 0
  };
}

export function resolvePanelCountFromQuote(quote = {}) {
  return resolveQuotePanelMetricsV1(quote).panelCount;
}

function inferPanelCountFromQuoteItems(items = []) {
  return resolvePanelCountFromQuote({ items }) || 0;
}

function inferPowerFromQuoteItems(items = []) {
  const metrics = resolveQuotePanelMetricsV1({ items });
  return Number.isFinite(Number(metrics?.powerKwc)) ? Number(metrics.powerKwc) : null;
}

function resolveSingleValueWithPrecedence(sources = [], field, options = {}) {
  const type = options.type || "text";
  const epsilon = Number.isFinite(options.epsilon) ? options.epsilon : 0.001;
  const normalizedEntries = sources
    .map((entry) => {
      const raw = entry?.data?.[field];
      let normalized = raw;
      if (type === "number") {
        normalized = normalizeNumeric(raw, options.digits || 3);
      } else if (type === "boolean") {
        normalized = raw === true || raw === 1 || String(raw).toLowerCase() === "true";
      } else {
        normalized = hasText(raw) ? sanitizePdfText(raw) : "";
      }
      return {
        source: entry?.source || "unknown",
        validatedAt: entry?.validatedAt || "",
        value: normalized,
        raw
      };
    })
    .filter((entry) => {
      if (type === "number") return entry.value !== null;
      if (type === "boolean") return entry.raw !== null && entry.raw !== undefined && String(entry.raw) !== "";
      return hasText(entry.value);
    });

  if (!normalizedEntries.length) {
    return { value: null, selectedSource: "", conflicts: [] };
  }

  const selected = normalizedEntries[0];
  const conflicts = normalizedEntries
    .slice(1)
    .filter((entry) => {
      if (type === "number") {
        return Math.abs(Number(entry.value) - Number(selected.value)) > epsilon;
      }
      return entry.value !== selected.value;
    })
    .map((entry) => ({
      field,
      selectedSource: selected.source,
      selectedValue: selected.value,
      conflictingSource: entry.source,
      conflictingValue: entry.value
    }));

  return { value: selected.value, selectedSource: selected.source, conflicts };
}

function parsePowerToWattsV1(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  if (Number.isFinite(Number(value))) {
    const numeric = Number(value);
    if (numeric <= 0) {
      return null;
    }
    // Convention: small scalar values (<=100) represent kWc, otherwise W.
    return numeric <= 100 ? numeric * 1000 : numeric;
  }

  const raw = sanitizePdfText(String(value || ""));
  const compact = raw.toLowerCase().replace(/\s+/g, " ").trim();
  if (!compact) {
    return null;
  }

  const numericMatch = compact.match(/(-?\d+(?:[.,]\d+)?)/);
  if (!numericMatch) {
    return null;
  }
  const numeric = Number(String(numericMatch[1]).replace(",", "."));
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return null;
  }

  if (/kwc|kw\b|kilowatt/i.test(compact)) {
    return numeric * 1000;
  }
  if (/\bwc\b|\bw\b|watt/i.test(compact)) {
    return numeric;
  }

  return numeric <= 100 ? numeric * 1000 : numeric;
}

function wattsToKwcV1(value) {
  const watts = Number(value);
  if (!Number.isFinite(watts) || watts <= 0) {
    return null;
  }
  return Number((watts / 1000).toFixed(3));
}

function positiveNumberOrNullV1(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
}

function buildPowerComparisonTraceV1(sourceRows = []) {
  const withPower = sourceRows
    .map((row) => ({
      source: row?.source || "unknown",
      powerWatts: Number(row?.data?.powerWatts || 0) || 0,
      powerKwc: Number(row?.data?.powerKwc || 0) || 0
    }))
    .filter((row) => row.powerWatts > 0);

  if (withPower.length < 2) {
    return [];
  }

  const selected = withPower[0];
  return withPower.slice(1).map((entry) => ({
    field: "powerWatts",
    originA: selected.source,
    originB: entry.source,
    valueA: selected.powerWatts,
    valueB: entry.powerWatts,
    valueAKwc: Number((selected.powerWatts / 1000).toFixed(3)),
    valueBKwc: Number((entry.powerWatts / 1000).toFixed(3)),
    deltaWatts: Number((entry.powerWatts - selected.powerWatts).toFixed(3)),
    deltaKwc: Number(((entry.powerWatts - selected.powerWatts) / 1000).toFixed(6))
  }));
}

function buildSourceCoherence(sourceContext = {}) {
  const quote = sourceContext.quote || {};
  const production = sourceContext.production || {};
  const layoutState = sourceContext.layoutState || {};
  const client = sourceContext.client || {};
  const appClient = sourceContext.applicationState?.client || {};
  const quoteItems = Array.isArray(quote.items) ? quote.items : [];
  const quotePanelMetrics = resolveQuotePanelMetricsV1(quote);
  const productionRoofs = Array.isArray(sourceContext.productionRoofs) ? sourceContext.productionRoofs : [];
  const productionRoofsPanelCount = productionRoofs.reduce((sum, roof) => sum + Number(roof?.panelCount || 0), 0);
  const productionRoofsPowerKwc = productionRoofs.reduce((sum, roof) => sum + Number(roof?.installedPowerKwp || 0), 0);
  const inferredPanelCount = Number(quotePanelMetrics?.panelCount || 0);
  const inferredPanelPowerW = Number(quotePanelMetrics?.panelPowerW || 0);
  const inferredInstalledPowerKwc = Number(quotePanelMetrics?.powerKwc || 0) || computeInstalledPowerKwc(inferredPanelCount, inferredPanelPowerW);
  const inferredPowerFromItems = inferPowerFromQuoteItems(quoteItems);
  const formulaPowerKwc = inferredInstalledPowerKwc ?? inferredPowerFromItems;
  const formulaPowerWatts = parsePowerToWattsV1(formulaPowerKwc);
  const productionRoofsPowerWatts = parsePowerToWattsV1(productionRoofsPowerKwc);
  const productionPowerWatts = parsePowerToWattsV1(production.installedPowerKwp);
  const quotePowerWatts = parsePowerToWattsV1(quote.powerKwc);
  const layoutPanelCountRaw = Array.isArray(layoutState?.roofPolygons)
    ? layoutState.roofPolygons.reduce((sum, roof) => sum + Number(roof?.panels?.length || 0), 0)
    : null;
  const layoutPanelCount = Number.isFinite(Number(layoutPanelCountRaw)) && Number(layoutPanelCountRaw) > 0
    ? Number(layoutPanelCountRaw)
    : null;
  const layoutPowerWatts = Number.isFinite(Number(layoutPanelCount)) && Number(layoutPanelCount) > 0
    && Number.isFinite(Number(inferredPanelPowerW)) && Number(inferredPanelPowerW) > 0
    ? Number(layoutPanelCount) * Number(inferredPanelPowerW)
    : null;
  const quoteValidatedAt = sourceContext.applicationState?.crmPersistence?.quoteValidatedAt || quote.validatedAt || quote.updatedAt || "";
  const studyValidatedAt = production.generatedAt || sourceContext.applicationState?.production?.generatedAt || "";
  const layoutValidatedAt = layoutState.updatedAt || "";

  const sourceRows = [
    {
      source: "production_roofs_validated",
      validatedAt: studyValidatedAt,
      data: {
        panelCount: productionRoofsPanelCount > 0 ? productionRoofsPanelCount : null,
        powerWatts: positiveNumberOrNullV1(productionRoofsPowerWatts),
        powerKwc: wattsToKwcV1(productionRoofsPowerWatts)
      }
    },
    {
      source: "study_validated",
      validatedAt: studyValidatedAt,
      data: {
        clientFullName: appClient.fullName || [appClient.firstName, appClient.lastName].filter(Boolean).join(" "),
        siteAddress: normalizeFrenchAddress(appClient.fullAddress || [appClient.street || appClient.address, appClient.postcode || appClient.postalCode, appClient.city].filter(Boolean).join(" ")),
        panelCount: production.panelCount,
        powerWatts: positiveNumberOrNullV1(productionPowerWatts),
        powerKwc: wattsToKwcV1(productionPowerWatts),
        totalHt: null,
        totalVat: null,
        totalTtc: null,
        batteryIncluded: sourceContext.applicationState?.financialData?.battery?.enabled,
        inverterLabel: sourceContext.inverter?.name || sourceContext.inverter?.model,
        annualKwh: production.annualProductionKwh,
        documentDate: sourceContext.applicationState?.updatedAt,
        documentVersion: sourceContext.layoutState?.coverSettings?.documentVersion
      }
    },
    {
      source: "layout_validated",
      validatedAt: layoutValidatedAt,
      data: {
        panelCount: Array.isArray(layoutState?.roofPolygons)
          ? (() => {
            const count = layoutState.roofPolygons.reduce((sum, roof) => sum + Number(roof?.panels?.length || 0), 0);
            return count > 0 ? count : null;
          })()
          : null,
        powerWatts: positiveNumberOrNullV1(layoutPowerWatts),
        powerKwc: wattsToKwcV1(layoutPowerWatts),
        annualKwh: null
      }
    },
    {
      source: "quote_validated",
      validatedAt: quoteValidatedAt,
      data: {
        clientFullName: [client.firstName, client.lastName].filter(Boolean).join(" "),
        siteAddress: normalizeFrenchAddress([client.street || client.address, client.postcode || client.postalCode, client.city].filter(Boolean).join(" ")),
        panelCount: inferredPanelCount > 0
          ? inferredPanelCount
          : (Number(quote.panelCount || 0) > 0 ? Number(quote.panelCount) : null),
        panelPowerW: inferredPanelPowerW > 0 ? inferredPanelPowerW : null,
        powerWatts: Number(quotePanelMetrics?.installedPowerW || 0) > 0
          ? Number(quotePanelMetrics.installedPowerW)
          : ((Number(formulaPowerWatts || 0) > 0 ? formulaPowerWatts : null)
            ?? (Number(quotePowerWatts || 0) > 0 ? quotePowerWatts : null)),
        powerKwc: wattsToKwcV1(
          Number(quotePanelMetrics?.installedPowerW || 0) > 0
            ? Number(quotePanelMetrics.installedPowerW)
            : ((Number(formulaPowerWatts || 0) > 0 ? formulaPowerWatts : null)
              ?? (Number(quotePowerWatts || 0) > 0 ? quotePowerWatts : null))
        ),
        totalHt: quote.totals?.totalHt,
        totalVat: quote.totals?.totalVat,
        totalTtc: quote.totals?.totalTtc,
        batteryIncluded: quote.withBattery ?? quote.battery,
        inverterLabel: quote.inverterLabel || quote.inverterModel || quote.inverter,
        annualKwh: production.annualProductionKwh,
        documentDate: quote.date,
        documentVersion: sourceContext.layoutState?.coverSettings?.documentVersion
      }
    },
    {
      source: "panel_x_power_formula",
      validatedAt: "",
      data: {
        panelCount: inferredPanelCount > 0 ? inferredPanelCount : null,
        panelPowerW: inferredPanelPowerW > 0 ? inferredPanelPowerW : null,
        powerWatts: Number(formulaPowerWatts || 0) > 0 ? formulaPowerWatts : null,
        powerKwc: wattsToKwcV1(Number(formulaPowerWatts || 0) > 0 ? formulaPowerWatts : null)
      }
    }
  ];

  const fields = {
    panelCount: { type: "number", epsilon: 0.5, digits: 0 },
    panelPowerW: { type: "number", epsilon: 1, digits: 0 },
    powerWatts: { type: "number", epsilon: 50, digits: 0 },
    powerKwc: { type: "number", epsilon: 0.05, digits: 3 },
    totalHt: { type: "number", epsilon: 0.01, digits: 2 },
    totalVat: { type: "number", epsilon: 0.01, digits: 2 },
    totalTtc: { type: "number", epsilon: 0.01, digits: 2 },
    clientFullName: { type: "text" },
    siteAddress: { type: "text" },
    inverterLabel: { type: "text" },
    annualKwh: { type: "number", epsilon: 1, digits: 0 },
    batteryIncluded: { type: "boolean" },
    documentDate: { type: "text" },
    documentVersion: { type: "text" }
  };

  const resolved = {};
  const conflicts = [];
  Object.entries(fields).forEach(([field, config]) => {
    const result = resolveSingleValueWithPrecedence(sourceRows, field, config);
    resolved[field] = {
      value: result.value,
      source: result.selectedSource
    };
    conflicts.push(...result.conflicts);
  });

  return {
    resolved,
    conflicts,
    sourceRows,
    powerComparisons: buildPowerComparisonTraceV1(sourceRows),
    quotePanelMetrics
  };
}

function ensureCoherenceOrThrow(coherence = {}) {
  const hardBlockingFields = new Set(["panelCount", "powerWatts", "totalHt", "totalVat", "totalTtc", "annualKwh"]);
  const conflicts = (Array.isArray(coherence.conflicts) ? coherence.conflicts : [])
    .filter((entry) => hardBlockingFields.has(String(entry.field || "")));
  if (!conflicts.length) {
    return;
  }
  const fields = [...new Set(conflicts.map((entry) => String(entry.field || "")))].filter(Boolean);
  const details = conflicts
    .map((entry) => `${entry.field}: ${entry.selectedSource}=${entry.selectedValue} vs ${entry.conflictingSource}=${entry.conflictingValue}`)
    .join(" | ");
  const hasPowerMismatch = conflicts.some((entry) => {
    const field = String(entry.field || "");
    return field === "powerWatts" || field === "panelCount";
  });
  if (hasPowerMismatch) {
    throw new Error(`PROJECT_POWER_MISMATCH: incohérence détectée (${fields.join(", ")}). ${details}`);
  }
  throw new Error(`Incoherence bloquante avant generation PDF (${fields.join(", ")}). ${details}`);
}

function buildGeneratorTitleV1(item = {}, installedPowerKwc = null) {
  const title = sanitizeNullableText(item?.designation, "Prestation");
  const isGenerator = String(item?.lineRole || "").toLowerCase() === "panel_generator"
    || /^g[ée]n[ée]rateur\s+photovolta[ïi]que\b/i.test(title);
  const formattedPower = formatPowerKwc(installedPowerKwc);
  if (!isGenerator || !formattedPower) {
    return title;
  }
  return title.replace(
    /^(g[ée]n[ée]rateur\s+photovolta[ïi]que)\s+[-\d\s,.]+\s*kWc/i,
    `$1 ${formattedPower}`
  );
}

function buildQuoteLines(sourceContext = {}, installedPowerKwc = null, options = {}) {
  const quote = sourceContext.quote || {};
  const items = Array.isArray(quote.items) ? quote.items : [];
  const section = String(options.section || "main").toLowerCase();

  const normalizeDescription = (value) => {
    const normalized = String(value || "").replace(/\s+/g, " ").trim();
    return normalized;
  };

  return items
    .filter((item) => section === "battery" ? isBatteryQuoteLineV1(item) : !isBatteryQuoteLineV1(item))
    .filter((item) => item?.notice === true || Number(item?.quantity || 0) > 0)
    .map((item, index) => {
      const catalogMeta = item?.catalogProductMeta && typeof item.catalogProductMeta === "object"
        ? item.catalogProductMeta
        : {};
      const quantity = Number(item.quantity || 0);
      const unitPriceHt = Number(item.unitPriceHt || 0);
      const lineTotalHt = Number.isFinite(Number(item.totalHt))
        ? Number(item.totalHt)
        : (quantity * unitPriceHt);
      const vatRate = Number(item.vatRate || 0);
      const lineTotalTtc = Math.max(0, lineTotalHt) * (1 + (Math.max(0, vatRate) / 100));
      const documentDownloadUrl = normalizeDocumentDownloadUrl(
        sanitizeNullableText(
          catalogMeta.publicUrl
          || item.publicUrl
          || catalogMeta.datasheetUrl
          || item.datasheetUrl
          || catalogMeta.downloadUrl
          || item.downloadUrl
          || "",
          ""
        )
      );
      return {
        lineNumber: index + 1,
        title: buildGeneratorTitleV1(item, installedPowerKwc),
        description: normalizeDescription(item.description),
        reference: sanitizeNullableText(item.reference, ""),
        lineType: sanitizeNullableText(item.lineType, "catalog_product"),
        notice: item?.notice === true,
        selectedProductId: sanitizeNullableText(item.selectedProductId, ""),
        productFamily: sanitizeNullableText(item.productFamily || catalogMeta.family, ""),
        catalogProductMeta: catalogMeta,
        quantity,
        quantityLabel: formatNumberFr(quantity, 0),
        unit: sanitizeNullableText(item.unit, "u"),
        unitPrice: formatCurrencyFr(unitPriceHt),
        vatRate,
        vatRateLabel: formatVatRateFr(vatRate),
        totalExcludingTax: formatCurrencyFr(lineTotalHt),
        totalIncludingTax: formatCurrencyFr(lineTotalTtc),
        imageUrl: normalizeAbsoluteUrl(sanitizeNullableText(catalogMeta.photoUrl || item.photoUrl, "")),
        datasheetUrl: documentDownloadUrl,
        publicUrl: documentDownloadUrl,
        guarantees: [],
        bullets: []
      };
    });
}

function getEquipmentWarrantyLabel(title = "") {
  const normalized = String(title || "").toLowerCase();
  if (normalized.includes("panneau")) {
    return "25 ans";
  }
  if (normalized.includes("gestion administrative") || normalized.includes("livraison")) {
    return "";
  }
  return "10 ans";
}

function buildEquipment(sourceContext = {}, installedPowerKwc = null, options = {}) {
  const includeBatteryEquipment = options.includeBatteryEquipment === true;
  const items = includeBatteryEquipment
    ? [
        ...buildQuoteLines(sourceContext, installedPowerKwc, { section: "main" }),
        ...buildQuoteLines(sourceContext, installedPowerKwc, { section: "battery" })
      ]
    : buildQuoteLines(sourceContext, installedPowerKwc, { section: "main" });
  const rawQuoteItems = Array.isArray(sourceContext?.quote?.items) ? sourceContext.quote.items : [];
  const catalogById = new Map(
    (Array.isArray(sourceContext?.productCatalog) ? sourceContext.productCatalog : [])
      .map((item) => [String(item?.productId || item?.id || "").trim(), item])
      .filter(([key]) => Boolean(key))
  );
  const mandatoryProductIds = new Set([
    "coffret-150a-protection-batterie-cable-de-puissance-cable-communication",
    "smart-load-deye"
  ]);
  const normalizeEquipmentText = (value) => String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const resolveCatalogMeta = (item) => {
    const productId = String(item?.catalogProductMeta?.productId || item?.selectedProductId || item?.reference || "").trim();
    const catalogItem = productId ? catalogById.get(productId) : null;
    return catalogItem && typeof catalogItem === "object"
      ? {
          ...catalogItem,
          ...(item?.catalogProductMeta && typeof item.catalogProductMeta === "object" ? item.catalogProductMeta : {}),
          productId: String(catalogItem?.productId || item?.catalogProductMeta?.productId || item?.selectedProductId || "").trim()
        }
      : (item?.catalogProductMeta && typeof item.catalogProductMeta === "object" ? item.catalogProductMeta : {});
  };

  const isAllowedMainEquipment = (item) => {
    if (item?.notice === true || String(item?.lineType || "").toLowerCase() === "comment") {
      return false;
    }
    const structuredQuoteSection = String(item?.quoteSection || item?.catalogProductMeta?.quoteSection || "").trim().toUpperCase();
    const structuredFamily = String(item?.catalogProductMeta?.structuredFamily || item?.catalogProductMeta?.family || item?.productFamily || "").trim().toUpperCase();
    if (structuredQuoteSection === "BATTERY" || structuredFamily === "BATTERIE" || structuredFamily === "BATTERY") {
      return true;
    }
    const title = normalizeEquipmentText(item?.title);
    const description = normalizeEquipmentText(item?.description);
    const reference = normalizeEquipmentText(item?.reference);
    const family = normalizeEquipmentText(item?.group || item?.productFamily || item?.catalogProductMeta?.family || "");
    const haystack = `${title} ${description} ${reference}`;

    if (/installation\s*evolutive|evolutive\s*vers\s*le\s*stockage|ajout\s*ulterieur\s*d\s*une\s*batterie/.test(haystack)) {
      return false;
    }

    const isStructureHardware = /structure|fixation/.test(`${haystack} ${family}`);
    const isService = /prestation|service|consommable|administrat|livraison|mise en service/.test(haystack)
      || (/pose/.test(haystack) && !isStructureHardware);
    const isSerenityPack = /pack\s*serenit|serenit/.test(haystack);
    if (isService || isSerenityPack) {
      return false;
    }

    // Keep requested core hardware in "ÉQUIPEMENTS PRINCIPAUX".
    return /panneau|module|onduleur|inverter|coffret|protection|parafoudre|structure|fixation|smart\s*load|150a/.test(`${haystack} ${family}`);
  };

  const resolveEquipmentImageUrl = (item) => {
    const byLine = sanitizeNullableText(item?.imageUrl || "", "");
    if (byLine) {
      return normalizeAbsoluteUrl(byLine);
    }
    const catalogMeta = resolveCatalogMeta(item);
    const productId = String(catalogMeta?.productId || item?.selectedProductId || item?.reference || "").trim();
    const catalogItem = productId ? catalogById.get(productId) : null;
    const mainPhoto = catalogItem?.mainPhoto;
    const candidate = mainPhoto?.url
      || mainPhoto?.sourceUrl
      || catalogItem?.mainPhotoUrl
      || catalogItem?.photoUrl
      || catalogMeta?.photoUrl
      || item?.photoUrl
      || "";
    const normalizedCandidate = normalizeAbsoluteUrl(sanitizeNullableText(candidate, ""));
    if (normalizedCandidate) {
      return normalizedCandidate;
    }
    // Stable fallback to existing backend image route when catalog metadata is sparse.
    if (productId) {
      return normalizeAbsoluteUrl(`/api/products/v1/${String(productId).trim().toLowerCase()}/images/main.webp`);
    }
    return "";
  };

  const existingIds = new Set(
    items
      .map((entry) => String(entry?.selectedProductId || "").trim().toLowerCase())
      .filter(Boolean)
  );

  const isCatalogBatteryProduct = (line = {}) => {
    const productId = String(line?.selectedProductId || line?.catalogProductMeta?.productId || "").trim();
    const catalogItem = productId ? catalogById.get(productId) : null;
    const quoteSection = String(catalogItem?.quoteSection || line?.quoteSection || line?.catalogProductMeta?.quoteSection || "").trim().toUpperCase();
    const family = String(catalogItem?.family || catalogItem?.productFamily || line?.catalogProductMeta?.family || line?.productFamily || "").trim().toUpperCase();
    return quoteSection === "BATTERY" || family === "BATTERIE" || family === "BATTERY";
  };

  const mapRawEquipmentLine = (line) => {
    const catalogMeta = resolveCatalogMeta(line);
    const quantity = Number(line?.quantity || 0);
    return {
      title: sanitizeNullableText(line?.designation || catalogMeta?.designation, "Prestation"),
      description: sanitizeNullableText(line?.description || catalogMeta?.description, ""),
      reference: sanitizeNullableText(line?.reference || catalogMeta?.internalReference || catalogMeta?.supplierReference, ""),
      selectedProductId: sanitizeNullableText(line?.selectedProductId || catalogMeta?.productId, ""),
      productFamily: sanitizeNullableText(line?.productFamily || catalogMeta?.productFamily || catalogMeta?.family, ""),
      quoteSection: sanitizeNullableText(line?.quoteSection || catalogMeta?.quoteSection, ""),
      catalogProductMeta: catalogMeta,
      quantity,
      imageUrl: normalizeAbsoluteUrl(sanitizeNullableText(catalogMeta?.photoUrl || catalogMeta?.mainPhotoUrl || line?.photoUrl, "")),
      datasheetUrl: normalizeDocumentDownloadUrl(
        sanitizeNullableText(
          catalogMeta?.publicUrl
          || line?.publicUrl
          || catalogMeta?.datasheetUrl
          || line?.datasheetUrl,
          ""
        )
      ),
      publicUrl: normalizeDocumentDownloadUrl(
        sanitizeNullableText(
          line?.publicUrl
          || line?.datasheetUrl
          || catalogMeta?.publicUrl
          || catalogMeta?.datasheetUrl,
          ""
        )
      )
    };
  };

  const batteryCatalogFallbackItems = includeBatteryEquipment
    ? rawQuoteItems
        .filter((line) => line?.notice !== true)
        .filter((line) => isCatalogBatteryProduct(line))
        .filter((line) => {
          const selectedProductId = String(line?.selectedProductId || line?.catalogProductMeta?.productId || "").trim().toLowerCase();
          return selectedProductId && !existingIds.has(selectedProductId);
        })
        .map(mapRawEquipmentLine)
    : [];

  const mandatoryFallbackItems = rawQuoteItems
    .filter((line) => line?.notice !== true)
    .filter((line) => {
      if (!includeBatteryEquipment && isBatteryQuoteLineV1(line)) {
        return false;
      }
      const selectedProductId = String(line?.selectedProductId || "").trim().toLowerCase();
      const blob = normalizeEquipmentText(`${line?.designation || ""} ${line?.description || ""} ${line?.reference || ""}`);
      const isMandatoryById = selectedProductId && mandatoryProductIds.has(selectedProductId);
      const isMandatoryByText = /smart\s*load|coffret\s*150\s*a|150\s*a/.test(blob);
      if (!(isMandatoryById || isMandatoryByText)) {
        return false;
      }
      if (selectedProductId && existingIds.has(selectedProductId)) {
        return false;
      }
      return true;
    })
    .map(mapRawEquipmentLine);

  const equipmentCandidates = [...items, ...batteryCatalogFallbackItems, ...mandatoryFallbackItems];

  return equipmentCandidates
    .filter((item) => isAllowedMainEquipment(item))
    .map((item) => {
      const catalogMeta = resolveCatalogMeta(item);
      return {
        name: item.title,
        reference: item.reference,
        quantity: item.quantity,
        warranty: getEquipmentWarrantyLabel(item.title),
        imageUrl: resolveEquipmentImageUrl({
          ...item,
          catalogProductMeta: catalogMeta
        }),
        datasheetUrl: normalizeDocumentDownloadUrl(sanitizeNullableText(
          item.datasheetUrl
          || item.publicUrl
          || catalogMeta?.datasheetUrl
          || catalogMeta?.publicUrl
          || catalogMeta?.downloadUrl,
          ""
        )),
        publicUrl: normalizeDocumentDownloadUrl(sanitizeNullableText(
          item.publicUrl
          || item.datasheetUrl
          || catalogMeta?.publicUrl
          || catalogMeta?.datasheetUrl
          || catalogMeta?.downloadUrl,
          ""
        )),
        characteristics: sanitizeNullableText(item.description, ""),
        group: "equipment",
        hasRealProductVisual: String(item?.quoteSection || catalogMeta?.quoteSection || "").trim().toUpperCase() === "BATTERY"
          || String(catalogMeta?.family || item?.productFamily || "").trim().toUpperCase() === "BATTERIE"
          || /panneau|module|onduleur|inverter|coffret|protection|parafoudre|structure|fixation|batter|smart\s*load/i.test(item.title)
      };
    })
    .filter((item) => Boolean(String(item.datasheetUrl || item.publicUrl || "").trim()));
}

function normalizeQuoteSectionsFromCatalogV1(quote = {}, productCatalog = []) {
  const catalogById = new Map(
    (Array.isArray(productCatalog) ? productCatalog : [])
      .map((product) => [String(product?.productId || product?.id || "").trim(), product])
      .filter(([key]) => Boolean(key))
  );
  const items = (Array.isArray(quote?.items) ? quote.items : []).map((item) => {
    const selectedProductId = String(item?.selectedProductId || item?.catalogProductMeta?.productId || "").trim();
    const product = selectedProductId ? catalogById.get(selectedProductId) : null;
    const quoteSection = String(product?.quoteSection || item?.quoteSection || item?.catalogProductMeta?.quoteSection || "").trim().toUpperCase();
    const family = String(product?.family || product?.productFamily || item?.catalogProductMeta?.family || item?.productFamily || "").trim().toUpperCase();
    if (quoteSection !== "BATTERY" && family !== "BATTERIE" && family !== "BATTERY") {
      return item;
    }
    return {
      ...item,
      productFamily: "battery",
      quoteSection: "BATTERY",
      vatRate: 20,
      independentOption: true,
      catalogProductMeta: {
        ...(product && typeof product === "object" ? product : {}),
        ...(item?.catalogProductMeta && typeof item.catalogProductMeta === "object" ? item.catalogProductMeta : {}),
        productId: selectedProductId,
        quoteSection: "BATTERY",
        family: "BATTERIE",
        independentOption: true
      }
    };
  });
  return {
    ...(quote && typeof quote === "object" ? quote : {}),
    items
  };
}

export function buildSctdPdfViewModel(sourceContext = {}, options = {}) {
  const requestedDocumentType = String(options.documentType || "full-report").trim().toLowerCase();
  const isBatteryQuoteDocument = requestedDocumentType === "quote-battery";
  const isSolarQuoteDocument = requestedDocumentType === "quote-solar";
  const includeStorageQuoteAfterSolar = !isBatteryQuoteDocument;
  const client = sourceContext.client || {};
  const branding = sourceContext.branding || {};
  const production = sourceContext.production || {};
  const quote = normalizeQuoteSectionsFromCatalogV1(sourceContext.quote || {}, sourceContext.productCatalog || []);
  const profitability = sourceContext.profitability || sourceContext.finance?.summary || {};
  const layoutState = sourceContext.layoutState || {};
  const capture = sourceContext.capture || {};
  const roofs = Array.isArray(sourceContext.productionRoofs) ? sourceContext.productionRoofs : [];
  const coherence = buildSourceCoherence(sourceContext);
  const allowIncoherentPdf = sourceContext?.allowIncoherentPdf === true;
  const phaseCompatibility = validateElectricalPhaseCompatibility(sourceContext);
  if (typeof window !== "undefined") {
    window.__SCTD_POWER_COMPARISON_RUNTIME__ = {
      at: new Date().toISOString(),
      projectContext: sourceContext?.projectContext || {},
      sourceRows: coherence?.sourceRows || [],
      comparisons: coherence?.powerComparisons || [],
      resolved: coherence?.resolved || {},
      conflicts: coherence?.conflicts || []
    };
  }
  if (!allowIncoherentPdf && phaseCompatibility.blocking) {
    const error = new Error(
      phaseCompatibility.message
      || phaseCompatibility.code
      || "AC_PROTECTION_PHASE_REQUIRED"
    );
    error.code = phaseCompatibility.code || "AC_PROTECTION_PHASE_REQUIRED";
    error.details = {
      ...(error.details && typeof error.details === "object" ? error.details : {}),
      phaseCompatibility
    };
    throw error;
  }
  if (!allowIncoherentPdf) {
    ensureCoherenceOrThrow(coherence);
  }
  const coherent = coherence.resolved || {};
  const financeProjection = Array.isArray(sourceContext.profitabilityYearly)
    ? sourceContext.profitabilityYearly
    : (Array.isArray(sourceContext.finance?.yearly) ? sourceContext.finance.yearly : []);
  const annualKwh = Number(production.annualProductionKwh || 0);
  const layoutImageUrl = sanitizeNullableText(capture.dataUrl || layoutState.studyImage || "", "");
  const panelLayout = {
    enabled: Boolean(layoutImageUrl),
    projectId: sanitizeNullableText(capture.projectId || sourceContext.projectContext?.projectId || sourceContext.applicationState?.project?.id || "", ""),
    layoutVersion: sanitizeNullableText(capture.layoutVersion || capture.captureVersion || layoutState.studyImageMeta?.layoutVersion || layoutState.studyImageMeta?.captureVersion || "", ""),
    imageType: sanitizeNullableText(capture.mimeType || "image/png", "image/png"),
    imageLength: Number(capture.sizeBytes || 0) || 0,
    width: Number(capture.width || 0) || 0,
    height: Number(capture.height || 0) || 0,
    source: sanitizeNullableText(capture.source || capture.captureVersion || "", ""),
    image: layoutImageUrl
  };
  const resourcesHtml = buildSupplementaryResourcesHtml(sourceContext);
  const { termsHtml, withdrawalHtml } = buildTermsHtml(sourceContext.cgvText || "", sourceContext);
  const resourcesPlain = sanitizePdfText(String(resourcesHtml || "").replace(/<[^>]*>/g, " "));
  const requestedFinanceModule = sourceContext.requestedModules?.finance === true;
  const financeRequestedInOptions = sourceContext.layoutState?.reportOptions?.finance === true || requestedFinanceModule;
  const coverSettings = sourceContext.layoutState?.coverSettings || {};
  const roofMetaSource = sourceContext.roofMeta || sourceContext.project?.roofMeta || {};
  const coherentClientName = sanitizeNullableText(coherent.clientFullName?.value, "");
  const coherentAddress = normalizeFrenchAddress(sanitizeNullableText(coherent.siteAddress?.value, ""));
  const resolvedClientAddress = splitFrenchAddressParts(
    coherentAddress || client.street || client.address,
    client.postcode || client.postalCode,
    client.city
  );
  const coherentPanelCount = safeNumber(coherent.panelCount?.value);
  const coherentPanelPowerW = safeNumber(coherent.panelPowerW?.value);
  const coherentPowerKwc = safeNumber(coherent.powerKwc?.value);
  const pdfInstalledPowerKwc = coherentPowerKwc
    ?? safeNumber(production.installedPowerKwp)
    ?? computeInstalledPowerKwc(coherentPanelCount, coherentPanelPowerW);
  const quoteSet = buildIndependentQuoteSetV1(quote);
  const quoteLines = buildQuoteLines({ ...sourceContext, quote: quoteSet.mainQuote }, pdfInstalledPowerKwc, { section: "main" });
  const storageQuoteLines = quoteSet.batteryQuote
    ? buildQuoteLines({ ...sourceContext, quote: quoteSet.batteryQuote }, pdfInstalledPowerKwc, { section: "battery" })
    : [];
  const mainQuoteTotals = calculateQuoteSectionTotalsV1(quoteSet.mainQuote.items);
  const storageQuoteTotals = quoteSet.batteryQuote ? calculateQuoteSectionTotalsV1(quoteSet.batteryQuote.items) : null;
  const storageQuoteWillBeGenerated = storageQuoteLines.length > 0
    && sourceContext?.requestedModules?.storageQuote !== false
    && !isBatteryQuoteDocument;
  const equipment = buildEquipment({ ...sourceContext, quote }, pdfInstalledPowerKwc, {
    includeBatteryEquipment: storageQuoteWillBeGenerated
  });
  const coherentAnnualKwh = safeNumber(coherent.annualKwh?.value);
  const coherentBattery = coherence?.resolved?.batteryIncluded?.value === true;
  const consumptionAnalysisResult = sourceContext.consumptionAnalysisResult || {};
  const energyAnalysis = sourceContext.energyAnalysis || consumptionAnalysisResult.energyAnalysis || {};
  const energyScenario = energyAnalysis.battery?.enabled === true
    ? energyAnalysis.withBattery
    : energyAnalysis.withoutBattery;
  const clientProfileState = sourceContext.clientProfileState || sourceContext.applicationState?.clientProfileState || {};
  const projectBatteryIncluded = hasProjectBatteryV1(sourceContext);
  const consumptionBatteryEnabled = projectBatteryIncluded;
  const consumptionSourceLabel = (() => {
    const rawSource = String(consumptionAnalysisResult.consumptionSource || clientProfileState.consumptionSource || "").trim();
    if (rawSource === "ENEDIS_REAL") {
      return "Données Linky / Enedis réelles";
    }
    if (rawSource === "MONTHLY_ACTUAL") {
      return "Consommations mensuelles réelles — données client réelles";
    }
    const profileLabel = String(consumptionAnalysisResult.profileLabel || "").trim();
    return profileLabel ? `Profil standard — ${profileLabel}` : "Profil standard";
  })();
  const representativeRoof = roofs.find((roof) => hasText(roof?.orientationLabel) || hasText(roof?.tiltLabel)) || null;
  const monthlyRawProduction = Array.isArray(production.monthlyProductionKwh)
    ? production.monthlyProductionKwh.map((value) => Number(value || 0))
    : [];
  const annualFromMonthlyRaw = monthlyRawProduction.reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0);
  const annualProductionForPdf = safeNumber(coherentAnnualKwh ?? annualFromMonthlyRaw ?? annualKwh) || 0;
  const monthlyRoundedForDisplay = distributeRoundedMonthlyToAnnual(monthlyRawProduction, annualProductionForPdf);
  const annualConsumptionForPdf = safeNumber(energyAnalysis.consumption?.annualKwh)
    ?? safeNumber(client.annualConsumptionKwh)
    ?? safeNumber(clientProfileState.annualConsumptionKwh)
    ?? safeNumber(consumptionAnalysisResult.annualConsumptionKwh)
    ?? 0;
  const financeAllowedByConsumption = sourceContext?.financeAllowedByConsumption !== false && annualConsumptionForPdf > 0;
  const includeFinancialStudy = financeAllowedByConsumption && financeRequestedInOptions;
  const configuredElectricityPriceForPdf = parseLocalizedDecimal(sourceContext?.applicationState?.financialData?.clientConsumption?.electricityPriceEuroPerKwh)
    ?? parseLocalizedDecimal(sourceContext?.production?.assumptions?.electricityPriceEuroPerKwh)
    ?? parseLocalizedDecimal(sourceContext?.production?.assumptions?.priceEuroPerKwh)
    ?? parseLocalizedDecimal(profitability.electricityPriceEuroPerKwh)
    ?? 0;
  const electricityPriceForPdf = configuredElectricityPriceForPdf > 0 ? configuredElectricityPriceForPdf : 0.24;
  const firstProjectionRow = Array.isArray(financeProjection) && financeProjection.length ? financeProjection[0] : null;
  const directSelfKwh = safeNumber(energyScenario?.directSelfConsumptionKwh)
    ?? safeNumber(profitability.directSelfConsumptionKwh)
    ?? safeNumber(firstProjectionRow?.directSelfConsumptionKwh)
    ?? (annualProductionForPdf > 0 && annualConsumptionForPdf > 0 ? Math.min(annualProductionForPdf, annualConsumptionForPdf) : 0);
  const batterySelfKwh = safeNumber(energyScenario?.batteryDeliveredKwh)
    ?? safeNumber(profitability.batteryEnergyDeliveredKwh)
    ?? safeNumber(firstProjectionRow?.batteryEnergyDeliveredKwh)
    ?? safeNumber(consumptionAnalysisResult.activeScenario?.batteryDeliveredKwh)
    ?? 0;
  const usedSolarKwh = Math.max(0, directSelfKwh + batterySelfKwh);
  const selfConsumptionRatePercent = safeNumber(profitability.selfConsumptionRatePercent)
    ?? safeNumber(consumptionAnalysisResult.activeScenario?.selfConsumptionPercent)
    ?? (annualProductionForPdf > 0 ? (usedSolarKwh / annualProductionForPdf) * 100 : null);
  const autonomyRatePercent = safeNumber(profitability.autonomyRatePercent)
    ?? safeNumber(consumptionAnalysisResult.activeScenario?.autonomyPercent)
    ?? (annualConsumptionForPdf > 0 ? (usedSolarKwh / annualConsumptionForPdf) * 100 : null);
  const annualSavingEuroFromFinancialAnalysis = safeNumber(profitability.firstYearSavingEuro)
    ?? safeNumber(firstProjectionRow?.annualSavingEuro)
    ?? (usedSolarKwh > 0 && electricityPriceForPdf > 0 ? usedSolarKwh * electricityPriceForPdf : null);
  const annualSavingEuroFromProductionOnly = annualProductionForPdf > 0 && electricityPriceForPdf > 0
    ? annualProductionForPdf * electricityPriceForPdf
    : null;
  const projectSummaryEstimatedAnnualSavingEuro = annualSavingEuroFromProductionOnly;
  const annualSavingEuro = includeFinancialStudy
    ? (annualSavingEuroFromFinancialAnalysis ?? annualSavingEuroFromProductionOnly)
    : annualSavingEuroFromProductionOnly;
  const installationCostTtc = safeNumber(profitability.installationCostTtc)
    ?? safeNumber(sourceContext?.applicationState?.financialData?.investment?.installationCostTtc)
    ?? safeNumber(quote?.totals?.totalTtc);
  const simplePaybackYears = safeNumber(profitability.simplePaybackYears)
    ?? ((installationCostTtc && annualSavingEuro && annualSavingEuro > 0) ? installationCostTtc / annualSavingEuro : null);
  const termsPlain = sanitizePdfText(String(termsHtml || "").replace(/<[^>]*>/g, " "));
  const withdrawalPlain = sanitizePdfText(String(withdrawalHtml || "").replace(/<[^>]*>/g, " "));

  const cover = buildSctdDocumentCoverV1({
    documentType: options.documentType || "full-report",
    title: options.documentTitle || (isBatteryQuoteDocument ? "DEVIS N°2 — OPTION INDÉPENDANTE DE STOCKAGE D'ÉNERGIE" : "Etude photovoltaique personnalisee"),
    documentLabel: options.documentLabel || options.documentTitle || (isBatteryQuoteDocument ? "Option stockage d'energie" : "Etude photovoltaique"),
    client: coherentClientName || [client.firstName, client.lastName].filter(Boolean).join(" "),
    siteAddress: coherentAddress || [client.street || client.address, [client.postcode || client.postalCode, client.city].filter(Boolean).join(" ")]
      .filter(Boolean)
      .join(", "),
    projectReference: quote.reference || sourceContext.applicationState?.projectReference || "SCTD",
    projectName: sourceContext.projectName || "Installation photovoltaique",
    powerKwc: coherentPowerKwc ?? production.installedPowerKwp,
    version: "V40",
    generatedAt: new Date().toISOString(),
    softwareVersion: String(sourceContext.softwareVersion || sourceContext.applicationState?.softwareVersion || "V40"),
    logo: sanitizeNullableText(
      branding.logoUrl
      || sourceContext?.layoutState?.project?.logoUrl
      || "/assets/logo-sctd-client.png",
      ""
    ),
    // Use an absolute premium photo fallback so Chromium rendering always resolves the image.
    heroImage: sanitizeNullableText(
      sourceContext.heroImageUrl
      || `${window.location.origin}/assets/cover_hero_sctd_homepage.png?v=20260804-cover-fix-4`,
      ""
    ),
    companyPresentation: sourceContext.companyPresentation || "",
    coverOptions: {
      enabled: sourceContext.layoutState?.reportOptions?.cover !== false,
      variant: coverSettings.variant || "premium",
      withHeroImage: true,
      showCompanyPresentation: coverSettings.showCompanyPresentation !== false,
      showBenefits: coverSettings.showBenefits !== false,
      showSoftwareDesignStatement: coverSettings.showSoftwareDesignStatement !== false
    }
  });
function isSingleLinePlaceholderSvg(svgMarkup = "") {
  const text = String(svgMarkup || "").toLowerCase();
  if (!text) {
    return false;
  }
  return (
    text.includes("schema unifilaire indisponible")
    || text.includes("schéma unifilaire indisponible")
    || text.includes("version de secours visible")
    || text.includes("schema detaille sera regenere")
    || text.includes("schéma détaillé sera régénéré")
  );
}

function resolveSingleLineFallbackImageUrl(sourceContext = {}) {
  const annexes = Array.isArray(sourceContext?.annexes) ? sourceContext.annexes : [];
  const schemaAnnex = annexes.find((item) => String(item?.title || "").toLowerCase().includes("schema unifilaire") || String(item?.title || "").toLowerCase().includes("schéma unifilaire"));
  return sanitizeNullableText(
    schemaAnnex?.imageUrl
    || schemaAnnex?.url
    || sourceContext?.schema?.imageUrl
    || "",
    ""
  );
}

function isModuleEnabledByAnyKey(source = {}, keys = []) {
  const tokenMap = source && typeof source === "object" ? source : {};
  return keys.some((key) => tokenMap[key] === true);
}
function resolveElectricalDiagramSelection(sourceContext = {}) {
  const aliases = [
    "electricalDiagram",
    "singleLineDiagram",
    "single_line_diagram",
    "schemaUnifilaire",
    "schema_unifilaire"
  ];
  return (
    isModuleEnabledByAnyKey(sourceContext?.requestedModules, aliases)
    || isModuleEnabledByAnyKey(sourceContext?.layoutState?.reportOptions, aliases)
  );
}

function hasProjectBatteryV1(sourceContext = {}) {
  const quoteItems = Array.isArray(sourceContext?.quote?.items) ? sourceContext.quote.items : [];
  const batteryItems = quoteItems.filter((item) => {
    const section = String(item?.quoteSection || item?.catalogProductMeta?.quoteSection || "").toUpperCase();
    const family = String(item?.productFamily || item?.catalogProductMeta?.family || "").toLowerCase();
    const quantity = Number(item?.quantity ?? item?.qty ?? 0);
    return item?.active !== false
      && quantity > 0
      && (section === "BATTERY" || family === "battery" || family === "batterie");
  });
  const isProtection = (item) => /coffret|protection|disjoncteur|fusible|c[aâ]ble/i.test(String(item?.designation || ""));
  const isService = (item) => /pose|mise en service|forfait|raccordement/i.test(String(item?.designation || ""));
  return batteryItems.some((item) => !isProtection(item) && !isService(item));
}
  const sourceAnnexes = Array.isArray(sourceContext?.annexes) ? sourceContext.annexes : [];
  const annexes = sourceAnnexes
    .map((item, index) => ({
      type: "image",
      title: sanitizeNullableText(item?.title, `Annexe ${index + 1}`),
      imageUrl: sanitizeNullableText(item?.imageUrl || item?.url, ""),
      missingReason: sanitizeNullableText(item?.missingReason, "")
    }))
    .filter((item) => item.imageUrl)
    .filter((item) => !/sch[eé]ma unifilaire/i.test(item.title));

  const includeElectricalDiagramModule = resolveElectricalDiagramSelection(sourceContext);
  const singleLineState = sourceContext?.layoutState?.singleLineDiagramV1 || {};
  const rawSvgMarkup = sanitizeNullableText(singleLineState?.svgMarkup, "");
  const hasForbiddenPlaceholder = isSingleLinePlaceholderSvg(rawSvgMarkup);
  const electricalDiagramSvgUrl = hasForbiddenPlaceholder
    ? ""
    : svgMarkupToDataUrl(rawSvgMarkup);
  const fallbackSchemaImageUrl = hasForbiddenPlaceholder
    ? ""
    : resolveSingleLineFallbackImageUrl(sourceContext);
  const electricalDiagramImageUrl = hasForbiddenPlaceholder
    ? ""
    : sanitizeNullableText(electricalDiagramSvgUrl || singleLineState?.pngDataUrl || fallbackSchemaImageUrl, "");
  const electricalDiagramClientName = sanitizeNullableText(
    coherentClientName || [client.firstName, client.lastName].filter(Boolean).join(" "),
    "Client à renseigner"
  );
  const electricalDiagramAddressStreet = sanitizeNullableText(
    resolvedClientAddress.street || normalizeFrenchAddress(sanitizeNullableText(coherentAddress || client.street || client.address, "")),
    ""
  );
  const electricalDiagramAddressLine = sanitizeNullableText(
    [electricalDiagramAddressStreet, resolvedClientAddress.postalCode, resolvedClientAddress.city]
      .filter(Boolean)
      .join(" "),
    electricalDiagramAddressStreet
  );
  const electricalDiagram = {
    enabled: includeElectricalDiagramModule,
    title: "Schéma unifilaire électrique professionnel",
    imageUrl: electricalDiagramImageUrl,
    missingReason: electricalDiagramImageUrl
      ? ""
      : "Schéma non disponible: la génération automatique a échoué (API Digital Twin indisponible ou données techniques incomplètes). Régénérez le schéma depuis l'étude puis relancez le PDF.",
    clientName: electricalDiagramClientName,
    clientAddress: electricalDiagramAddressLine
  };

  // Graphiques commerciaux (charte SCTD): production/consommation mensuelle,
  // comparatif sans/avec batterie (uniquement si une batterie est reellement
  // incluse au devis) et journee type. Aucun impact sur les calculs metier,
  // uniquement une lecture des valeurs deja resolues ci-dessus.
  const monthlyConsumptionForPdf = Array.isArray(energyAnalysis.consumption?.monthlyKwh)
    && energyAnalysis.consumption.monthlyKwh.length === 12
    ? energyAnalysis.consumption.monthlyKwh.map((value) => Math.max(0, Number(value) || 0))
    : Array.isArray(consumptionAnalysisResult.monthly?.consumptionKwh)
      && consumptionAnalysisResult.monthly.consumptionKwh.length === 12
      ? consumptionAnalysisResult.monthly.consumptionKwh.map((value) => Math.max(0, Number(value) || 0))
      : distributeAnnualConsumptionByMonthV1(annualConsumptionForPdf);
  const monthlyCommercialChart = buildMonthlyProductionConsumptionChartV1(monthlyRoundedForDisplay, monthlyConsumptionForPdf);

  const withoutBatterySelfConsumptionPercent = annualProductionForPdf > 0 ? (directSelfKwh / annualProductionForPdf) * 100 : 0;
  const withoutBatteryAutonomyPercent = annualConsumptionForPdf > 0 ? (directSelfKwh / annualConsumptionForPdf) * 100 : 0;
  const withoutBatteryGridPurchaseKwh = Math.max(0, annualConsumptionForPdf - directSelfKwh);
  const withoutBatteryCurtailedKwh = Math.max(0, annualProductionForPdf - directSelfKwh);
  const withBatteryGridPurchaseKwh = Math.max(0, annualConsumptionForPdf - usedSolarKwh);
  const withBatteryCurtailedKwh = Math.max(0, annualProductionForPdf - usedSolarKwh);
  const batteryCapacityKwhForChart = safeNumber(consumptionAnalysisResult.batteryCapacityKwh)
    ?? safeNumber(sourceContext?.applicationState?.financialData?.battery?.capacityKwh)
    ?? 0;
  // Page PDF "Consommation": source unique = consumptionAnalysisResult (ecran page 05), jamais un recalcul local.
  const consumptionScenario = consumptionAnalysisResult.activeScenario || null;
  const consumptionWithoutBattery = consumptionAnalysisResult.comparison?.withoutBattery || null;
  const consumptionWithBattery = consumptionAnalysisResult.comparison?.withBattery || null;
  const consumptionSelfConsumptionPercent = safeNumber(consumptionScenario?.selfConsumptionPercent) ?? safeNumber(selfConsumptionRatePercent);
  const consumptionAutonomyPercent = safeNumber(consumptionScenario?.autonomyPercent) ?? safeNumber(autonomyRatePercent);
  const consumptionGridPurchaseKwh = safeNumber(consumptionScenario?.gridPurchaseKwh) ?? withBatteryGridPurchaseKwh;
  const consumptionCurtailedKwh = safeNumber(consumptionScenario?.curtailedKwh) ?? withBatteryCurtailedKwh;
  const consumptionBatteryDeliveredKwh = safeNumber(consumptionScenario?.batteryDeliveredKwh) ?? batterySelfKwh;
  const buildConsumptionScenarioViewV1 = (scenario, fallback) => ({
    selfConsumptionPercent: safeNumber(scenario?.selfConsumptionPercent) ?? fallback.selfConsumptionPercent,
    autonomyPercent: safeNumber(scenario?.autonomyPercent) ?? fallback.autonomyPercent,
    gridPurchaseKwh: safeNumber(scenario?.gridPurchaseKwh) ?? fallback.gridPurchaseKwh,
    curtailedKwh: safeNumber(scenario?.curtailedKwh) ?? fallback.curtailedKwh,
    selfConsumptionLabel: formatPercentFr(safeNumber(scenario?.selfConsumptionPercent) ?? fallback.selfConsumptionPercent, 0),
    autonomyLabel: formatPercentFr(safeNumber(scenario?.autonomyPercent) ?? fallback.autonomyPercent, 0),
    gridPurchaseLabel: formatEnergyKwh(safeNumber(scenario?.gridPurchaseKwh) ?? fallback.gridPurchaseKwh),
    curtailedLabel: formatEnergyKwh(safeNumber(scenario?.curtailedKwh) ?? fallback.curtailedKwh)
  });
  const consumptionComparison = {
    withoutBattery: buildConsumptionScenarioViewV1(consumptionWithoutBattery, {
      selfConsumptionPercent: withoutBatterySelfConsumptionPercent,
      autonomyPercent: withoutBatteryAutonomyPercent,
      gridPurchaseKwh: withoutBatteryGridPurchaseKwh,
      curtailedKwh: withoutBatteryCurtailedKwh
    }),
    withBattery: buildConsumptionScenarioViewV1(consumptionWithBattery, {
      selfConsumptionPercent: consumptionSelfConsumptionPercent ?? withoutBatterySelfConsumptionPercent,
      autonomyPercent: consumptionAutonomyPercent ?? withoutBatteryAutonomyPercent,
      gridPurchaseKwh: consumptionGridPurchaseKwh,
      curtailedKwh: consumptionCurtailedKwh
    })
  };
  const batteryComparisonChart = (consumptionBatteryEnabled && consumptionBatteryDeliveredKwh > 0)
    ? buildBatteryComparisonChartV1({
        withoutBattery: consumptionComparison.withoutBattery,
        withBattery: consumptionComparison.withBattery
      })
    : null;

  const typicalDayChart = (annualProductionForPdf > 0 || annualConsumptionForPdf > 0)
    ? buildTypicalDayChartV1({
        dailyProductionKwh: annualProductionForPdf / 365,
        dailyConsumptionKwh: annualConsumptionForPdf / 365,
        batteryCapacityKwh: batteryComparisonChart ? batteryCapacityKwhForChart : 0,
          minimumSocPercent: 15,
          chargeKw: consumptionAnalysisResult.batteryChargeCurveHours || [],
          dischargeKw: consumptionAnalysisResult.batteryDischargeCurveHours || []
      })
    : null;

  const pdfCommercialCharts = [
    ...(hasMonthlyValues(monthlyRoundedForDisplay) || hasMonthlyValues(monthlyConsumptionForPdf)
      ? [{ title: "Production solaire et consommation mensuelles", svg: monthlyCommercialChart.svg, caption: monthlyCommercialChart.caption }]
      : []),
    ...(batteryComparisonChart
      ? [{ title: "Comparatif sans batterie / avec batterie", svg: batteryComparisonChart.svg, caption: batteryComparisonChart.caption }]
      : []),
    ...(typicalDayChart
      ? [{ title: "Journée type (24h)", svg: typicalDayChart.svg, caption: typicalDayChart.caption }]
      : [])
  ];
  const productionPdfCharts = hasMonthlyValues(monthlyRoundedForDisplay)
    ? [{ title: "Production solaire mensuelle", svg: buildMonthlyProductionChartV1(monthlyRoundedForDisplay).svg, caption: buildMonthlyProductionChartV1(monthlyRoundedForDisplay).caption }]
    : [];

  return {
    document: {
      type: options.documentType || "full-report",
      title: options.documentTitle || (isBatteryQuoteDocument ? "DEVIS N°2 — OPTION INDÉPENDANTE DE STOCKAGE D'ÉNERGIE" : "Étude photovoltaïque personnalisée"),
      reference: sanitizeNullableText(quote.reference || sourceContext.applicationState?.projectReference, "SCTD"),
      generatedAt: new Date().toISOString(),
      language: "fr-FR"
    },
    cover,
    company: {
      name: sanitizeNullableText(branding.companyName, "SCTD INDUSTRIES"),
      address: sanitizeNullableText(branding.address, "699 Route des 4 Marronniers, 74800 Saint-Pierre-en-Faucigny"),
      phone: formatPhoneFr(branding.phone),
      email: sanitizeNullableText(branding.email, "contact@sctd.fr"),
      website: sanitizeNullableText(branding.website, "www.sctd.fr"),
      siren: "453864829",
      vatNumber: "FR67453864829",
      insurance: "Responsabilité civile et décennale",
      experienceYears: 23,
      logoUrl: sanitizeNullableText(branding.logoUrl, ""),
      stampUrl: normalizeAbsoluteUrl(sanitizeNullableText(branding.stampUrl || "/assets/stamp-sctd-industries-exact.svg?v=20260803-signature-exact-v3", ""))
    },
    client: {
      firstName: sanitizeNullableText(client.firstName, ""),
      lastName: sanitizeNullableText(client.lastName, ""),
      fullName: sanitizeNullableText(coherentClientName || [client.firstName, client.lastName].filter(Boolean).join(" "), "Client à renseigner"),
      phone: sanitizeNullableText(client.phone, ""),
      email: sanitizeNullableText(client.email, ""),
      address: sanitizeNullableText(
        resolvedClientAddress.street || normalizeFrenchAddress(sanitizeNullableText(coherentAddress || client.street || client.address, "")),
        ""
      ),
      postalCode: sanitizeNullableText(resolvedClientAddress.postalCode, ""),
      city: sanitizeNullableText(resolvedClientAddress.city, "")
    },
    project: {
      reference: sanitizeNullableText(quote.reference || sourceContext.applicationState?.projectReference, "SCTD"),
      installationType: sanitizeNullableText(coherentBattery ? "Photovoltaïque avec stockage" : "Photovoltaïque", "Photovoltaïque"),
      batteryIncluded: coherentBattery,
      batteryCapacityKwh: safeNumber(sourceContext.applicationState?.financialData?.battery?.capacityKwh),
      powerKwc: formatPowerKwc(pdfInstalledPowerKwc),
      panelCount: coherentPanelCount ?? safeNumber(production.panelCount),
      roofCount: safeNumber(production.roofCount),
      orientation: sanitizeNullableText(roofMetaSource.orientationLabel || representativeRoof?.orientationLabel, ""),
      slope: sanitizeNullableText(roofMetaSource.tiltLabel || representativeRoof?.tiltLabel, ""),
      hasMultipleRoofs: roofs.length > 1,
      layoutImageUrl,
      hasRenderableLayout: panelLayout.enabled,
      roofs: roofs.map((roof) => ({
        name: sanitizeNullableText(roof.name, "Toiture"),
        panelCount: Number(roof.panelCount || 0),
        powerKwc: formatPowerKwc(roof.installedPowerKwp || 0),
        orientation: sanitizeNullableText(roof.orientationLabel, "-"),
        slope: sanitizeNullableText(roof.tiltLabel, "-")
      }))
    },
    panelLayout,
    production: {
      available: (coherentAnnualKwh || annualKwh) > 0 || hasMonthlyValues(production.monthlyProductionKwh),
      annualKwh: formatEnergyKwh(coherentAnnualKwh ?? production.annualProductionKwh),
      specificYield: safeNumber(coherentPowerKwc ?? production.installedPowerKwp) > 0 ? `${formatNumberFr(Math.round((coherentAnnualKwh ?? annualKwh) / Number(coherentPowerKwc ?? production.installedPowerKwp)), 0)} kWh/kWc/an` : "",
      selfConsumptionRate: formatPercentFr(selfConsumptionRatePercent, 1),
      autonomyRate: formatPercentFr(autonomyRatePercent, 1),
      annualSavings: formatCurrencyFr(annualSavingEuro),
      summaryEstimatedAnnualSavings: formatCurrencyFr(projectSummaryEstimatedAnnualSavingEuro),
      showFinancialIndicators: includeFinancialStudy || hasPositiveNumber(selfConsumptionRatePercent) || hasPositiveNumber(autonomyRatePercent),
      monthly: monthlyRoundedForDisplay,
      charts: productionPdfCharts,
      roofs: roofs.map((roof, index) => ({
        roofLabel: sanitizeNullableText(roof.name || roof.roofId, `Toiture ${index + 1}`),
        panelCount: Number(roof.panelCount || 0),
        powerKwc: formatPowerKwc(roof.installedPowerKwp || 0),
        orientation: sanitizeNullableText(roof.orientationLabel, "-"),
        slope: sanitizeNullableText(roof.tiltLabel, "-"),
        specificYield: Number.isFinite(Number(roof.specificYieldKwhPerKwp)) && Number(roof.specificYieldKwhPerKwp) > 0
          ? `${formatNumberFr(Math.round(Number(roof.specificYieldKwhPerKwp)), 0)} kWh/kWc/an`
          : "-",
        annualKwh: Number.isFinite(Number(roof.annualProductionKwh)) && Number(roof.annualProductionKwh) > 0
          ? `${formatNumberFr(Math.round(Number(roof.annualProductionKwh)), 0)} kWh/an`
          : "-",
        warning: sanitizeNullableText(roof.warning, "")
      })),
      annualFromMonthlyRaw: Number(annualFromMonthlyRaw.toFixed(3)),
      roundingNote: "Un écart de quelques kWh peut provenir de l'arrondi mensuel.",
      assumptions: {
        lossesPercent: safeNumber(sourceContext.applicationState?.financialData?.assumptions?.annualPanelDegradationPercent),
        electricityPriceEuroPerKwh: safeNumber(sourceContext.applicationState?.financialData?.clientConsumption?.electricityPriceEuroPerKwh)
          ?? electricityPriceForPdf
      }
    },
    equipment,
    consumption: {
      available: annualConsumptionForPdf > 0 || pdfCommercialCharts.length > 0,
      source: consumptionSourceLabel,
      annualKwh: formatEnergyKwh(annualConsumptionForPdf),
      annualKwhPerYear: `${formatEnergyKwh(annualConsumptionForPdf)}/an`,
      selfConsumptionRate: formatPercentFr(consumptionSelfConsumptionPercent, 1),
      autonomyRate: formatPercentFr(consumptionAutonomyPercent, 1),
      gridPurchaseKwh: formatEnergyKwh(consumptionGridPurchaseKwh),
      curtailedKwh: formatEnergyKwh(consumptionCurtailedKwh),
      gridExportKwh: formatEnergyKwh(safeNumber(consumptionScenario?.gridExportKwh) ?? 0),
      batteryIncluded: consumptionBatteryEnabled,
      batteryModel: sanitizeNullableText(consumptionAnalysisResult.batteryModel, ""),
      batteryCapacityKwh: batteryCapacityKwhForChart,
      batteryCapacityLabel: batteryCapacityKwhForChart > 0 ? `${formatNumberFr(batteryCapacityKwhForChart, 2)} kWh` : "",
      batteryChargedKwh: formatEnergyKwh(consumptionAnalysisResult.batteryChargedKwh),
      batteryEnergyDeliveredKwh: formatEnergyKwh(consumptionBatteryDeliveredKwh),
      batteryLossesKwh: formatEnergyKwh(consumptionAnalysisResult.batteryLossesKwh),
      cyclesPerYear: safeNumber(consumptionAnalysisResult.cyclesPerYear) ?? 0,
      batterySocAveragePercent: formatNumberFr(consumptionAnalysisResult.socAveragePercent, 1),
      batterySocMinPercent: formatNumberFr(consumptionAnalysisResult.socMinPercent, 1),
      batterySocMaxPercent: formatNumberFr(consumptionAnalysisResult.socMaxPercent, 1),
      batteryFullHours: formatNumberFr(consumptionAnalysisResult.batteryFullHours, 0),
      batteryEmptyHours: formatNumberFr(consumptionAnalysisResult.batteryEmptyHours, 0),
      charts: pdfCommercialCharts,
      comparison: consumptionComparison
    },
    finance: {
      available: includeFinancialStudy,
      investmentIncludingTax: formatCurrencyFr(installationCostTtc),
      annualSavings: formatCurrencyFr(annualSavingEuro),
      monthlyPayment: safeNumber(annualSavingEuro) ? formatCurrencyFr(Number(annualSavingEuro) / 12) : "",
      remainingMonthlyCost: formatCurrencyFr(profitability.netMonthlyBalanceEuro),
      paybackYears: safeNumber(simplePaybackYears) === null ? "" : `${formatNumberFr(simplePaybackYears, 1)} ans`,
      // Repere ROI: valeur produite par le moteur financier, jamais recalculee ici.
      paybackYear: safeNumber(profitability.paybackYear),
      projectionYears: safeNumber(profitability.projectionYears),
      projection: financeProjection.map((row) => ({
        year: row.year,
        annualCostBeforePv: formatCurrencyFr(row.annualCostBeforePv),
        annualCostAfterPv: formatCurrencyFr(row.annualCostAfterPv),
        annualSavingEuro: formatCurrencyFr(row.annualSavingEuro),
        cumulativeSavings: formatCurrencyFr(row.cumulativeSavings),
        cumulativeBalance: formatCurrencyFr(row.cumulativeBalance),
        isPaybackYear: row.isPaybackYear === true
      }))
    },
    quote: {
      number: sanitizeNullableText(quote.reference, "SCTD"),
      date: formatDateFr(coherent.documentDate?.value || quote.date),
      validUntil: sanitizeNullableText(sourceContext.quoteValidityDate, "30 jours"),
      lines: quoteLines,
      subtotalExcludingTax: formatCurrencyFr(mainQuoteTotals.totalHt),
      taxAmount: formatCurrencyFr(mainQuoteTotals.totalVat),
      totalIncludingTax: formatCurrencyFr(mainQuoteTotals.totalTtc),
      globalDiscountAmount: formatCurrencyFr(mainQuoteTotals.discountAmount),
      globalDiscountLabel: mainQuoteTotals.discountAmount > 0 ? (mainQuoteTotals.discountType === "amount" ? "Remise globale" : `Remise globale ${formatNumberFr(mainQuoteTotals.discountValue, 2)} %`) : "",
      paymentSchedule: buildPaymentScheduleFromTermsV1(mainQuoteTotals.totalTtc, resolveSharedQuotePaymentTermsV1(quote)),
      paymentTerms: resolveSharedQuotePaymentTermsV1(quote),
      notes: [],
      guarantees: [
        "Garantie produit : 15 ans",
        "Garantie performance : 30 ans",
        "Garantie autres produits : 10 ans",
        "Garantie pose : 10 ans"
      ],
      qrCodeDataUrl: "",
      companySignatureDataUrl: "",
      termsHtml,
      resourcesHtml,
      withdrawalFormHtml: withdrawalHtml,
      hasResources: resourcesPlain.length > 20,
      hasTerms: termsPlain.length > 30,
      hasWithdrawalForm: withdrawalPlain.length > 30
    },
    storageQuote: {
      enabled: (isBatteryQuoteDocument || includeStorageQuoteAfterSolar) && storageQuoteLines.length > 0,
      number: sanitizeNullableText(quoteSet.batteryQuote?.reference, getBatteryQuoteNumber(quote.reference || quote.quoteNumber || "SCTD")),
      title: sanitizeNullableText(quoteSet.batteryQuote?.title, "DEVIS N°2 — OPTION INDÉPENDANTE DE STOCKAGE D'ÉNERGIE"),
      subtitle: "Batterie + protections + installation + mise en service",
      date: formatDateFr(coherent.documentDate?.value || quote.date),
      validUntil: sanitizeNullableText(sourceContext.quoteValidityDate, "30 jours"),
      lines: storageQuoteLines,
      subtotalExcludingTax: formatCurrencyFr(storageQuoteTotals?.totalHt || 0),
      taxAmount: formatCurrencyFr(storageQuoteTotals?.totalVat || 0),
      totalIncludingTax: formatCurrencyFr(storageQuoteTotals?.totalTtc || 0),
      globalDiscountAmount: formatCurrencyFr(storageQuoteTotals?.discountAmount || 0),
      globalDiscountLabel: storageQuoteTotals?.discountAmount > 0 ? (storageQuoteTotals.discountType === "amount" ? "Remise globale" : `Remise globale ${formatNumberFr(storageQuoteTotals.discountValue, 2)} %`) : "",
      paymentSchedule: buildPaymentScheduleFromTermsV1(storageQuoteTotals?.totalTtc || 0, resolveSharedQuotePaymentTermsV1(quote)),
      paymentTerms: resolveSharedQuotePaymentTermsV1(quote),
      vatRate: 20,
      status: sanitizeNullableText(quoteSet.batteryQuote?.status, "draft"),
      independentOption: true
    },
    quoteSplitTotals: quoteSet.totals,
    electricalDiagram,
    annexes,
    financeAllowedByConsumption: includeFinancialStudy,
    modules: {
      cover: !isBatteryQuoteDocument && !isSolarQuoteDocument && cover.enabled === true,
      company: !isBatteryQuoteDocument && !isSolarQuoteDocument,
      summary: !isBatteryQuoteDocument && !isSolarQuoteDocument && Boolean(client.firstName || client.lastName || annualKwh || quoteLines.length),
      layout: !isBatteryQuoteDocument && !isSolarQuoteDocument && panelLayout.enabled,
      production: !isBatteryQuoteDocument && !isSolarQuoteDocument && (annualKwh > 0 || hasMonthlyValues(production.monthlyProductionKwh)),
      electricalDiagram: includeElectricalDiagramModule && Boolean(electricalDiagram.imageUrl),
      equipment: !isBatteryQuoteDocument && !isSolarQuoteDocument && equipment.length > 0,
      finance: !isBatteryQuoteDocument && !isSolarQuoteDocument && includeFinancialStudy,
      consumption: projectBatteryIncluded
        && !isBatteryQuoteDocument
        && !isSolarQuoteDocument
        && (annualConsumptionForPdf > 0 || pdfCommercialCharts.length > 0),
      quote: !isBatteryQuoteDocument && quoteLines.length > 0,
      storageQuote: (isBatteryQuoteDocument || includeStorageQuoteAfterSolar) && storageQuoteLines.length > 0,
      annexes: !isBatteryQuoteDocument && !isSolarQuoteDocument && annexes.length > 0
    },
    formatted: {
      formatCurrencyFr,
      formatDateFr,
      formatNumberFr,
      formatPowerKwc,
      formatEnergyKwh,
      formatPercentFr,
      formatVatRateFr,
      formatNullable
    },
    consistency: {
      blocked: (Array.isArray(coherence.conflicts) && coherence.conflicts.length > 0) || phaseCompatibility.mismatch,
      conflicts: coherence.conflicts || [],
      phaseCompatibility,
      resolvedSources: Object.fromEntries(
        Object.entries(coherent).map(([key, value]) => [key, { source: value?.source || "", value: value?.value ?? null }])
      )
    }
  };
}

function inferUnitPowerWFromText(text = "") {
  const raw = String(text || "").replace(/,/g, ".");
  const wcMatch = raw.match(/(\d+(?:\.\d+)?)\s*w\s*c/i);
  if (wcMatch) {
    const watts = Number(wcMatch[1]);
    return Number.isFinite(watts) && watts > 0 ? watts : null;
  }
  const kwcMatch = raw.match(/(\d+(?:\.\d+)?)\s*k\s*w\s*c/i);
  if (kwcMatch) {
    const kwc = Number(kwcMatch[1]);
    return Number.isFinite(kwc) && kwc > 0 ? kwc * 1000 : null;
  }
  return null;
}

function inferPanelPowerWFromQuoteItems(items = []) {
  const rows = Array.isArray(items) ? items : [];
  for (const item of rows) {
    const blob = `${item?.designation || ""} ${item?.description || ""} ${item?.reference || ""}`;
    const normalized = normalizeTextToken(blob);
    if (!(normalized.includes("panneau") || normalized.includes("panel") || normalized.includes("module"))) {
      continue;
    }
    const watts = inferUnitPowerWFromText(blob);
    if (Number.isFinite(watts) && watts > 0) {
      return Number(watts.toFixed(0));
    }
  }
  return null;
}

function computeInstalledPowerKwc(panelCount, panelPowerW) {
  const count = Number(panelCount);
  const powerW = Number(panelPowerW);
  if (!Number.isFinite(count) || count <= 0 || !Number.isFinite(powerW) || powerW <= 0) {
    return null;
  }
  return Number(((count * powerW) / 1000).toFixed(3));
}

function parsePhaseToken(value = "") {
  const text = normalizeTextToken(value);
  if (!text) {
    return "";
  }

  const triMatch = /(\btri\b|triphase|triphas[ée]|three\s*phase|3\s*phase|phase\s*[:=]?\s*3\b|3\s*ph\b|\b3p\b|\b3p\s*\+\s*n\b|\b4p\b|\b4\s*poles?\b|\b400\s*v\b|\b380\s*v\b)/i.test(text);
  const monoMatch = /(\bmono\b|monophase|monophas[ée]|single\s*phase|\bsingle\b|1\s*phase|phase\s*[:=]?\s*1\b|1\s*ph\b|\b1p\b|\b1p\s*\+\s*n\b|\b2p\b|\b2\s*poles?\b|\b230\s*v\b)/i.test(text);

  if (triMatch && monoMatch) {
    return "";
  }
  if (triMatch) {
    return "triphase";
  }
  if (monoMatch) {
    return "monophase";
  }
  return "";
}

function normalizePhaseForPdfV1(value = "") {
  const phase = parsePhaseToken(value);
  if (!phase) {
    return "";
  }
  return phase === "triphase" ? "tri" : "mono";
}

function normalizePolesForPdfV1(value = "") {
  const text = normalizeTextToken(value).replace(/\s+/g, "");
  if (!text) {
    return "";
  }
  const token = text.toUpperCase();
  if (token.includes("4P") || token.includes("3P+N") || token.includes("3P")) {
    return "tri";
  }
  if (token.includes("2P") || token.includes("1P+N") || token.includes("1P")) {
    return "mono";
  }
  return "";
}

function resolvePhaseFromStructuredReferenceV1(value = "") {
  const token = normalizeTextToken(value).replace(/\s+/g, "");
  if (!token) {
    return "";
  }

  if (/(\blp1\b|mono|1phase|phase1|\b1p\b|\b2p\b|230v)/i.test(token)) {
    return "mono";
  }
  if (/(\btp3\b|tri|3phase|phase3|\b3p\b|\b4p\b|400v|380v)/i.test(token)) {
    return "tri";
  }
  return "";
}

function safeTextV1(value = "") {
  return String(value || "").trim();
}

function buildCatalogProductIndexV1(sourceContext = {}) {
  const items = Array.isArray(sourceContext?.productCatalog) ? sourceContext.productCatalog : [];
  const index = new Map();
  for (const item of items) {
    const productId = safeTextV1(item?.productId || item?.id);
    if (!productId) {
      continue;
    }
    if (!index.has(productId)) {
      index.set(productId, item);
    }
  }
  return index;
}

function extractPhaseSnapshotV1(line = {}) {
  const directSnapshot = line?.snapshot && typeof line.snapshot === "object"
    ? line.snapshot
    : (line?.technicalSnapshot && typeof line.technicalSnapshot === "object"
      ? line.technicalSnapshot
      : (line?.catalogProductMeta?.snapshot && typeof line.catalogProductMeta.snapshot === "object"
        ? line.catalogProductMeta.snapshot
        : null));
  return directSnapshot || null;
}

function collectTechnicalFieldsV1(primary = {}, secondary = {}) {
  return {
    phase: safeTextV1(primary?.phase || secondary?.phase || primary?.phaseType || secondary?.phaseType),
    poles: safeTextV1(primary?.poles || secondary?.poles || primary?.breakerPoles || secondary?.breakerPoles),
    reference: safeTextV1(primary?.reference || secondary?.reference || primary?.internalReference || secondary?.internalReference || primary?.supplierReference || secondary?.supplierReference),
    label: [
      safeTextV1(primary?.designation || secondary?.designation),
      safeTextV1(primary?.description || secondary?.description),
      safeTextV1(primary?.model || secondary?.model),
      safeTextV1(primary?.name || secondary?.name)
    ].filter(Boolean).join(" ")
  };
}

function resolvePhaseByPriorityV1(fields = {}) {
  const bySnapshotPhase = normalizePhaseForPdfV1(fields?.snapshot?.phase || fields?.snapshot?.phaseType || "");
  if (bySnapshotPhase) {
    return { phase: bySnapshotPhase, source: "quote.snapshot.phase", resolver: "snapshot.phase", reliable: true };
  }

  const byLinePhase = normalizePhaseForPdfV1([
    fields?.line?.phase,
    fields?.line?.phaseType,
    fields?.line?.designation,
    fields?.line?.description,
    fields?.line?.name,
    fields?.line?.model
  ].filter(Boolean).join(" "));
  if (byLinePhase) {
    return { phase: byLinePhase, source: "quote.line.phase", resolver: "line.phase", reliable: true };
  }

  const byCatalogPhase = normalizePhaseForPdfV1(fields?.catalog?.phase || fields?.catalog?.phaseType || "");
  if (byCatalogPhase) {
    return { phase: byCatalogPhase, source: "catalog.product.phase", resolver: "catalog.phase", reliable: true };
  }

  const snapshotPoles = normalizePolesForPdfV1(fields?.snapshot?.poles || fields?.snapshot?.breakerPoles || "");
  if (snapshotPoles) {
    return { phase: snapshotPoles, source: "quote.snapshot.poles", resolver: "snapshot.poles", reliable: true };
  }

  const linePoles = normalizePolesForPdfV1(fields?.line?.poles || fields?.line?.breakerPoles || fields?.line?.catalogProductMeta?.poles || "");
  if (linePoles) {
    return { phase: linePoles, source: "quote.line.poles", resolver: "line.poles", reliable: true };
  }

  const catalogPoles = normalizePolesForPdfV1(fields?.catalog?.poles || fields?.catalog?.breakerPoles || "");
  if (catalogPoles) {
    return { phase: catalogPoles, source: "catalog.product.poles", resolver: "catalog.poles", reliable: true };
  }

  const byReference = normalizePhaseForPdfV1([
    fields?.snapshot?.reference,
    fields?.snapshot?.productId,
    fields?.line?.selectedProductId,
    fields?.line?.productId,
    fields?.line?.reference,
    fields?.line?.catalogProductMeta?.internalReference,
    fields?.line?.catalogProductMeta?.supplierReference,
    fields?.catalog?.reference,
    fields?.catalog?.productId,
    fields?.catalog?.internalReference,
    fields?.catalog?.supplierReference,
    fields?.catalog?.model
  ].filter(Boolean).join(" "));
  const byStructuredReference = byReference || resolvePhaseFromStructuredReferenceV1([
    fields?.snapshot?.reference,
    fields?.snapshot?.productId,
    fields?.line?.selectedProductId,
    fields?.line?.productId,
    fields?.line?.reference,
    fields?.line?.catalogProductMeta?.internalReference,
    fields?.line?.catalogProductMeta?.supplierReference,
    fields?.catalog?.reference,
    fields?.catalog?.productId,
    fields?.catalog?.internalReference,
    fields?.catalog?.supplierReference,
    fields?.catalog?.model
  ].filter(Boolean).join(" "));
  if (byStructuredReference) {
    return { phase: byStructuredReference, source: "reference.structured", resolver: "reference", reliable: true };
  }

  const byLabel = normalizePhaseForPdfV1([
    fields?.line?.designation,
    fields?.line?.description,
    fields?.catalog?.designation,
    fields?.catalog?.description,
    fields?.catalog?.model
  ].filter(Boolean).join(" "));
  if (byLabel) {
    return { phase: byLabel, source: "label.fallback", resolver: "label", reliable: false };
  }

  return { phase: "", source: "", resolver: "", reliable: false };
}

function isAcFamilyCandidateV1(line = {}) {
  const blob = normalizeTextToken([
    line?.productFamily,
    line?.productCategory,
    line?.productSubCategory,
    line?.designation,
    line?.description,
    line?.reference,
    line?.selectedProductId,
    line?.catalogProductMeta?.category,
    line?.catalogProductMeta?.subCategory
  ].filter(Boolean).join(" "));

  const hasAc = /(coffret\s*ac|protection\s*ac|parafoudre\s*ac|disjoncteur\s*ac|differentiel|diff\s*ac|coffret\s*mono|coffret\s*tri|disjoncteur|parafoudre)/i.test(blob);
  const hasDcOnly = /(\bdc\b|batter|backup|secours)/i.test(blob) && !/(coffret\s*ac|protection\s*ac|parafoudre\s*ac|disjoncteur\s*ac|differentiel|diff\s*ac|disjoncteur|parafoudre)/i.test(blob);
  return hasAc && !hasDcOnly;
}

function isInverterCandidateV1(line = {}) {
  const blob = normalizeTextToken([
    line?.productFamily,
    line?.productCategory,
    line?.productSubCategory,
    line?.designation,
    line?.description,
    line?.selectedProductId,
    line?.catalogProductMeta?.category,
    line?.catalogProductMeta?.subCategory
  ].filter(Boolean).join(" "));
  return /(onduleur|inverter|hybride|micro\s*onduleur|deye)/i.test(blob);
}

function summarizeRuntimeLineV1(line = {}, catalogProduct = null, index = -1) {
  const snapshot = extractPhaseSnapshotV1(line);
  const productId = safeTextV1(line?.selectedProductId || line?.productId || catalogProduct?.productId || "");
  return {
    index,
    code: Number(line?.code || 0) || null,
    productId,
    productReference: safeTextV1(
      line?.reference
      || line?.catalogProductMeta?.internalReference
      || catalogProduct?.internalReference
      || catalogProduct?.supplierReference
      || ""
    ),
    productName: safeTextV1(line?.designation || catalogProduct?.designation || ""),
    category: safeTextV1(line?.productCategory || line?.productSubCategory || catalogProduct?.category || catalogProduct?.subCategory || ""),
    phase: safeTextV1(line?.phase || line?.phaseType || line?.catalogProductMeta?.phase || catalogProduct?.phase || ""),
    poles: safeTextV1(line?.poles || line?.breakerPoles || line?.catalogProductMeta?.poles || catalogProduct?.poles || ""),
    snapshot: snapshot && typeof snapshot === "object" ? snapshot : {}
  };
}

function resolveInverterLineV1(quoteItems = [], catalogById = new Map(), inverter = {}) {
  const scored = quoteItems
    .map((line, index) => {
      let score = 0;
      if (Number(line?.code) === 2) {
        score += 200;
      }
      if (String(line?.productFamily || "").toLowerCase() === "inverter") {
        score += 80;
      }
      if (isInverterCandidateV1(line)) {
        score += 30;
      }
      if (safeTextV1(line?.selectedProductId)) {
        score += 20;
      }
      return { line, index, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  const picked = scored[0] || null;
  const line = picked?.line || {};
  const productId = safeTextV1(line?.selectedProductId);
  const catalogProduct = productId ? (catalogById.get(productId) || null) : null;
  const catalogFallback = catalogProduct || (line?.catalogProductMeta && typeof line.catalogProductMeta === "object"
    ? {
      productId,
      designation: safeTextV1(line?.designation || ""),
      category: safeTextV1(line?.catalogProductMeta?.category || line?.productCategory || ""),
      subCategory: safeTextV1(line?.productSubCategory || ""),
      model: safeTextV1(line?.catalogProductMeta?.model || ""),
      internalReference: safeTextV1(line?.catalogProductMeta?.internalReference || ""),
      supplierReference: safeTextV1(line?.catalogProductMeta?.supplierReference || ""),
      phase: safeTextV1(line?.catalogProductMeta?.phase || line?.phase || inverter?.phase || ""),
      phaseType: safeTextV1(line?.catalogProductMeta?.phaseType || line?.phaseType || inverter?.phaseType || ""),
      poles: safeTextV1(line?.catalogProductMeta?.poles || line?.poles || ""),
      breakerPoles: safeTextV1(line?.catalogProductMeta?.breakerPoles || line?.breakerPoles || "")
    }
    : null);
  const snapshot = extractPhaseSnapshotV1(line);
  const fields = {
    line: {
      ...line,
      designation: line?.designation,
      description: line?.description,
      phase: line?.phase || inverter?.phase,
      phaseType: line?.phaseType || inverter?.phaseType,
      model: line?.model || inverter?.model,
      name: line?.name || inverter?.name
    },
    snapshot,
    catalog: catalogFallback
  };
  const resolved = resolvePhaseByPriorityV1(fields);
  return {
    quoteLine: summarizeRuntimeLineV1(line, catalogProduct, picked?.index ?? -1),
    catalogProduct: catalogFallback
      ? {
        id: safeTextV1(catalogFallback?.productId),
        reference: safeTextV1(catalogFallback?.internalReference || catalogFallback?.supplierReference || ""),
        name: safeTextV1(catalogFallback?.designation || catalogFallback?.model || ""),
        category: safeTextV1(catalogFallback?.category || catalogFallback?.subCategory || ""),
        phase: safeTextV1(catalogFallback?.phase || catalogFallback?.phaseType || ""),
        poles: safeTextV1(catalogFallback?.poles || catalogFallback?.breakerPoles || "")
      }
      : null,
    resolvedForPreflight: {
      phase: resolved.phase,
      source: resolved.source,
      resolver: resolved.resolver
    },
    reliable: resolved.reliable,
    chosenIndex: picked?.index ?? -1
  };
}

function resolveAcProtectionLineV1(quoteItems = [], catalogById = new Map()) {
  const candidates = quoteItems
    .map((line, index) => {
      const isCode4 = Number(line?.code) === 4;
      const isCoffretFamily = String(line?.productFamily || "").toLowerCase() === "coffret";
      const isAcCandidate = isAcFamilyCandidateV1(line);
      const lineBlob = normalizeTextToken(`${line?.designation || ""} ${line?.description || ""} ${line?.productCategory || ""} ${line?.productSubCategory || ""}`);
      const hasDcOnly = /(\bdc\b|batter|backup|secours)/i.test(lineBlob) && !/(\bac\b|coffret\s*ac|protection\s*ac|parafoudre\s*ac)/i.test(lineBlob);
      // A DC-only protection line must never be treated as the AC cabinet,
      // even when legacy templates still tag it with code 4.
      if (hasDcOnly) {
        return { line, index, score: 0 };
      }
      if (!(isCode4 || isCoffretFamily || isAcCandidate)) {
        return { line, index, score: 0 };
      }

      let score = 0;
      if (isCode4) {
        score += 220;
      }
      if (isCoffretFamily) {
        score += 80;
      }
      if (isAcCandidate) {
        score += 40;
      }
      if (safeTextV1(line?.selectedProductId)) {
        score += 20;
      }
      return { line, index, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  const picked = candidates[0] || null;
  const line = picked?.line || {};
  const productId = safeTextV1(line?.selectedProductId);
  const catalogProduct = productId ? (catalogById.get(productId) || null) : null;
  const catalogFallback = catalogProduct || (line?.catalogProductMeta && typeof line.catalogProductMeta === "object"
    ? {
      productId,
      designation: safeTextV1(line?.designation || ""),
      category: safeTextV1(line?.catalogProductMeta?.category || line?.productCategory || ""),
      subCategory: safeTextV1(line?.productSubCategory || ""),
      model: safeTextV1(line?.catalogProductMeta?.model || ""),
      internalReference: safeTextV1(line?.catalogProductMeta?.internalReference || ""),
      supplierReference: safeTextV1(line?.catalogProductMeta?.supplierReference || ""),
      phase: safeTextV1(line?.catalogProductMeta?.phase || line?.phase || ""),
      phaseType: safeTextV1(line?.catalogProductMeta?.phaseType || line?.phaseType || ""),
      poles: safeTextV1(line?.catalogProductMeta?.poles || line?.poles || ""),
      breakerPoles: safeTextV1(line?.catalogProductMeta?.breakerPoles || line?.breakerPoles || "")
    }
    : null);
  const snapshot = extractPhaseSnapshotV1(line);
  const fields = {
    line: {
      ...line,
      designation: line?.designation,
      description: line?.description
    },
    snapshot,
    catalog: catalogFallback
  };
  const resolved = resolvePhaseByPriorityV1(fields);

  const allCandidates = candidates.map(({ line: candidateLine, index, score }) => {
    const candidateProductId = safeTextV1(candidateLine?.selectedProductId);
    const candidateCatalog = candidateProductId ? (catalogById.get(candidateProductId) || null) : null;
    const candidateSummary = summarizeRuntimeLineV1(candidateLine, candidateCatalog, index);
    return {
      ...candidateSummary,
      score,
      isChosen: index === (picked?.index ?? -1)
    };
  });

  return {
    quoteLine: summarizeRuntimeLineV1(line, catalogProduct, picked?.index ?? -1),
    catalogProduct: catalogFallback
      ? {
        id: safeTextV1(catalogFallback?.productId),
        reference: safeTextV1(catalogFallback?.internalReference || catalogFallback?.supplierReference || ""),
        name: safeTextV1(catalogFallback?.designation || catalogFallback?.model || ""),
        category: safeTextV1(catalogFallback?.category || catalogFallback?.subCategory || ""),
        phase: safeTextV1(catalogFallback?.phase || catalogFallback?.phaseType || ""),
        poles: safeTextV1(catalogFallback?.poles || catalogFallback?.breakerPoles || "")
      }
      : null,
    resolvedForPreflight: {
      phase: resolved.phase,
      source: resolved.source,
      resolver: resolved.resolver
    },
    reliable: resolved.reliable,
    allCandidates,
    chosenIndex: picked?.index ?? -1
  };
}

export function validateElectricalPhaseCompatibility(sourceContext = {}) {
  const quoteItems = Array.isArray(sourceContext?.quote?.items) ? sourceContext.quote.items : [];
  const catalogById = buildCatalogProductIndexV1(sourceContext);
  const inverterResolution = resolveInverterLineV1(quoteItems, catalogById, sourceContext?.inverter || {});
  const acResolution = resolveAcProtectionLineV1(quoteItems, catalogById);

  const inverterPhase = inverterResolution?.resolvedForPreflight?.phase || "";
  const acProtectionPhase = acResolution?.resolvedForPreflight?.phase || "";
  const reliable = Boolean(inverterResolution?.reliable) && Boolean(acResolution?.reliable);
  const missingPhase = !inverterPhase || !acProtectionPhase;
  const mismatch = !missingPhase && reliable && inverterPhase !== acProtectionPhase;
  const required = missingPhase || !reliable;
  const blocking = false;
  const code = (mismatch || required)
    ? "AC_PROTECTION_PHASE_WARNING"
    : "";

  const projectContext = sourceContext?.projectContext && typeof sourceContext.projectContext === "object"
    ? sourceContext.projectContext
    : {};
  const tracePayload = {
    at: new Date().toISOString(),
    resolverVersion: "ac-phase-resolver-v2",
    projectId: safeTextV1(projectContext?.projectId || ""),
    quoteId: safeTextV1(projectContext?.quoteId || sourceContext?.quote?.id || ""),
    inverter: inverterResolution,
    acProtection: acResolution,
    allAcCandidates: acResolution?.allCandidates || [],
    result: {
      inverterPhase,
      acProtectionPhase,
      reliable,
      mismatch,
      required,
      blocking,
      code
    }
  };

  if (typeof window !== "undefined") {
    window.__SCTD_AC_PHASE_RUNTIME__ = tracePayload;
    window.__SCTD_AC_PHASE_TRACE_LOGS__ = Array.isArray(window.__SCTD_AC_PHASE_TRACE_LOGS__)
      ? window.__SCTD_AC_PHASE_TRACE_LOGS__
      : [];
    window.__SCTD_AC_PHASE_TRACE_LOGS__.push(tracePayload);
  }

  return {
    inverterPhase,
    acProtectionPhase,
    mismatch,
    required,
    blocking,
    code,
    message: mismatch
      ? "AC_PROTECTION_PHASE_WARNING: verifiez la compatibilite entre l'onduleur et le coffret AC."
      : (required
        ? "AC_PROTECTION_PHASE_WARNING: phase AC ou phase onduleur ambigue, verification manuelle recommandee."
        : ""),
    inverter: inverterResolution,
    acProtection: acResolution,
    trace: tracePayload
  };
}

function resolveSharedQuotePaymentTermsV1(quote = {}) {
  const source = quote?.paymentTerms && typeof quote.paymentTerms === "object" ? quote.paymentTerms : {};
  const schedule = Array.isArray(quote?.paymentSchedule) ? quote.paymentSchedule : [];
  const explicitPercentages = Array.isArray(source.percentages)
    ? source.percentages
    : [source.depositPercent, source.deliveryPercent, source.balancePercent];
  const schedulePercentages = schedule.map((item) => Number(item?.percent)).filter((value) => Number.isFinite(value) && value >= 0);
  const percentages = explicitPercentages.filter((value) => Number.isFinite(Number(value))).length === 3
    ? explicitPercentages.map((value) => Number(value))
    : (schedulePercentages.length === 3 ? schedulePercentages : [30, 50, 20]);
  const labels = Array.isArray(source.labels) && source.labels.length === 3
    ? source.labels.map((label) => sanitizeNullableText(label, ""))
    : (schedule.length === 3
      ? schedule.map((item) => sanitizeNullableText(item?.label, ""))
      : [
          `Acompte ${percentages[0]}% à la commande`,
          `Acompte ${percentages[1]}% à la livraison`,
          `${percentages[2]}% résiduel en fin de pose`
        ]);
  return {
    percentages,
    labels,
    paymentMethod: sanitizeNullableText(source.paymentMethod || quote?.paymentMethod, "chèque ou virement bancaire"),
    balanceTerms: sanitizeNullableText(source.balanceTerms || quote?.balanceTerms, labels[2] || "Solde en fin de pose"),
    source: "quote.shared_payment_terms"
  };
}

function buildPaymentScheduleFromTermsV1(totalTtc, paymentTerms = {}) {
  const percentages = Array.isArray(paymentTerms?.percentages) && paymentTerms.percentages.length === 3
    ? paymentTerms.percentages
    : [30, 50, 20];
  const labels = Array.isArray(paymentTerms?.labels) && paymentTerms.labels.length === 3
    ? paymentTerms.labels
    : [];
  return allocatePaymentSchedule(totalTtc, percentages, labels);
}

function allocatePaymentSchedule(totalTtc, percentages = [30, 50, 20], labels = []) {
  const total = Number(totalTtc);
  if (!Number.isFinite(total) || total <= 0) {
    return [];
  }
  const p = Array.isArray(percentages) && percentages.length === 3 ? percentages : [30, 50, 20];
  const amount1 = Number((total * (p[0] / 100)).toFixed(2));
  const amount2 = Number((total * (p[1] / 100)).toFixed(2));
  const amount3 = Number((total - amount1 - amount2).toFixed(2));
  return [
    { label: labels[0] || `Acompte ${p[0]}% à la commande`, percent: p[0], amount: formatCurrencyFr(amount1) },
    { label: labels[1] || `Acompte ${p[1]}% à la livraison`, percent: p[1], amount: formatCurrencyFr(amount2) },
    { label: labels[2] || `${p[2]}% résiduel en fin de pose`, percent: p[2], amount: formatCurrencyFr(amount3) }
  ];
}

function distributeRoundedMonthlyToAnnual(monthlyRaw = [], annualTarget = null) {
  const raw = Array.from({ length: 12 }, (_, index) => Math.max(0, Number(monthlyRaw[index]) || 0));
  const target = Number.isFinite(Number(annualTarget))
    ? Math.round(Number(annualTarget))
    : Math.round(raw.reduce((sum, value) => sum + value, 0));
  const rounded = raw.map((value) => Math.floor(value));
  let current = rounded.reduce((sum, value) => sum + value, 0);
  const remainders = raw
    .map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((a, b) => b.remainder - a.remainder);
  let cursor = 0;
  while (current < target && remainders.length > 0) {
    const idx = remainders[cursor % remainders.length].index;
    rounded[idx] += 1;
    current += 1;
    cursor += 1;
  }
  return rounded;
}