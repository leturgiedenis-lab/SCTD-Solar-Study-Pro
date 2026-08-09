import { getOfficialSctdLogoUrl } from "../branding/BrandingManager.js";
import { normalizeFrenchAddress } from "../pdf-html/SctdPdfSanitizer.js";

function toNumberOrNull(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function toTextOr(value, fallback = "") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function parsePhaseToken(value = "") {
  const text = String(value || "").toLowerCase();
  if (/(triph|tri\s*phase|3\s*ph|3p\b)/i.test(text)) {
    return "triphase";
  }
  if (/(mono\s*phase|1\s*ph|1p\b)/i.test(text)) {
    return "monophase";
  }
  return "";
}

export function createDefaultSingleLineDiagramStateV1() {
  return {
    enabled: true,
    revision: 1,
    generatedAt: "",
    svgMarkup: "",
    pngDataUrl: "",
    dirty: true,
    dirtyReason: "initialisation",
    sourceSignature: "",
    client: {
      firstName: "",
      lastName: "",
      fullName: "",
      address: "",
      postalCode: "",
      city: "",
      fullAddress: ""
    },
    project: {
      dossierReference: "",
      projectName: "Installation photovoltaïque",
      date: "",
      installationType: "",
      phaseType: "",
      gridMode: ""
    },
    pv: {
      panelCount: 0,
      installedPowerWp: 0,
      installedPowerKwp: 0,
      manufacturer: "",
      model: "",
      unitPowerWp: 0,
      voc: null,
      vmp: null,
      isc: null,
      imp: null,
      strings: []
    },
    inverter: {
      manufacturer: "",
      model: "",
      nominalPowerW: null,
      phaseType: "",
      mpptCount: null,
      maxDcVoltage: null,
      maxCurrentPerMppt: null,
      quantity: 1
    },
    battery: {
      enabled: false,
      manufacturer: "",
      model: "",
      capacityKwh: null,
      chemistry: "",
      quantity: null,
      bmsModel: ""
    },
    dcProtection: {
      cabinetReference: "",
      fuseReference: "",
      fuseRatingA: null,
      fuseVoltageV: null,
      surgeProtectorReference: "",
      surgeProtectorType: "",
      surgeProtectorVoltageV: null,
      isolatorReference: "",
      isolatorRatingA: null
    },
    acProtection: {
      cabinetReference: "",
      breakerReference: "",
      breakerRatingA: null,
      breakerPoles: "",
      differentialReference: "",
      differentialRatingMa: null,
      surgeProtectorReference: "",
      surgeProtectorType: "",
      surgeProtectorCurrentKa: null
    },
    cabling: {
      pvCableReference: "",
      pvCableSectionMm2: null,
      acCableReference: "",
      acCableSectionMm2: null,
      batteryCableReference: "",
      earthCableSectionMm2: null
    },
    grounding: {
      enabled: true,
      earthResistanceOhm: null,
      equipotentialBonding: true
    },
    displayOptions: {
      showBattery: true,
      showEquipmentReferences: true,
      showCableSections: true,
      showElectricalValues: true,
      showClientInformation: true,
      showTechnicalWarning: true
    }
  };
}

export function ensureSingleLineDiagramStateV1(layoutState) {
  const state = layoutState || {};
  if (!state.singleLineDiagramV1 || typeof state.singleLineDiagramV1 !== "object") {
    state.singleLineDiagramV1 = createDefaultSingleLineDiagramStateV1();
  } else {
    state.singleLineDiagramV1 = {
      ...createDefaultSingleLineDiagramStateV1(),
      ...state.singleLineDiagramV1,
      client: {
        ...createDefaultSingleLineDiagramStateV1().client,
        ...(state.singleLineDiagramV1.client || {})
      },
      project: {
        ...createDefaultSingleLineDiagramStateV1().project,
        ...(state.singleLineDiagramV1.project || {})
      },
      pv: {
        ...createDefaultSingleLineDiagramStateV1().pv,
        ...(state.singleLineDiagramV1.pv || {}),
        strings: Array.isArray(state.singleLineDiagramV1?.pv?.strings) ? state.singleLineDiagramV1.pv.strings : []
      },
      inverter: {
        ...createDefaultSingleLineDiagramStateV1().inverter,
        ...(state.singleLineDiagramV1.inverter || {})
      },
      battery: {
        ...createDefaultSingleLineDiagramStateV1().battery,
        ...(state.singleLineDiagramV1.battery || {})
      },
      dcProtection: {
        ...createDefaultSingleLineDiagramStateV1().dcProtection,
        ...(state.singleLineDiagramV1.dcProtection || {})
      },
      acProtection: {
        ...createDefaultSingleLineDiagramStateV1().acProtection,
        ...(state.singleLineDiagramV1.acProtection || {})
      },
      cabling: {
        ...createDefaultSingleLineDiagramStateV1().cabling,
        ...(state.singleLineDiagramV1.cabling || {})
      },
      grounding: {
        ...createDefaultSingleLineDiagramStateV1().grounding,
        ...(state.singleLineDiagramV1.grounding || {})
      },
      displayOptions: {
        ...createDefaultSingleLineDiagramStateV1().displayOptions,
        ...(state.singleLineDiagramV1.displayOptions || {})
      }
    };
  }
  return state.singleLineDiagramV1;
}

export function buildSingleLineDiagramClientDataV1(context) {
  const layoutState = context?.layoutState || {};
  const projectState = context?.projectState || {};
  const client = layoutState.client || projectState.client || {};

  const firstName = toTextOr(client.firstName || client.prenom, "");
  const lastName = toTextOr(client.lastName || client.nom, "");
  const address = toTextOr(client.street || client.address || client.adresse, "");
  const postalCode = toTextOr(client.postcode || client.postalCode || client.codePostal, "");
  const city = toTextOr(client.city || client.ville, "");

  return {
    firstName,
    lastName,
    fullName: [firstName, lastName].filter(Boolean).join(" ") || "Client non renseigné",
    address,
    postalCode,
    city,
    fullAddress: normalizeFrenchAddress([address, postalCode, city].filter(Boolean).join(" ")) || "Adresse non renseignée"
  };
}

function getInstallationTypeV1(context) {
  if (hasProjectBatteryV1(context)) {
    return "Photovoltaïque avec stockage";
  }
  return "Photovoltaïque sans stockage";
}

function getProjectPhaseTypeV1(context) {
  const inverter = context?.selectedInverter || {};
  const phase = toTextOr(inverter.phaseType, "");
  if (/tri/i.test(phase)) {
    return "Triphasé";
  }
  if (/mono/i.test(phase)) {
    return "Monophasé";
  }

  const model = toTextOr(inverter.model, "");
  if (/3ph|triphas/i.test(model)) {
    return "Triphasé";
  }
  if (/1ph|monophas/i.test(model)) {
    return "Monophasé";
  }

  return "Monophasé";
}

function getProjectGridModeV1(context) {
  const battery = hasProjectBatteryV1(context);
  return battery ? "Autoconsommation avec batterie" : "Autoconsommation";
}

export function buildSingleLineDiagramProjectDataV1(context) {
  const layoutState = context?.layoutState || {};
  const projectState = context?.projectState || {};
  return {
    dossierReference: toTextOr(
      layoutState.reference
      || layoutState.projectReference
      || projectState.projectReference
      || projectState.reference,
      "À définir"
    ),
    projectName: toTextOr(layoutState.projectName, "Installation photovoltaïque"),
    date: new Intl.DateTimeFormat("fr-FR").format(new Date()),
    installationType: getInstallationTypeV1(context),
    phaseType: getProjectPhaseTypeV1(context),
    gridMode: getProjectGridModeV1(context)
  };
}

export function getActivePanelsForSingleLineDiagramV1(context) {
  const layoutState = context?.layoutState || {};
  const source = Array.isArray(layoutState.panels)
    ? layoutState.panels
    : [];

  return source.filter((panel) => panel && panel.deleted !== true && panel.valid !== false);
}

export function hasProjectBatteryV1(context) {
  const selectedBattery = context?.selectedBattery || null;
  const capacity = Number(context?.projectState?.financialData?.battery?.capacityKwh);
  const enabled = Boolean(context?.projectState?.financialData?.battery?.enabled);

  return Boolean(selectedBattery || enabled || Number.isFinite(capacity) && capacity > 0);
}

export function buildPvStringsV1(panels, inverter) {
  const safePanels = Array.isArray(panels) ? panels : [];
  const explicitStrings = safePanels.filter((panel) => panel?.stringId || panel?.stringIndex || panel?.mppt);

  if (explicitStrings.length > 0) {
    const grouped = new Map();
    explicitStrings.forEach((panel) => {
      const key = String(panel.stringId || `string-${panel.stringIndex || panel.mppt || 1}`);
      if (!grouped.has(key)) {
        grouped.set(key, {
          id: key,
          label: key.startsWith("string-") ? `String ${key.replace("string-", "")}` : key,
          panelCount: 0,
          roofId: panel.roofPolygonId || panel.roofId || "À définir",
          mppt: toNumberOrNull(panel.mppt),
          vocTotal: null,
          vmpTotal: null,
          currentA: null,
          validationStatus: "validated"
        });
      }
      grouped.get(key).panelCount += 1;
    });

    return Array.from(grouped.values());
  }

  const panelCount = safePanels.length;
  if (panelCount <= 0) {
    return [];
  }

  const mpptCount = Math.max(1, Number(inverter?.mpptCount) || 1);
  const perString = Math.floor(panelCount / mpptCount);
  const remainder = panelCount % mpptCount;

  const result = [];
  for (let index = 0; index < mpptCount; index += 1) {
    const count = perString + (index < remainder ? 1 : 0);
    if (count <= 0) {
      continue;
    }

    result.push({
      id: `string-${index + 1}`,
      label: `String ${index + 1}`,
      panelCount: count,
      roofId: "À définir",
      mppt: index + 1,
      vocTotal: null,
      vmpTotal: null,
      currentA: null,
      validationStatus: "requires-review"
    });
  }

  return result;
}

export function validateSingleLineDiagramDataV1(data) {
  const warnings = [];
  const errors = [];

  if (!toTextOr(data?.client?.fullName, "")) {
    warnings.push("Nom du client absent.");
  }

  if (Number(data?.pv?.panelCount) <= 0) {
    warnings.push("Aucun panneau actif.");
  }

  if (!toTextOr(data?.pv?.model, "")) {
    warnings.push("Référence panneau absente.");
  }

  if (!toTextOr(data?.inverter?.model, "")) {
    warnings.push("Référence onduleur absente.");
  }

  if (!Array.isArray(data?.pv?.strings) || data.pv.strings.length === 0) {
    warnings.push("Répartition des strings absente.");
  }

  const inverterPhase = parsePhaseToken(data?.inverter?.phaseType || data?.inverter?.model || "");
  const acPhase = parsePhaseToken([
    data?.acProtection?.cabinetReference,
    data?.acProtection?.breakerPoles,
    data?.acProtection?.breakerReference,
    data?.acProtection?.surgeProtectorReference
  ].join(" "));
  if (inverterPhase && acPhase && inverterPhase !== acPhase) {
    warnings.push("AC_PROTECTION_PHASE_WARNING: Vérifiez la compatibilité entre l'onduleur et le coffret AC.");
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings
  };
}

function resolvePanelUnitPowerWp(context, panels) {
  const selectedPanel = context?.selectedPanel || {};
  const configured = Number(selectedPanel.unitPowerWp || selectedPanel.powerWp || context?.projectPanelPowerWp);
  if (Number.isFinite(configured) && configured > 0) {
    return configured;
  }

  const firstPower = Number(panels.find((panel) => Number.isFinite(Number(panel?.powerWp)))?.powerWp);
  if (Number.isFinite(firstPower) && firstPower > 0) {
    return firstPower;
  }

  return 500;
}

function inferPanelCountFromQuoteItemsV1(items = []) {
  return (Array.isArray(items) ? items : []).reduce((sum, item) => {
    const blob = `${item?.designation || ""} ${item?.description || ""} ${item?.category || ""}`.toLowerCase();
    if (!(blob.includes("panneau") || blob.includes("panel") || blob.includes("module"))) {
      return sum;
    }
    const qty = Number(item?.quantity || 0);
    return Number.isFinite(qty) && qty > 0 ? sum + qty : sum;
  }, 0);
}

function resolveFallbackPanelCountV1(context) {
  const projectState = context?.projectState || {};
  const quote = projectState?.quote || {};
  const fromQuote = Number(quote?.panelCount);
  if (Number.isFinite(fromQuote) && fromQuote > 0) {
    return Math.round(fromQuote);
  }

  const fromItems = inferPanelCountFromQuoteItemsV1(quote?.items);
  if (fromItems > 0) {
    return Math.round(fromItems);
  }

  const fromProduction = Number(projectState?.production?.totals?.panelCount);
  if (Number.isFinite(fromProduction) && fromProduction > 0) {
    return Math.round(fromProduction);
  }

  return 0;
}

function buildEquipmentPlaceholders() {
  return {
    dcProtection: {
      cabinetReference: "À définir",
      fuseReference: "À définir",
      fuseRatingA: null,
      fuseVoltageV: null,
      surgeProtectorReference: "À définir",
      surgeProtectorType: "Type 2",
      surgeProtectorVoltageV: null,
      isolatorReference: "À définir",
      isolatorRatingA: null
    },
    acProtection: {
      cabinetReference: "À définir",
      breakerReference: "À définir",
      breakerRatingA: null,
      breakerPoles: "À définir",
      differentialReference: "À définir",
      differentialRatingMa: null,
      surgeProtectorReference: "À définir",
      surgeProtectorType: "Type 2",
      surgeProtectorCurrentKa: null
    },
    cabling: {
      pvCableReference: "À définir",
      pvCableSectionMm2: null,
      acCableReference: "À définir",
      acCableSectionMm2: null,
      batteryCableReference: "À définir",
      earthCableSectionMm2: null
    },
    grounding: {
      enabled: true,
      earthResistanceOhm: null,
      equipotentialBonding: true
    }
  };
}

export function buildSingleLineDiagramDataV1(context) {
  const client = buildSingleLineDiagramClientDataV1(context);
  const project = buildSingleLineDiagramProjectDataV1(context);
  const panels = getActivePanelsForSingleLineDiagramV1(context);
  const unitPowerWp = resolvePanelUnitPowerWp(context, panels);
  const fallbackPanelCount = resolveFallbackPanelCountV1(context);
  const panelCount = panels.length > 0 ? panels.length : fallbackPanelCount;
  const installedPowerWp = panels.length > 0
    ? panels.reduce((sum, panel) => {
        const power = Number(panel?.powerWp);
        return sum + (Number.isFinite(power) && power > 0 ? power : unitPowerWp);
      }, 0)
    : panelCount * unitPowerWp;

  const selectedPanel = context?.selectedPanel || {};
  const selectedInverter = context?.selectedInverter || {};
  const selectedBattery = context?.selectedBattery || {};
  const hasBattery = hasProjectBatteryV1(context);

  const inverter = {
    manufacturer: toTextOr(selectedInverter.manufacturer, "DEYE"),
    model: toTextOr(selectedInverter.model, "À définir"),
    nominalPowerW: toNumberOrNull(selectedInverter.nominalPowerW || selectedInverter.powerW || selectedInverter.powerKw * 1000),
    phaseType: getProjectPhaseTypeV1(context),
    mpptCount: toNumberOrNull(selectedInverter.mpptCount),
    maxDcVoltage: toNumberOrNull(selectedInverter.maxDcVoltage),
    maxCurrentPerMppt: toNumberOrNull(selectedInverter.maxCurrentPerMppt),
    quantity: Math.max(1, Number(selectedInverter.quantity) || 1)
  };

  const virtualPanels = panels.length > 0
    ? panels
    : Array.from({ length: Math.max(0, panelCount) }, () => ({ deleted: false, valid: true }));
  const strings = buildPvStringsV1(virtualPanels, inverter);
  const placeholders = buildEquipmentPlaceholders();

  return {
    logoUrl: getOfficialSctdLogoUrl("main"),
    client,
    project,
    pv: {
      panelCount,
      installedPowerWp,
      installedPowerKwp: installedPowerWp / 1000,
      manufacturer: toTextOr(selectedPanel.manufacturer, "Jinko Solar"),
      model: toTextOr(selectedPanel.model, "À définir"),
      unitPowerWp,
      voc: toNumberOrNull(selectedPanel.voc),
      vmp: toNumberOrNull(selectedPanel.vmp),
      isc: toNumberOrNull(selectedPanel.isc),
      imp: toNumberOrNull(selectedPanel.imp),
      strings
    },
    inverter,
    battery: {
      enabled: hasBattery,
      manufacturer: toTextOr(selectedBattery.manufacturer, hasBattery ? "À définir" : ""),
      model: toTextOr(selectedBattery.model, hasBattery ? "À définir" : ""),
      capacityKwh: toNumberOrNull(selectedBattery.capacityKwh || context?.projectState?.financialData?.battery?.capacityKwh),
      chemistry: toTextOr(selectedBattery.chemistry, hasBattery ? "À définir" : ""),
      quantity: toNumberOrNull(selectedBattery.quantity),
      bmsModel: toTextOr(selectedBattery.bmsModel, hasBattery ? "À définir" : "")
    },
    dcProtection: placeholders.dcProtection,
    acProtection: placeholders.acProtection,
    cabling: placeholders.cabling,
    grounding: placeholders.grounding,
    displayOptions: {
      showBattery: true,
      showEquipmentReferences: true,
      showCableSections: true,
      showElectricalValues: true,
      showClientInformation: true,
      showTechnicalWarning: true
    }
  };
}

export function buildSingleLineDiagramSignatureV1(data) {
  const strings = Array.isArray(data?.pv?.strings)
    ? data.pv.strings.map((item) => `${item.label}:${item.panelCount}:${item.mppt || "-"}`).join("|")
    : "";

  return [
    data?.client?.fullName || "",
    data?.client?.fullAddress || "",
    data?.project?.dossierReference || "",
    data?.project?.phaseType || "",
    data?.project?.gridMode || "",
    data?.pv?.panelCount || 0,
    data?.pv?.installedPowerWp || 0,
    data?.pv?.manufacturer || "",
    data?.pv?.model || "",
    data?.pv?.unitPowerWp || 0,
    data?.inverter?.manufacturer || "",
    data?.inverter?.model || "",
    data?.inverter?.nominalPowerW || "",
    data?.inverter?.mpptCount || "",
    data?.battery?.enabled ? 1 : 0,
    data?.battery?.model || "",
    data?.battery?.capacityKwh || "",
    strings
  ].join("::");
}
