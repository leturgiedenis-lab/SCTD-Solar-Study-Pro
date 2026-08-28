function normalizeText(value) {
  return String(value || "").toLowerCase().trim();
}

function normalizeSearchText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9+]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function toNumber(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

// Detection par mots entiers: "electrique" ou "raccordement" ne doivent plus valoir "tri" ou "ac".
const TRI_PHASE_PATTERN_V1 = /(?:^| )(?:tri|triphase|triphasee|3 ?ph|3p|4p)(?: |$)|lp3/;
const MONO_PHASE_PATTERN_V1 = /(?:^| )(?:mono|monophase|monophasee|1 ?ph|1p|2p)(?: |$)|lp1/;

function detectPhaseFromTextV1(value = "") {
  const text = normalizeSearchText(value);
  if (!text) {
    return "";
  }
  if (TRI_PHASE_PATTERN_V1.test(text)) {
    return "triphase";
  }
  if (MONO_PHASE_PATTERN_V1.test(text)) {
    return "monophase";
  }
  return "";
}

function toPositiveNumberOrNull(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
}

function findProductById(catalogItems = [], productId = "") {
  const target = String(productId || "").trim();
  if (!target) {
    return null;
  }
  return (Array.isArray(catalogItems) ? catalogItems : []).find((item) => String(item?.productId || "").trim() === target) || null;
}

function getQuoteLineSearchFields(item = {}) {
  return {
    productId: String(item?.selectedProductId || item?.productId || "").trim(),
    sku: String(item?.sku || item?.catalogProductMeta?.sku || "").trim(),
    reference: String(item?.reference || item?.catalogProductMeta?.internalReference || item?.catalogProductMeta?.supplierReference || "").trim(),
    title: String(item?.designation || item?.title || item?.name || "").trim(),
    name: String(item?.name || item?.designation || "").trim(),
    description: String(item?.description || "").trim(),
    category: String(item?.productCategory || item?.catalogProductMeta?.category || "").trim(),
    family: String(item?.productFamily || item?.catalogProductMeta?.family || "").trim(),
    subCategory: String(item?.productSubCategory || item?.catalogProductMeta?.subCategory || "").trim(),
    quantity: Number(item?.quantity || 0)
  };
}

function hasAnyToken(text = "", tokens = []) {
  const hay = normalizeSearchText(text);
  return tokens.some((token) => hay.includes(normalizeSearchText(token)));
}

// Les jetons courts (ac, dc, id...) doivent matcher un mot entier, pas une sous-chaine.
function hasAnyWord(text = "", tokens = []) {
  const hay = ` ${normalizeSearchText(text)} `;
  return tokens.some((token) => {
    const needle = normalizeSearchText(token);
    return needle ? hay.includes(` ${needle} `) : false;
  });
}

function classifyQuoteLine(item = {}) {
  const fields = getQuoteLineSearchFields(item);
  const productId = normalizeSearchText(fields.productId);
  const category = normalizeSearchText(fields.category);
  const family = normalizeSearchText(fields.family);
  const subCategory = normalizeSearchText(fields.subCategory);
  const referenceBlob = normalizeSearchText(`${fields.sku} ${fields.reference}`);
  const textBlob = normalizeSearchText(`${fields.title} ${fields.name} ${fields.description} ${fields.category} ${fields.family} ${fields.subCategory} ${fields.productId}`);
  const batteryExcluded = hasAnyToken(
    `${fields.productId} ${fields.title} ${fields.name} ${fields.description} ${fields.family} ${fields.category} ${fields.subCategory}`,
    ["batterie", "150a protection batterie", "cable communication"]
  );
  const explicitDcProduct = productId === "coffret dc protection" || productId === "coffret-dc-protection";
  const explicitDcName = hasAnyToken(`${fields.title} ${fields.name}`, ["coffret dc", "protection dc"]);

  if (!batteryExcluded && explicitDcProduct) {
    return { type: "dc_cabinet", matched: true, score: 200, reason: "structured:productId dc cabinet" };
  }

  const panelFamily = family === "panel" || family === "panneau" || family === "module";
  const panelStructured = [family, category, subCategory].some((value) => value.includes("panel") || value.includes("module") || value.includes("panneau"));
  if (panelFamily) {
    return { type: "panel", matched: true, score: 130, reason: "structured:family panel" };
  }
  if (panelStructured) {
    return { type: "panel", matched: true, score: 100, reason: "structured:family/category panel" };
  }
  // Un coffret dont la description parle de photovoltaique ne doit pas etre pris pour un panneau.
  const cabinetDomainHint = hasAnyToken(
    `${fields.title} ${fields.name} ${fields.family} ${fields.category} ${fields.subCategory} ${fields.productId}`,
    ["coffret", "parafoudre", "sectionneur", "disjoncteur", "protection"]
  );
  if (!cabinetDomainHint && hasAnyToken(textBlob, ["panneau", "photovoltaique", "module"])) {
    return { type: "panel", matched: true, score: 50, reason: "fallback:text panel" };
  }

  const smartLoad = hasAnyToken(textBlob, ["smart load", "smartload", "auxiliary load", "load controller", "controllable load"]);
  if (smartLoad) {
    return { type: "smart_load", matched: false, score: 0, reason: "excluded:smart load" };
  }

  const inverterStructured = [family, category, subCategory].some((value) => value.includes("inverter") || value.includes("onduleur"));
  if (inverterStructured) {
    return { type: "inverter", matched: true, score: 100, reason: "structured:family/category inverter" };
  }
  if (hasAnyToken(textBlob, ["onduleur", "inverter", "deye", "hybride"])) {
    return { type: "inverter", matched: true, score: 55, reason: "fallback:text inverter" };
  }

  const isCabinetDomain = [family, category, subCategory].some((value) => value.includes("coffret") || value.includes("protection") || value.includes("cabinet"))
    || hasAnyToken(textBlob, ["coffret", "protection", "parafoudre", "sectionneur", "disjoncteur"]);
  if (!isCabinetDomain) {
    return { type: "other", matched: false, score: 0, reason: "not electrical cabinet" };
  }

  const dcStructured = !batteryExcluded && ([category, subCategory, family, productId].some((value) => value.includes("dc") || value.includes("pv_dc") || value.includes("protection_dc")) || explicitDcName);
  const acStructured = [category, subCategory, family, productId].some((value) => value.includes("ac") || value.includes("qac") || value.includes("protection_ac"));
  const batteryStructured = [category, subCategory, family, productId].some((value) => value.includes("battery") || value.includes("batterie"));

  if (batteryStructured || batteryExcluded) {
    return { type: "battery_cabinet", matched: true, score: 100, reason: "structured:category battery cabinet" };
  }
  if (dcStructured && !acStructured) {
    return { type: "dc_cabinet", matched: true, score: 95, reason: "structured:category/subcategory dc" };
  }
  if (acStructured && !dcStructured) {
    return { type: "ac_cabinet", matched: true, score: 95, reason: "structured:category/subcategory ac" };
  }

  const dcRefMatch = hasAnyWord(referenceBlob, ["dc", "pvdc", "tom7z"]) || hasAnyToken(referenceBlob, ["2+2", "1000vdc"]);
  const acRefMatch = hasAnyWord(referenceBlob, ["ac", "qac", "2p", "3p", "4p", "mono", "tri", "monophase", "triphase"]);
  if (dcRefMatch && !acRefMatch) {
    return { type: "dc_cabinet", matched: true, score: 80, reason: "reference/sku indicates dc" };
  }
  if (acRefMatch && !dcRefMatch) {
    return { type: "ac_cabinet", matched: true, score: 80, reason: "reference/sku indicates ac" };
  }

  if (hasAnyToken(textBlob, ["batterie", "battery", "150a"])) {
    return { type: "battery_cabinet", matched: true, score: 70, reason: "fallback:text battery cabinet" };
  }
  if (hasAnyToken(textBlob, ["coffret dc", "protection dc", "dc 2+2", "dc 1000", "parafoudre dc", "sectionneur dc"]) || hasAnyWord(textBlob, ["dc"])) {
    return { type: "dc_cabinet", matched: true, score: 60, reason: "fallback:text dc cabinet" };
  }
  if (hasAnyToken(textBlob, ["coffret ac", "protection ac", "monophase", "triphase"]) || hasAnyWord(textBlob, ["ac", "qac", "2p", "4p", "id"])) {
    return { type: "ac_cabinet", matched: true, score: 60, reason: "fallback:text ac cabinet" };
  }

  return { type: "cabinet_unknown", matched: false, score: 20, reason: "cabinet domain unresolved" };
}

function pickBestQuoteLineMatch(quoteItems = [], targetType = "") {
  const rows = (Array.isArray(quoteItems) ? quoteItems : []).map((item, index) => {
    const classification = classifyQuoteLine(item);
    const fields = getQuoteLineSearchFields(item);
    return {
      index,
      item,
      fields,
      classification,
      isTarget: classification.type === targetType,
      score: classification.type === targetType ? Number(classification.score || 0) : 0
    };
  });

  const matchedRows = rows
    .filter((row) => row.isTarget)
    .sort((a, b) => b.score - a.score);

  const best = matchedRows[0] || null;
  return {
    line: best?.item || null,
    reason: best?.classification?.reason || "",
    score: best?.score || 0,
    fields: best?.fields || null,
    candidates: rows
      .filter((row) => row.classification.type === targetType || row.classification.type.includes("cabinet"))
      .map((row) => ({
        targetType,
        index: row.index,
        lineType: row.classification.type,
        score: row.classification.score,
        reason: row.classification.reason,
        matched: row.classification.type === targetType,
        ...row.fields
      }))
  };
}

function findNumericByKeyRegex(source, keyRegex, depth = 0) {
  if (!source || typeof source !== "object" || depth > 5) {
    return null;
  }

  const entries = Object.entries(source);
  for (const [key, value] of entries) {
    if (keyRegex.test(String(key || ""))) {
      const numeric = toPositiveNumberOrNull(value);
      if (numeric) {
        return numeric;
      }
    }
  }

  for (const [, value] of entries) {
    if (value && typeof value === "object") {
      const nested = findNumericByKeyRegex(value, keyRegex, depth + 1);
      if (nested) {
        return nested;
      }
    }
  }

  return null;
}

function parsePanelPowerWp(line = {}, product = null) {
  const candidates = [
    line?.catalogProductMeta?.power,
    line?.power,
    product?.power,
    line?.designation,
    product?.designation,
    line?.description,
    product?.description
  ];

  for (const value of candidates) {
    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric > 0) {
      return numeric <= 100 ? Math.round(numeric * 1000) : Math.round(numeric);
    }
    const text = normalizeText(value);
    const match = text.match(/(\d{3,4})(?:\s*)(w|wc|wp)\b/);
    if (match) {
      return Number(match[1]);
    }
  }

  return 500;
}

