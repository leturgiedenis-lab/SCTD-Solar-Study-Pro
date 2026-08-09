import {
  formatDateFrV1,
  formatCurrencyFrV1,
  formatNumberFrV1,
  formatPercentFrV1
} from "./PdfReportThemeV1.js?cb=20260730-pdf-rebuild-v112-hotfix1";

export const SCTD_PDF_TEMPLATE_VERSION = "1.1.1 Rebuild";

const DEFAULT_REPORT_OPTIONS = {
  cover: false,
  companyPresentation: true,
  projectSummary: true,
  layout: true,
  production: true,
  finance: true,
  quotation: true,
  electricalDiagram: false,
  equipment: true,
  warranties: false,
  terms: false,
  annexes: true
};

function toNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function textOr(value, fallback = "") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

export function buildPdfReportOptionsV1(context = {}) {
  const options = context.layoutState?.reportOptions || {};
  return {
    ...DEFAULT_REPORT_OPTIONS,
    ...Object.fromEntries(
      Object.keys(DEFAULT_REPORT_OPTIONS).map((key) => {
        if (options[key] === undefined || options[key] === null) {
          return [key, DEFAULT_REPORT_OPTIONS[key]];
        }
        return [key, Boolean(options[key])];
      })
    )
  };
}

export function buildPdfBrandingDataV1(context = {}) {
  const branding = context.branding || {};
  return {
    companyName: textOr(branding.companyName, "SCTD INDUSTRIES"),
    website: textOr(branding.website, "www.installationpanneausolaire.fr"),
    phone: textOr(branding.phone, "04 84 80 01 28"),
    email: textOr(branding.email, "sctd.pro@gmail.com"),
    address: textOr(branding.address, "699 Route des 4 Marronniers, 74800 Saint-Pierre-en-Faucigny"),
    logoUrl: textOr(branding.logoUrl, "/assets/logo-officiel.jpg")
  };
}

export function buildPdfClientDataV1(context = {}) {
  const client = context.client || {};
  const firstName = textOr(client.firstName || client.prenom, "");
  const lastName = textOr(client.lastName || client.nom, "");
  const street = textOr(client.street || client.address || client.adresse, "");
  const postalCode = textOr(client.postcode || client.postalCode || client.codePostal, "");
  const city = textOr(client.city || client.ville, "");

  return {
    firstName,
    lastName,
    fullName: [firstName, lastName].filter(Boolean).join(" ") || "Client non renseigne",
    phone: textOr(client.phone, "Non renseigne"),
    email: textOr(client.email, "Non renseigne"),
    address: street,
    postalCode,
    city,
    fullAddress: [street, postalCode, city].filter(Boolean).join(", ") || "Adresse non renseignee"
  };
}

export function buildPdfProjectDataV1(context = {}) {
  const state = context.applicationState || {};
  const quote = context.quote || {};
  const roofMeta = context.roofMeta || {};
  const production = context.production || {};
  const batteryEnabled = Boolean(state.financialData?.battery?.enabled) || toNumber(state.financialData?.battery?.capacityKwh, 0) > 0;

  return {
    reference: textOr(state.projectReference || quote.reference, "A definir"),
    date: formatDateFrV1(quote.date || new Date().toISOString()),
    offerName: textOr(quote.reference, "Offre photovoltaïque"),
    installationType: batteryEnabled ? "Photovoltaïque avec stockage" : "Photovoltaïque sans stockage",
    gridConnectionType: "Autoconsommation",
    batteryLabel: batteryEnabled ? "Avec batterie" : "Sans batterie",
    orientation: textOr(roofMeta.orientationLabel, "Information a completer"),
    slope: textOr(roofMeta.tiltLabel, "Information a completer"),
    panelCount: toNumber(production.panelCount, 0),
    installedPowerKwp: toNumber(production.installedPowerKwp, 0),
    inverterModel: textOr(context.inverter?.model, "Information a completer")
  };
}

export function buildPdfLayoutDataV1(context = {}) {
  const production = context.production || {};
  const layoutState = context.layoutState || {};
  const capture = context.capture || {};
  const roofs = Array.isArray(context.productionRoofs) ? context.productionRoofs : [];

  return {
    roofCount: toNumber(production.roofCount, roofs.length),
    panelCount: toNumber(production.panelCount, 0),
    installedPowerKwp: toNumber(production.installedPowerKwp, 0),
    studyImage: textOr(capture.dataUrl || layoutState.studyImage, ""),
    studyImageWidth: toNumber(capture.width, 0),
    studyImageHeight: toNumber(capture.height, 0),
    roofTable: roofs.map((roof, index) => ({
      roofLabel: textOr(roof.name || roof.label, `Toiture ${index + 1}`),
      panelCount: toNumber(roof.panelCount, 0),
      powerKwp: toNumber(roof.installedPowerKwp, 0),
      orientation: textOr(roof.orientationLabel, "-"),
      slope: textOr(roof.tiltLabel, "-")
    }))
  };
}

