export const QUOTE_SECTION_V1 = Object.freeze({
  SOLAR: "SOLAR",
  MAIN: "SOLAR",
  BATTERY: "BATTERY"
});

export function normalizeQuoteSectionV1(value) {
  const normalized = String(value || "").trim().toUpperCase();
  return normalized === QUOTE_SECTION_V1.BATTERY ? QUOTE_SECTION_V1.BATTERY : QUOTE_SECTION_V1.SOLAR;
}

export function getQuoteLineSectionV1(line = {}) {
  const meta = line?.catalogProductMeta && typeof line.catalogProductMeta === "object"
    ? line.catalogProductMeta
    : {};
  return normalizeQuoteSectionV1(line?.quoteSection || meta?.quoteSection);
}

export function isBatteryQuoteLineV1(line = {}) {
  return getQuoteLineSectionV1(line) === QUOTE_SECTION_V1.BATTERY;
}

export function normalizeBatteryQuoteLineV1(line = {}) {
  return {
    ...(line && typeof line === "object" ? line : {}),
    quoteSection: QUOTE_SECTION_V1.BATTERY,
    vatRate: 20,
    productFamily: "battery",
    independentOption: true,
    catalogProductMeta: {
      ...(line?.catalogProductMeta && typeof line.catalogProductMeta === "object" ? line.catalogProductMeta : {}),
      quoteSection: QUOTE_SECTION_V1.BATTERY,
      family: "BATTERIE",
      independentOption: true
    }
  };
}

export function appendBatteryQuoteLineV1(quote = {}, line = {}) {
  const sourceItems = Array.isArray(quote?.items) ? quote.items : [];
  return {
    ...(quote && typeof quote === "object" ? quote : {}),
    items: [...sourceItems, normalizeBatteryQuoteLineV1(line)]
  };
}

export function splitQuoteItemsBySectionV1(items = []) {
  const sourceItems = Array.isArray(items) ? items : [];
  return sourceItems.reduce((acc, item) => {
    if (isBatteryQuoteLineV1(item)) {
      acc.batteryItems.push(item);
    } else {
      acc.mainItems.push(item);
    }
    return acc;
  }, { mainItems: [], batteryItems: [] });
}

export function calculateQuoteSectionTotalsV1(items = [], options = {}) {
  const sourceItems = Array.isArray(items) ? items : [];
  const forcedVatRate = Number.isFinite(Number(options.forcedVatRate)) ? Number(options.forcedVatRate) : null;
  return sourceItems.reduce((totals, item) => {
    if (item?.notice === true || String(item?.lineType || "catalog_product").toLowerCase() === "comment") {
      return totals;
    }
    const quantity = Math.max(0, Number(item?.quantity) || 0);
    const unitPriceHt = Math.max(0, Number(item?.unitPriceHt) || 0);
    const lineTotalHt = Number.isFinite(Number(item?.totalHt))
      ? Math.max(0, Number(item.totalHt))
      : quantity * unitPriceHt;
    const vatRate = forcedVatRate ?? Math.max(0, Number(item?.vatRate) || 0);
    totals.totalHt += lineTotalHt;
    totals.totalVat += lineTotalHt * (vatRate / 100);
    totals.totalTtc = totals.totalHt + totals.totalVat;
    return totals;
  }, { totalHt: 0, totalVat: 0, totalTtc: 0 });
}

function applyGlobalDiscountV1(totals, discount = {}) {
  const value = Math.max(0, Number(discount?.value) || 0);
  const type = String(discount?.type || "percent").toLowerCase() === "amount" ? "amount" : "percent";
  const discountAmount = type === "amount"
    ? Math.min(totals.totalHt, value)
    : Math.min(totals.totalHt, totals.totalHt * (value / 100));
  const discountedHt = Math.max(0, totals.totalHt - discountAmount);
  const discountedVat = totals.totalHt > 0 ? totals.totalVat * (discountedHt / totals.totalHt) : 0;
  return {
    ...totals,
    discountType: type,
    discountValue: value,
    discountAmount,
    totalHt: discountedHt,
    totalVat: discountedVat,
    totalTtc: discountedHt + discountedVat
  };
}

// Source unique de verite pour le numero du devis batterie: toujours le
// numero reel du devis solaire (quoteNumber/reference) suffixe de "-B".
// Idempotent: n'ajoute jamais un second suffixe si deja present.
export function getBatteryQuoteNumber(solarQuoteNumber) {
  const value = String(solarQuoteNumber || "").trim();
  if (!value) {
    return "";
  }
  return value.endsWith("-B") ? value : `${value}-B`;
}

export function buildIndependentBatteryQuoteV1(quote = {}) {
  const { batteryItems } = splitQuoteItemsBySectionV1(quote?.items);
  if (!batteryItems.length) {
    return null;
  }
  const normalizedBatteryItems = batteryItems.map((item) => normalizeBatteryQuoteLineV1(item));
  const totals = applyGlobalDiscountV1(calculateQuoteSectionTotalsV1(normalizedBatteryItems, { forcedVatRate: 20 }), quote?.batteryGlobalDiscount);
  const solarQuoteNumber = String(quote?.quoteNumber || quote?.reference || "").trim() || "DEVIS";
  const batteryQuoteNumber = getBatteryQuoteNumber(solarQuoteNumber);
  return {
    ...quote,
    id: `${String(quote?.id || "quote")}-battery`,
    reference: batteryQuoteNumber,
    quoteNumber: batteryQuoteNumber,
    title: "DEVIS N°2 — OPTION INDÉPENDANTE DE STOCKAGE D'ÉNERGIE",
    status: quote?.batteryStatus || "draft",
    defaultVatRate: 20,
    quoteSection: QUOTE_SECTION_V1.BATTERY,
    independentOption: true,
    items: normalizedBatteryItems,
    totals
  };
}

export function buildMainPhotovoltaicQuoteV1(quote = {}) {
  const { mainItems } = splitQuoteItemsBySectionV1(quote?.items);
  const totals = applyGlobalDiscountV1(calculateQuoteSectionTotalsV1(mainItems), quote?.solarGlobalDiscount);
  return {
    ...quote,
    quoteSection: QUOTE_SECTION_V1.SOLAR,
    items: mainItems,
    totals
  };
}

export function buildIndependentQuoteSetV1(quote = {}) {
  const mainQuote = buildMainPhotovoltaicQuoteV1(quote);
  const batteryQuote = buildIndependentBatteryQuoteV1(quote);
  const solarTotalHT = Number(mainQuote?.totals?.totalHt || 0);
  const solarVAT = Number(mainQuote?.totals?.totalVat || 0);
  const solarTotalTTC = Number(mainQuote?.totals?.totalTtc || 0);
  const batteryTotalHT = Number(batteryQuote?.totals?.totalHt || 0);
  const batteryVAT = Number(batteryQuote?.totals?.totalVat || 0);
  const batteryTotalTTC = Number(batteryQuote?.totals?.totalTtc || 0);
  return {
    mainQuote,
    batteryQuote,
    hasBatteryQuote: Boolean(batteryQuote),
    totals: {
      solarTotalHT,
      solarVAT,
      solarTotalTTC,
      batteryTotalHT,
      batteryVAT,
      batteryTotalTTC
    }
  };
}