function parseInverterMetadata(line = {}, product = null) {
  const blob = [
    line?.designation,
    line?.description,
    line?.selectedProductId,
    product?.designation,
    product?.description,
    product?.model,
    product?.internalReference,
    product?.supplierReference
  ].map((value) => normalizeText(value)).join(" ");

  const phase = detectPhaseFromTextV1(blob);

  const kwMatch = blob.match(/(\d+(?:[.,]\d+)?)\s*(kva|kw)\b/);
  const nominalPowerKw = kwMatch ? Number(String(kwMatch[1]).replace(",", ".")) : null;

  const mpptRaw =
    toPositiveNumberOrNull(line?.catalogProductMeta?.mpptCount)
    || toPositiveNumberOrNull(line?.catalogProductMeta?.mppt)
    || toPositiveNumberOrNull(line?.catalogProductMeta?.numberOfMppt)
    || toPositiveNumberOrNull(line?.catalogProductMeta?.trackerCount)
    || toPositiveNumberOrNull(product?.mpptCount)
    || toPositiveNumberOrNull(product?.mppt)
    || toPositiveNumberOrNull(product?.mppt_number)
    || toPositiveNumberOrNull(product?.numberOfMppt)
    || findNumericByKeyRegex(product?.technicalSpecifications || {}, /(mppt|tracker).*(count|number|nb|qty)|^(mppt|tracker)$/i)
    || findNumericByKeyRegex(line?.catalogProductMeta?.technicalSpecifications || {}, /(mppt|tracker).*(count|number|nb|qty)|^(mppt|tracker)$/i)
    || (() => {
      const mpptMatch = blob.match(/(\d+)\s*mppt/);
      return mpptMatch ? Number(mpptMatch[1]) : null;
    })();
  const maxDcVoltage = toPositiveNumberOrNull(product?.maxDcVoltage) || toPositiveNumberOrNull(product?.max_dc_voltage);
  const maxMpptCurrent = toPositiveNumberOrNull(product?.maxMpptCurrent) || toPositiveNumberOrNull(product?.max_mppt_current);

  return {
    phase,
    nominalPowerKw,
    mpptCount: mpptRaw,
    maxDcVoltage,
    maxMpptCurrent
  };
}