export function buildPdfProductionDataV1(context = {}) {
  const production = context.production || {};
  const profitability = context.profitability || {};
  const monthly = Array.isArray(production.monthlyProductionKwh)
    ? production.monthlyProductionKwh
    : Array(12).fill(0);

  return {
    annualProductionKwh: toNumber(production.annualProductionKwh, 0),
    installedPowerKwp: toNumber(production.installedPowerKwp, 0),
    specificYield: toNumber(production.installedPowerKwp, 0) > 0
      ? toNumber(production.annualProductionKwh, 0) / toNumber(production.installedPowerKwp, 1)
      : 0,
    monthlyProductionKwh: monthly,
    autoconsumptionRatePercent: toNumber(profitability.selfConsumptionRatePercent, 0),
    autonomyRatePercent: toNumber(profitability.autonomyRatePercent, 0),
    firstYearSavingEuro: toNumber(profitability.firstYearSavingEuro, 0),
    assumptions: {
      lossesPercent: toNumber(context.applicationState?.financialData?.assumptions?.annualPanelDegradationPercent, 0),
      priceEuroPerKwh: toNumber(context.applicationState?.financialData?.clientConsumption?.electricityPriceEuroPerKwh, 0)
    }
  };
}

export function buildPdfFinanceDataV1(context = {}) {
  const profitability = context.profitability || {};
  const quote = context.quote || {};
  const totals = quote.totals || {};
  const yearly = Array.isArray(context.profitabilityYearly) ? context.profitabilityYearly : [];

  return {
    installationCostTtc: toNumber(profitability.installationCostTtc || totals.totalTtc, 0),
    totalHt: toNumber(totals.totalHt, 0),
    totalVat: toNumber(totals.totalVat, 0),
    annualSavingEuro: toNumber(profitability.firstYearSavingEuro, 0),
    monthlySavingEuro: toNumber(profitability.firstYearSavingEuro, 0) / 12,
    netMonthlyBalanceEuro: (toNumber(profitability.firstYearSavingEuro, 0) / 12),
    simplePaybackYears: toNumber(profitability.simplePaybackYears, 0),
    dynamicPaybackYears: toNumber(profitability.dynamicPaybackYears, 0),
    cumulativeSavingsEuro: toNumber(profitability.cumulativeSavings, 0),
    netGainEuro: toNumber(profitability.netGain, 0),
    yearly
  };
}

export function buildPdfQuotationDataV1(context = {}) {
  const quote = context.quote || {};
  const items = Array.isArray(quote.items) ? quote.items : [];
  const totals = quote.totals || {};

  return {
    reference: textOr(quote.reference, "A definir"),
    date: formatDateFrV1(quote.date || new Date().toISOString()),
    validityDate: textOr(context.quoteValidityDate, "-"),
    items: items.filter((item) => item?.notice !== true).map((item, index) => ({
      index: index + 1,
      designation: textOr(item.designation, "Information a completer"),
      reference: textOr(item.reference, "-"),
      quantity: toNumber(item.quantity, 0),
      unit: textOr(item.unit, "u"),
      unitPriceHt: toNumber(item.unitPriceHt, 0),
      vatRate: toNumber(item.vatRate, 0),
      totalHt: toNumber(item.quantity, 0) * toNumber(item.unitPriceHt, 0),
      description: textOr(item.description, "")
    })),
    totals: {
      totalHt: toNumber(totals.totalHt, 0),
      totalVat: toNumber(totals.totalVat, 0),
      totalTtc: toNumber(totals.totalTtc, 0),
      netPayableTtc: toNumber(totals.netPayableTtc || totals.totalTtc, 0)
    },
    payment: {
      deposit30: toNumber(totals.totalTtc, 0) * 0.3,
      deposit50: toNumber(totals.totalTtc, 0) * 0.5,
      deposit20: toNumber(totals.totalTtc, 0) * 0.2
    }
  };
}

export function buildPdfElectricalDiagramDataV1(context = {}) {
  const diagram = context.layoutState?.singleLineDiagramV1 || {};
  return {
    enabled: Boolean(diagram.enabled),
    generatedAt: textOr(diagram.generatedAt, ""),
    pngDataUrl: textOr(diagram.pngDataUrl, ""),
    svgMarkup: textOr(diagram.svgMarkup, ""),
    revision: toNumber(diagram.revision, 0),
    warning: diagram.pngDataUrl ? "" : "Information a completer"
  };
}

