import {
  formatCurrencyFr,
  formatDateFr,
  formatEnergyKwh,
  formatNumberFr,
  formatPercentFr,
  formatPhoneFr,
  formatPowerKwc,
  formatNullable
} from "./SctdPdfFormatters.js";
import { sanitizeHtmlText, sanitizeNullableText, sanitizePdfText } from "./SctdPdfSanitizer.js";

function safeNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function hasPositiveNumber(value) {
  return Number.isFinite(Number(value)) && Number(value) > 0;
}

function hasMonthlyValues(values = []) {
  return Array.isArray(values) && values.some((value) => hasPositiveNumber(value));
}

function makeMonthlyChartSvg(monthlyValues = []) {
  const labels = ["Jan", "Fev", "Mar", "Avr", "Mai", "Juin", "Juil", "Aout", "Sep", "Oct", "Nov", "Dec"];
  const values = Array.from({ length: 12 }, (_, index) => Math.max(0, Number(monthlyValues[index]) || 0));
  const maxValue = Math.max(...values, 1);
  const width = 760;
  const height = 230;
  const chartHeight = 150;
  const barWidth = 42;
  const gap = 18;

  const bars = values.map((value, index) => {
    const x = 24 + index * (barWidth + gap);
    const barHeight = Math.max(3, (value / maxValue) * chartHeight);
    const y = 170 - barHeight;
    return `
      <g>
        <rect x="${x}" y="${y}" width="${barWidth}" height="${barHeight}" rx="6" fill="#24A57A"></rect>
        <text x="${x + (barWidth / 2)}" y="190" font-size="11" text-anchor="middle" fill="#61716C">${labels[index]}</text>
        <text x="${x + (barWidth / 2)}" y="${y - 8}" font-size="10" text-anchor="middle" fill="#17251F">${Math.round(value)}</text>
      </g>`;
  }).join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Production mensuelle">\n<rect width="100%" height="100%" fill="#ffffff"/>\n<line x1="20" y1="170" x2="740" y2="170" stroke="#D7E0DC" stroke-width="1"/>${bars}\n</svg>`;
}