function getRoofGroupsFromLayout(layoutRoofs = []) {
  const roofs = Array.isArray(layoutRoofs) ? layoutRoofs : [];
  return roofs.map((roof, index) => {
    const roofId = String(roof?.id || roof?.roofId || `roof-${index + 1}`);
    const panels = Array.isArray(roof?.panels) ? roof.panels : [];
    const panelIds = panels
      .map((panel, panelIndex) => String(panel?.id || `${roofId}-panel-${panelIndex + 1}`))
      .filter(Boolean);
    return {
      roofId,
      label: String(roof?.name || `Toiture ${index + 1}`),
      panelCount: panelIds.length,
      panelIds
    };
  }).filter((row) => row.panelCount > 0);
}

function buildStringsFromManualInput(manualStrings = [], roofGroups = []) {
  const groups = Array.isArray(roofGroups) ? roofGroups : [];
  const source = Array.isArray(manualStrings) ? manualStrings : [];
  const warnings = [];
  const strings = [];
  const assignedPanelIds = new Set();

  const panelToRoofId = groups.reduce((acc, group) => {
    (Array.isArray(group?.panelIds) ? group.panelIds : []).forEach((panelId) => {
      const pid = String(panelId || "").trim();
      if (pid) {
        acc.set(pid, String(group?.roofId || "").trim());
      }
    });
    return acc;
  }, new Map());

  if (!groups.length) {
    warnings.push("Aucune toiture validée avec panneaux détectée depuis le calepinage.");
    return { strings, warnings, status: "invalid", assignedPanelIds };
  }

  source.forEach((entry, sourceIndex) => {
    const panelIds = [...new Set((Array.isArray(entry?.panelIds) ? entry.panelIds : []).map((value) => String(value || "").trim()).filter(Boolean))];
    if (!panelIds.length) {
      return;
    }

    const index = Number(entry?.index);
    const resolvedIndex = Number.isFinite(index) && index > 0
      ? Math.round(index)
      : (sourceIndex + 1);
    const stringId = String(entry?.id || `string-${resolvedIndex}`).trim();

    const uniquePanels = [];
    panelIds.forEach((panelId) => {
      if (assignedPanelIds.has(panelId)) {
        warnings.push(`Panneau ${panelId} présent dans plusieurs strings: première affectation conservée.`);
        return;
      }
      assignedPanelIds.add(panelId);
      uniquePanels.push(panelId);
    });

    if (!uniquePanels.length) {
      return;
    }

    const roofCountById = uniquePanels.reduce((acc, panelId) => {
      const roofId = String(panelToRoofId.get(panelId) || "").trim();
      if (!roofId) {
        return acc;
      }
      acc.set(roofId, (acc.get(roofId) || 0) + 1);
      return acc;
    }, new Map());

    const dominantRoof = Array.from(roofCountById.entries())
      .sort((a, b) => b[1] - a[1])[0];

    strings.push({
      id: stringId,
      stringId: `S${resolvedIndex}`,
      index: resolvedIndex,
      roofId: dominantRoof?.[0] || String(groups[0]?.roofId || ""),
      panelCount: uniquePanels.length,
      panelIds: uniquePanels,
      roofIds: [...roofCountById.keys()],
      mpptIndex: entry?.mpptIndex == null ? null : Number(entry.mpptIndex),
      cableSectionMm2: 4,
      status: "manual",
      panelRoofBreakdown: Array.from(roofCountById.entries()).map(([roofId, panelCount]) => ({
        roofId,
        panelCount
      }))
    });
  });

  if (!strings.length) {
    warnings.push("STRINGS : NON DÉFINIS");
    warnings.push("Affecter les panneaux aux strings depuis le calepinage.");
  }

  return {
    strings,
    warnings,
    status: strings.length > 0 ? "valid" : "invalid",
    assignedPanelIds
  };
}