export function buildPdfEquipmentDataV1(context = {}) {
  const quote = context.quote || {};
  const items = Array.isArray(quote.items) ? quote.items : [];
  const families = {
    panneaux: [],
    onduleur: [],
    batterie: [],
    protections: [],
    structure: [],
    accessoires: []
  };

  items.forEach((item) => {
    if (item?.notice) {
      return;
    }
    const label = String(item.designation || "").toLowerCase();
    const card = {
      title: textOr(item.designation, "Materiel"),
      reference: textOr(item.reference, "Information a completer"),
      quantity: toNumber(item.quantity, 0),
      characteristics: textOr(item.description, "Information a completer"),
      warranty: "Information a completer",
      imageDataUrl: ""
    };

    if (label.includes("panneau")) families.panneaux.push(card);
    else if (label.includes("onduleur")) families.onduleur.push(card);
    else if (label.includes("batter")) families.batterie.push(card);
    else if (label.includes("protection") || label.includes("coffret")) families.protections.push(card);
    else if (label.includes("structure")) families.structure.push(card);
    else families.accessoires.push(card);
  });

  return families;
}

export function buildPdfWarrantyDataV1(context = {}) {
  return {
    panneaux: "25 ans",
    performance: "25 ans a 89.4% et 30 ans a 87.4%",
    onduleur: "10 ans",
    batterie: "10 ans",
    pose: "10 ans",
    assistance: "04 84 80 01 28 du lundi au samedi de 7h a 20h"
  };
}

export function buildPdfTermsDataV1(context = {}) {
  const resources = Array.isArray(context.productCatalog)
    ? context.productCatalog
      .filter((item) => item?.isResource === true)
      .sort((left, right) => Number(left?.displayOrder || 0) - Number(right?.displayOrder || 0))
      .map((item) => ({
        id: textOr(item.productId, ""),
        title: textOr(item.designation || item.model, "Document utile"),
        description: textOr(item.description, ""),
        resourceType: textOr(item.resourceType, "document"),
        publicUrl: textOr(item.publicUrl, ""),
        fileUrl: textOr(item.datasheetUrl, ""),
        includeByDefault: Boolean(item.includeByDefault),
        displayOrder: toNumber(item.displayOrder, 0),
        productFamilies: Array.isArray(item.productFamilies) ? item.productFamilies : []
      }))
    : [];

  return {
    cgvText: textOr(context.cgvText, "Conditions generales non disponibles."),
    annexes: [
      "Hypotheses de calcul de production",
      "Hypotheses financieres",
      "Repartition technique par toiture"
    ],
    resourceDocuments: resources
  };
}

export function buildPdfReportDataV1(context = {}) {
  return {
    template: {
      version: SCTD_PDF_TEMPLATE_VERSION,
      engine: "Chromium V2"
    },
    branding: buildPdfBrandingDataV1(context),
    client: buildPdfClientDataV1(context),
    project: buildPdfProjectDataV1(context),
    layout: buildPdfLayoutDataV1(context),
    production: buildPdfProductionDataV1(context),
    finance: buildPdfFinanceDataV1(context),
    quotation: buildPdfQuotationDataV1(context),
    electricalDiagram: buildPdfElectricalDiagramDataV1(context),
    equipment: buildPdfEquipmentDataV1(context),
    warranties: buildPdfWarrantyDataV1(context),
    terms: buildPdfTermsDataV1(context),
    reportOptions: buildPdfReportOptionsV1(context),
    generatedAt: new Date().toISOString(),
    formats: {
      currency: formatCurrencyFrV1,
      number: formatNumberFrV1,
      percent: formatPercentFrV1,
      date: formatDateFrV1
    }
  };
}

export function validatePdfReportDataV1(reportData) {
  const warnings = [];
  const errors = [];

  if (!reportData?.client?.fullName) {
    warnings.push("Nom du client absent.");
  }

  if (!reportData?.client?.fullAddress) {
    warnings.push("Adresse client absente.");
  }

  if (toNumber(reportData?.layout?.panelCount, 0) <= 0) {
    warnings.push("Aucun panneau dans le calepinage.");
  }

  if (!reportData?.layout?.studyImage) {
    warnings.push("Image d'implantation absente.");
  }

  if (reportData?.reportOptions?.electricalDiagram && !reportData?.electricalDiagram?.pngDataUrl) {
    warnings.push("Schema unifilaire absent.");
  }

  if (!Array.isArray(reportData?.quotation?.items) || reportData.quotation.items.length === 0) {
    warnings.push("Devis sans lignes exploitables.");
  }

  if (!reportData?.branding?.logoUrl) {
    errors.push("Logo officiel introuvable.");
  }

  return {
    valid: errors.length === 0,
    warnings,
    errors
  };
}