function buildTermsHtml(cgvText) {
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

  const termsHtml = termsBlocks.map((block) => {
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

  const withdrawalHtml = withdrawalBlocks.length > 0
    ? withdrawalBlocks.map((block, index) => index === 0
      ? `<h2>${sanitizeHtmlText(block)}</h2>`
      : `<p>${sanitizeHtmlText(block).replace(/\n/g, "<br>")}</p>`).join("\n")
    : `<h2>Bordereau de rétractation</h2><p>Conformément aux dispositions légales applicables, le client peut exercer son droit de rétractation dans les délais prévus par les CGV.</p>`;

  return { termsHtml, withdrawalHtml };
}

function buildQuoteLines(sourceContext = {}) {
  const quote = sourceContext.quote || {};
  const items = Array.isArray(quote.items) ? quote.items : [];
  return items
    .filter((item) => item?.notice !== true && Number(item?.quantity || 0) > 0)
    .map((item, index) => ({
      lineNumber: index + 1,
      title: sanitizeNullableText(item.designation, "Prestation"),
      description: sanitizeNullableText(item.description, ""),
      reference: sanitizeNullableText(item.reference, ""),
      quantity: Number(item.quantity || 0),
      unit: sanitizeNullableText(item.unit, "u"),
      unitPrice: Number(item.unitPriceHt || 0),
      vatRate: Number(item.vatRate || 0),
      totalExcludingTax: Number(item.quantity || 0) * Number(item.unitPriceHt || 0),
      guarantees: [],
      bullets: [
        sanitizeNullableText(item.reference ? `Référence: ${item.reference}` : "", ""),
        sanitizeNullableText(item.description, "")
      ].filter(Boolean)
    }));
}

function buildEquipment(sourceContext = {}) {
  const items = buildQuoteLines(sourceContext);
  return items.map((item) => ({
    name: item.title,
    reference: item.reference,
    quantity: item.quantity,
    warranty: "À préciser",
    characteristics: item.description,
    imageUrl: ""
  }));
}

export function buildSctdPdfViewModel(sourceContext = {}, options = {}) {
  const client = sourceContext.client || {};
  const branding = sourceContext.branding || {};
  const production = sourceContext.production || {};
  const quote = sourceContext.quote || {};
  const profitability = sourceContext.profitability || {};
  const layoutState = sourceContext.layoutState || {};
  const capture = sourceContext.capture || {};
  const roofs = Array.isArray(sourceContext.productionRoofs) ? sourceContext.productionRoofs : [];
  const quoteLines = buildQuoteLines(sourceContext);
  const equipment = buildEquipment(sourceContext);
  const financeProjection = Array.isArray(sourceContext.profitabilityYearly) ? sourceContext.profitabilityYearly : [];
  const annualKwh = Number(production.annualProductionKwh || 0);
  const layoutImageUrl = sanitizeNullableText(capture.dataUrl || layoutState.studyImage || "", "");
  const { termsHtml, withdrawalHtml } = buildTermsHtml(sourceContext.cgvText || "");
  const annexes = [];

  if (sanitizeNullableText(sourceContext?.layoutState?.singleLineDiagramV1?.pngDataUrl, "")) {
    annexes.push({
      type: "image",
      title: "Schéma unifilaire",
      imageUrl: sanitizeNullableText(sourceContext.layoutState.singleLineDiagramV1.pngDataUrl, "")
    });
  }

  return {
    document: {
      type: options.documentType || "full-report",
      title: options.documentTitle || "Étude photovoltaïque personnalisée",
      reference: sanitizeNullableText(quote.reference || sourceContext.applicationState?.projectReference, "SCTD"),
      generatedAt: new Date().toISOString(),
      language: "fr-FR"
    },
    company: {
      name: sanitizeNullableText(branding.companyName, "SCTD INDUSTRIES"),
      address: sanitizeNullableText(branding.address, "699 Route des 4 Marronniers, 74800 Saint-Pierre-en-Faucigny"),
      phone: formatPhoneFr(branding.phone),
      email: sanitizeNullableText(branding.email, "sctd.pro@gmail.com"),
      website: sanitizeNullableText(branding.website, "www.installationpanneausolaire.fr"),
      siren: "453864829",
      vatNumber: "FR67453864829",
      insurance: "Responsabilité civile et décennale",
      experienceYears: 23,
      logoUrl: sanitizeNullableText(branding.logoUrl, "")
    },
    client: {
      firstName: sanitizeNullableText(client.firstName, ""),
      lastName: sanitizeNullableText(client.lastName, ""),
      fullName: sanitizeNullableText([client.firstName, client.lastName].filter(Boolean).join(" "), "Client à renseigner"),
      phone: sanitizeNullableText(client.phone, ""),
      email: sanitizeNullableText(client.email, ""),
      address: sanitizeNullableText(client.street || client.address, ""),
      postalCode: sanitizeNullableText(client.postcode || client.postalCode, ""),
      city: sanitizeNullableText(client.city, "")
    },
    project: {
      reference: sanitizeNullableText(quote.reference || sourceContext.applicationState?.projectReference, "SCTD"),
      installationType: sanitizeNullableText(hasPositiveNumber(sourceContext.applicationState?.financialData?.battery?.capacityKwh) ? "Photovoltaïque avec stockage" : "Photovoltaïque", "Photovoltaïque"),
      batteryIncluded: hasPositiveNumber(sourceContext.applicationState?.financialData?.battery?.capacityKwh),
      batteryCapacityKwh: safeNumber(sourceContext.applicationState?.financialData?.battery?.capacityKwh),
      powerKwc: safeNumber(production.installedPowerKwp),
      panelCount: safeNumber(production.panelCount),
      roofCount: safeNumber(production.roofCount),
      orientation: sanitizeNullableText(sourceContext.roofMeta?.orientationLabel, ""),
      slope: sanitizeNullableText(sourceContext.roofMeta?.tiltLabel, ""),
      layoutImageUrl,
      hasRenderableLayout: Boolean(layoutImageUrl || roofs.length > 0),
      roofs: roofs.map((roof) => ({
        name: sanitizeNullableText(roof.name, "Toiture"),
        panelCount: Number(roof.panelCount || 0),
        powerKwc: Number(roof.installedPowerKwp || 0),
        orientation: sanitizeNullableText(roof.orientationLabel, "-"),
        slope: sanitizeNullableText(roof.tiltLabel, "-")
      }))
    },
    production: {
      available: annualKwh > 0 || hasMonthlyValues(production.monthlyProductionKwh),
      annualKwh: safeNumber(production.annualProductionKwh),
      specificYield: safeNumber(production.installedPowerKwp) > 0 ? annualKwh / Number(production.installedPowerKwp) : null,
      selfConsumptionRate: safeNumber(profitability.selfConsumptionRatePercent),
      autonomyRate: safeNumber(profitability.autonomyRatePercent),
      annualSavings: safeNumber(profitability.firstYearSavingEuro),
      monthly: Array.isArray(production.monthlyProductionKwh) ? production.monthlyProductionKwh.map((value) => Number(value || 0)) : [],
      charts: hasMonthlyValues(production.monthlyProductionKwh)
        ? [{ id: "monthly-production", title: "Production mensuelle", svg: makeMonthlyChartSvg(production.monthlyProductionKwh) }]
        : [],
      assumptions: {
        lossesPercent: safeNumber(sourceContext.applicationState?.financialData?.assumptions?.annualPanelDegradationPercent),
        electricityPriceEuroPerKwh: safeNumber(sourceContext.applicationState?.financialData?.clientConsumption?.electricityPriceEuroPerKwh)
      }
    },
    equipment,
    finance: {
      available: hasPositiveNumber(profitability.installationCostTtc || quote.totals?.totalTtc) || hasPositiveNumber(profitability.firstYearSavingEuro) || financeProjection.length > 0,
      investmentIncludingTax: safeNumber(profitability.installationCostTtc || quote.totals?.totalTtc),
      annualSavings: safeNumber(profitability.firstYearSavingEuro),
      monthlyPayment: safeNumber(profitability.firstYearSavingEuro) ? Number(profitability.firstYearSavingEuro) / 12 : null,
      remainingMonthlyCost: safeNumber(profitability.netMonthlyBalanceEuro),
      paybackYears: safeNumber(profitability.simplePaybackYears),
      projection: financeProjection
    },
    quote: {
      number: sanitizeNullableText(quote.reference, "SCTD"),
      date: formatDateFr(quote.date),
      validUntil: sanitizeNullableText(sourceContext.quoteValidityDate, ""),
      lines: quoteLines,
      subtotalExcludingTax: safeNumber(quote.totals?.totalHt),
      taxAmount: safeNumber(quote.totals?.totalVat),
      totalIncludingTax: safeNumber(quote.totals?.totalTtc),
      paymentSchedule: [
        { label: "Acompte 30% à la commande", amount: safeNumber(quote.totals?.totalTtc) ? Number(quote.totals.totalTtc) * 0.3 : null },
        { label: "Acompte 50% à la livraison", amount: safeNumber(quote.totals?.totalTtc) ? Number(quote.totals.totalTtc) * 0.5 : null },
        { label: "Solde 20% en fin de pose", amount: safeNumber(quote.totals?.totalTtc) ? Number(quote.totals.totalTtc) * 0.2 : null }
      ],
      notes: [
        "Sous réserve de validation technique finale du projet.",
        "TVA réduite soumise à éligibilité et justificatifs."
      ],
      guarantees: [
        "Garantie panneaux : 25 ans",
        "Garantie onduleur : 10 ans",
        "Garantie pose : 10 ans"
      ],
      qrCodeDataUrl: "",
      companySignatureDataUrl: "",
      termsHtml,
      withdrawalFormHtml: withdrawalHtml
    },
    annexes,
    modules: {
      company: true,
      summary: Boolean(client.firstName || client.lastName || annualKwh || quoteLines.length),
      layout: Boolean(layoutImageUrl || roofs.length > 0),
      production: annualKwh > 0 || hasMonthlyValues(production.monthlyProductionKwh),
      equipment: equipment.length > 0,
      finance: hasPositiveNumber(profitability.installationCostTtc || quote.totals?.totalTtc) || hasPositiveNumber(profitability.firstYearSavingEuro) || financeProjection.length > 0,
      quote: quoteLines.length > 0,
      annexes: annexes.length > 0
    },
    formatted: {
      formatCurrencyFr,
      formatDateFr,
      formatNumberFr,
      formatPowerKwc,
      formatEnergyKwh,
      formatPercentFr,
      formatNullable
    }
  };
}