function resolvePhase({ acLine = null, inverterMeta = null, electricalPhase = "" } = {}) {
  const phaseFromAc = detectPhaseFromTextV1(
    `${acLine?.catalogProductMeta?.phase || ""} ${acLine?.designation || ""} ${acLine?.description || ""}`
  );
  if (phaseFromAc) {
    return { phase: phaseFromAc, source: "DEVIS" };
  }

  if (inverterMeta?.phase === "triphase") {
    return { phase: "triphase", source: "DEVIS" };
  }
  if (inverterMeta?.phase === "monophase") {
    return { phase: "monophase", source: "DEVIS" };
  }

  const projectPhase = normalizeSearchText(electricalPhase);
  if (/(?:^| )tri/.test(projectPhase)) {
    return { phase: "triphase", source: "PROJET" };
  }
  if (/(?:^| )mono/.test(projectPhase)) {
    return { phase: "monophase", source: "PROJET" };
  }

  return { phase: "", source: "" };
}

export function buildElectricalSchemaConfigV1(input = {}) {
  const projectId = String(input?.projectId || "").trim();
  const projectReference = String(input?.projectReference || "").trim();
  const quote = input?.quote && typeof input.quote === "object" ? input.quote : {};
  const quoteItems = Array.isArray(quote?.items) ? quote.items : [];
  const catalogItems = Array.isArray(input?.catalogItems) ? input.catalogItems : [];
  // Batterie reellement retenue au projet (jamais la simulation pages 03/05).
  const projectBattery = input?.projectBattery && typeof input.projectBattery === "object" ? input.projectBattery : {};
  const roofGroups = getRoofGroupsFromLayout(input?.layoutRoofs || []);

  const panelMatch = pickBestQuoteLineMatch(quoteItems, "panel");
  const inverterMatch = pickBestQuoteLineMatch(quoteItems, "inverter");
  const dcMatch = pickBestQuoteLineMatch(quoteItems, "dc_cabinet");
  const acMatch = pickBestQuoteLineMatch(quoteItems, "ac_cabinet");
  const batteryMatch = pickBestQuoteLineMatch(quoteItems, "battery_cabinet");
  const smartLoadMatch = pickBestQuoteLineMatch(quoteItems, "smart_load");

  const panelLine = panelMatch.line;
  const inverterLine = inverterMatch.line;
  const dcCabinetLineRaw = dcMatch.line;
  const acCabinetLine = acMatch.line;
  const batteryCabinetLine = batteryMatch.line;

  const dcCabinetLine = dcCabinetLineRaw || null;
  const dcMatchReason = dcCabinetLineRaw ? dcMatch.reason : "";

  const panelProduct = findProductById(catalogItems, panelLine?.selectedProductId) || null;
  const inverterProduct = findProductById(catalogItems, inverterLine?.selectedProductId) || null;
  const dcProduct = findProductById(catalogItems, dcCabinetLine?.selectedProductId) || null;
  const acProduct = findProductById(catalogItems, acCabinetLine?.selectedProductId) || null;
  const batteryProduct = findProductById(catalogItems, batteryCabinetLine?.selectedProductId) || null;

  const panelPowerWp = parsePanelPowerWp(panelLine, panelProduct);
  const inverterMeta = parseInverterMetadata(inverterLine, inverterProduct);
  const phaseResolution = resolvePhase({
    acLine: acCabinetLine,
    inverterMeta,
    electricalPhase: input?.electricalPhase
  });

  const stringBuild = buildStringsFromManualInput(input?.electricalStrings || [], roofGroups);

  const totalPanelsLayout = roofGroups.reduce((sum, group) => sum + group.panelCount, 0);
  const totalPanelsQuote = Math.max(0, Math.round(toNumber(panelLine?.quantity, 0)));
  const totalPanelsSchema = stringBuild.strings.reduce((sum, item) => sum + item.panelCount, 0);
  const assignedPanelCount = stringBuild.assignedPanelIds instanceof Set
    ? stringBuild.assignedPanelIds.size
    : totalPanelsSchema;
  const unassignedPanelCount = Math.max(0, totalPanelsLayout - assignedPanelCount);

  const warnings = [...stringBuild.warnings];
  if (!panelLine) {
    warnings.push("Panneau devis non trouvé.");
  }
  if (!inverterLine) {
    warnings.push("Onduleur devis non trouvé.");
  }
  if (!dcCabinetLine) {
    warnings.push("Coffret DC devis non trouvé.");
  }
  if (!acCabinetLine) {
    warnings.push("Coffret AC devis non trouvé.");
  }
  if (!phaseResolution.phase) {
    warnings.push("INCOHÉRENCE MONO/TRI À VÉRIFIER.");
  }
  if (totalPanelsQuote > 0 && totalPanelsLayout > 0 && totalPanelsQuote !== totalPanelsLayout) {
    warnings.push(`Le nombre de panneaux ne correspond pas: calepinage=${totalPanelsLayout}, devis=${totalPanelsQuote}.`);
  }
  if (unassignedPanelCount > 0) {
    warnings.push(`${unassignedPanelCount} panneaux ne sont affectés à aucun string.`);
  }

  const status = (() => {
    if (!projectId || !roofGroups.length || !panelLine || !inverterLine || !acCabinetLine || !dcCabinetLine) {
      return "needs_validation";
    }
    if (!stringBuild.strings.length) {
      return "needs_validation";
    }
    if (warnings.length > 0) {
      return "needs_validation";
    }
    return "valid";
  })();

  return {
    schemaVersion: 1,
    schemaStatus: status,
    projectId,
    projectReference,
    clientName: String(input?.clientName || "").trim(),
    phaseSource: phaseResolution.source || "",
    sourceMap: {
      roofGroups: "CALEPINAGE",
      panel: "DEVIS",
      inverter: "DEVIS",
      dcCabinet: "DEVIS",
      acCabinet: "DEVIS",
      batteryCabinet: "DEVIS",
      strings: "CALEPINAGE:MANUAL_STRINGS"
    },
    panel: {
      productId: String(panelLine?.selectedProductId || panelProduct?.productId || ""),
      brand: String(panelLine?.catalogProductMeta?.brand || panelProduct?.brand || "").trim(),
      model: String(panelProduct?.designation || panelProduct?.model || panelLine?.catalogProductMeta?.designation || panelLine?.designation || "").trim(),
      powerWp: panelPowerWp,
      voc: toPositiveNumberOrNull(panelLine?.catalogProductMeta?.voc || panelProduct?.voc),
      vmp: toPositiveNumberOrNull(panelLine?.catalogProductMeta?.vmp || panelProduct?.vmp),
      isc: toPositiveNumberOrNull(panelLine?.catalogProductMeta?.isc || panelProduct?.isc),
      imp: toPositiveNumberOrNull(panelLine?.catalogProductMeta?.imp || panelProduct?.imp)
    },
    roofGroups,
    inverter: {
      productId: String(inverterLine?.selectedProductId || inverterProduct?.productId || ""),
      brand: String(inverterLine?.catalogProductMeta?.brand || inverterProduct?.brand || "").trim(),
      model: String(inverterLine?.designation || inverterProduct?.designation || inverterProduct?.model || "").trim(),
      phase: phaseResolution.phase,
      powerKw: inverterMeta.nominalPowerKw,
      mpptCount: inverterMeta.mpptCount,
      maxDcVoltage: inverterMeta.maxDcVoltage,
      maxMpptCurrent: inverterMeta.maxMpptCurrent
    },
    strings: stringBuild.strings,
    dcCabinet: {
      productId: String(dcCabinetLine?.selectedProductId || dcCabinetLine?.productId || dcProduct?.productId || ""),
      label: String(dcCabinetLine?.designation || dcProduct?.designation || "").trim(),
      configuration: inverterMeta.mpptCount ? `${inverterMeta.mpptCount}+${inverterMeta.mpptCount}` : "2+2",
      mpptCount: inverterMeta.mpptCount || null,
      cableSectionMm2: 4
    },
    acCabinet: {
      productId: String(acCabinetLine?.selectedProductId || acProduct?.productId || ""),
      label: String(acCabinetLine?.designation || acProduct?.designation || "").trim(),
      phase: phaseResolution.phase,
      breakerA: toPositiveNumberOrNull(acCabinetLine?.catalogProductMeta?.breakerA || acProduct?.breakerRatingA),
      poles: String(acCabinetLine?.catalogProductMeta?.poles || acProduct?.poles || acProduct?.breakerPoles || "").trim(),
      acCableSectionMm2: toPositiveNumberOrNull(acCabinetLine?.catalogProductMeta?.acCableSectionMm2 || acProduct?.acCableSectionMm2 || acProduct?.cableSectionMm2)
    },
    batteryCabinet: {
      enabled: Boolean(batteryCabinetLine) || projectBattery.present === true,
      productId: String(batteryCabinetLine?.selectedProductId || batteryCabinetLine?.productId || batteryProduct?.productId || ""),
      label: String(batteryCabinetLine?.designation || batteryProduct?.designation || "Coffret 150A protection batterie").trim(),
      breakerA: toPositiveNumberOrNull(batteryCabinetLine?.catalogProductMeta?.breakerA || batteryProduct?.breakerRatingA) || 150,
      dcVoltage: toPositiveNumberOrNull(batteryCabinetLine?.catalogProductMeta?.dcVoltage || batteryProduct?.maxDcVoltage) || 1000,
      cableSectionMm2: toPositiveNumberOrNull(batteryCabinetLine?.catalogProductMeta?.cableSectionMm2 || batteryProduct?.cableSectionMm2) || 50,
      hasProtection: Boolean(batteryCabinetLine) || projectBattery.hasProtection === true
    },
    batteryModule: {
      enabled: projectBattery.present === true,
      productId: String(projectBattery.productId || "").trim(),
      batteryModel: String(projectBattery.model || "").trim(),
      batteryCapacityLabel: String(projectBattery.capacityLabel || "").trim(),
      nominalVoltageLabel: String(projectBattery.nominalVoltageLabel || "").trim()
    },
    totals: {
      panelCountLayout: totalPanelsLayout,
      panelCountQuote: totalPanelsQuote,
      panelCountSchema: totalPanelsSchema,
      panelCountAssignedToStrings: assignedPanelCount,
      panelCountUnassignedToStrings: unassignedPanelCount,
      roofCount: roofGroups.length
    },
    validation: {
      status,
      warnings,
      checks: {
        panelDetected: Boolean(panelLine),
        inverterDetected: Boolean(inverterLine),
        dcCabinetDetected: Boolean(dcCabinetLine),
        acCabinetDetected: Boolean(acCabinetLine),
        batteryCabinetDetected: Boolean(batteryCabinetLine),
        mpptDetected: Boolean(inverterMeta.mpptCount),
        phaseDetected: Boolean(phaseResolution.phase),
        panelCountConsistent: !(totalPanelsQuote > 0 && totalPanelsLayout > 0 && totalPanelsQuote !== totalPanelsLayout),
        manualStringsDefined: stringBuild.strings.length > 0,
        allPanelsAssignedToStrings: unassignedPanelCount === 0
      }
    },
    quoteElectricalProductsDebug: {
      PANEL: {
        matched: Boolean(panelLine),
        matchReason: panelMatch.reason,
        productId: String(panelLine?.selectedProductId || panelProduct?.productId || ""),
        title: String(panelLine?.designation || panelProduct?.designation || panelProduct?.model || "")
      },
      INVERTER: {
        matched: Boolean(inverterLine),
        matchReason: inverterMatch.reason,
        productId: String(inverterLine?.selectedProductId || inverterProduct?.productId || ""),
        title: String(inverterLine?.designation || inverterProduct?.designation || inverterProduct?.model || "")
      },
      DC_CABINET: {
        matched: Boolean(dcCabinetLine),
        matchReason: dcMatchReason,
        productId: String(dcCabinetLine?.selectedProductId || dcCabinetLine?.productId || dcProduct?.productId || ""),
        title: String(dcCabinetLine?.designation || dcProduct?.designation || ""),
        fallbackFromBattery: false
      },
      AC_CABINET: {
        matched: Boolean(acCabinetLine),
        matchReason: acMatch.reason,
        productId: String(acCabinetLine?.selectedProductId || acProduct?.productId || ""),
        title: String(acCabinetLine?.designation || acProduct?.designation || "")
      },
      BATTERY_CABINET: {
        matched: Boolean(batteryCabinetLine),
        matchReason: batteryMatch.reason,
        productId: String(batteryCabinetLine?.selectedProductId || batteryCabinetLine?.productId || batteryProduct?.productId || ""),
        title: String(batteryCabinetLine?.designation || batteryProduct?.designation || "")
      },
      SMART_LOAD: {
        matched: Boolean(smartLoadMatch.line),
        matchReason: smartLoadMatch.reason,
        productId: String(smartLoadMatch.line?.selectedProductId || ""),
        title: String(smartLoadMatch.line?.designation || "")
      },
      candidates: {
        panel: panelMatch.candidates,
        inverter: inverterMatch.candidates,
        dc_cabinet: dcMatch.candidates,
        ac_cabinet: acMatch.candidates,
        battery_cabinet: batteryMatch.candidates,
        smart_load: smartLoadMatch.candidates
      }
    }
  };
}
