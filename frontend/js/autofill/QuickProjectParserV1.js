import { QUICK_PROJECT_PARSER_CONFIG_V1 } from "./QuickProjectParserConfigV1.js?cb=20260813-render-prefill-roof-phase-v1";

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function normalizeSpaces(value) {
  return String(value || "")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractEmail(text) {
  const match = String(text || "").match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return match ? match[0].trim() : null;
}

function extractPhone(text) {
  const match = String(text || "").match(/(?:\+33\s?[1-9]|0[1-9])(?:[ .-]?\d{2}){4}/);
  return match ? match[0].trim() : null;
}

function toSegments(rawText) {
  return String(rawText || "")
    .split(/\r?\n/)
    .flatMap((line) => String(line).split(/[;,|]/))
    .map(normalizeSpaces)
    .filter(Boolean);
}

function toLines(rawText) {
  return String(rawText || "")
    .split(/\r?\n/)
    .map(normalizeSpaces)
    .filter(Boolean);
}

function parseNumberLoose(raw) {
  const cleaned = String(raw || "")
    .replace(/\s/g, "")
    .replace(/,/g, ".");
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

function withWordBoundaryRegex(keyword) {
  const escaped = normalizeText(keyword).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}(?=$|[^a-z0-9])`, "i");
}

function hasKeyword(normalizedText, keyword) {
  return withWordBoundaryRegex(keyword).test(normalizedText);
}

function stripLeadingCivility(rawValue) {
  let value = normalizeSpaces(rawValue);
  const tokens = QUICK_PROJECT_PARSER_CONFIG_V1.ignoredCivilityPrefixes || [];
  let changed = true;
  while (changed && value) {
    changed = false;
    for (const token of tokens) {
      const regex = new RegExp(`^${token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+`, "i");
      if (regex.test(value)) {
        value = normalizeSpaces(value.replace(regex, ""));
        changed = true;
        break;
      }
    }
  }
  return value;
}

function inferName(segments, normalizedText) {
  const blocked = /(projet|consommation|kwh|kwc|batterie|stockage|toiture|tuile|ardoise|mono|tri|phase|adresse|rue|avenue|boulevard|chemin|impasse|allee|route|place|quai)/i;
  const candidates = segments
    .map((segment) => stripLeadingCivility(segment))
    .filter((segment) => segment && !/@/.test(segment) && !/\d/.test(segment) && !blocked.test(segment));

  const first = candidates.find((segment) => segment.split(/\s+/).length >= 2) || "";
  if (!first) {
    return { firstName: null, lastName: null, confidence: null };
  }

  const parts = first.split(/\s+/).filter(Boolean);
  if (parts.length < 2) {
    return { firstName: null, lastName: null, confidence: null };
  }

  const firstTokenLooksLast = /^[A-ZÀ-Ý\-']+$/.test(parts[0]) && !/^[A-ZÀ-Ý\-']+$/.test(parts[1]);
  const firstName = firstTokenLooksLast ? parts[1] : parts[0];
  const lastName = firstTokenLooksLast
    ? [parts[0], ...parts.slice(2)].join(" ")
    : parts.slice(1).join(" ");

  const hasStrongPrefix = /\b(monsieur|madame|mme|mlle|mr|m\.)\b/i.test(normalizedText);
  const straightforwardTwoPartName = parts.length === 2
    && /^[A-Za-zÀ-ÿ\-']+$/.test(firstName)
    && /^[A-Za-zÀ-ÿ\-']+$/.test(lastName);

  const confidence = hasStrongPrefix || firstTokenLooksLast || straightforwardTwoPartName
    ? QUICK_PROJECT_PARSER_CONFIG_V1.confidence.certain
    : QUICK_PROJECT_PARSER_CONFIG_V1.confidence.probable;

  return {
    firstName: normalizeSpaces(firstName) || null,
    lastName: normalizeSpaces(lastName) || null,
    confidence
  };
}

function toCityLabel(value) {
  return String(value || "")
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part
      .split("-")
      .map((chunk) => chunk ? (chunk.charAt(0).toUpperCase() + chunk.slice(1).toLowerCase()) : "")
      .join("-"))
    .join(" ");
}

function toAddressFragments(lines, segments) {
  const merged = [...lines, ...segments]
    .flatMap((item) => String(item || "").split(/[;,|]/))
    .map(normalizeSpaces)
    .filter(Boolean);
  return Array.from(new Set(merged));
}

function normalizeTokenForCompare(token) {
  return normalizeText(String(token || "")).replace(/[^a-z0-9]/g, "");
}

function isProjectKeywordToken(tokens, index) {
  const single = normalizeTokenForCompare(tokens[index] || "");
  if (!single) {
    return false;
  }

  const projectVocabulary = QUICK_PROJECT_PARSER_CONFIG_V1.projectVocabulary || [];
  const normalizedSingles = new Set(
    projectVocabulary
      .map((item) => normalizeText(item).replace(/[^a-z0-9 ]/g, ""))
      .filter((item) => item && !item.includes(" "))
  );
  const normalizedBigrams = new Set(
    projectVocabulary
      .map((item) => normalizeText(item).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim())
      .filter((item) => item.includes(" "))
  );

  if (single.startsWith("kwh") || single.startsWith("kwc") || single === "kw") {
    return true;
  }

  if (normalizedSingles.has(single)) {
    return true;
  }

  const next = normalizeTokenForCompare(tokens[index + 1] || "");
  const bigram = `${single} ${next}`.trim();
  return Boolean(next && normalizedBigrams.has(bigram));
}

function trimCityAtProjectVocabulary(rawCityValue) {
  const tokens = normalizeSpaces(rawCityValue)
    .split(/\s+/)
    .map((token) => token.replace(/^[,.;:]+|[,.;:]+$/g, ""))
    .filter(Boolean);

  const collected = [];
  for (let index = 0; index < tokens.length; index += 1) {
    if (isProjectKeywordToken(tokens, index)) {
      break;
    }
    if (/^\d+$/.test(tokens[index]) && collected.length > 0) {
      break;
    }
    collected.push(tokens[index]);
  }

  const clean = collected.join(" ").replace(/[^A-Za-zÀ-ÿ\-\s']/g, " ").replace(/\s+/g, " ").trim();
  return clean ? toCityLabel(clean) : null;
}

function extractStreetFromFragment(fragment) {
  const streetKeywords = QUICK_PROJECT_PARSER_CONFIG_V1.addressVocabulary?.streetKeywords || [];
  const streetRegex = new RegExp(`\\b(${streetKeywords.map((item) => normalizeText(item).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`, "i");

  const tokens = normalizeSpaces(fragment)
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/ig, " ")
    .replace(/(?:\+33\s?[1-9]|0[1-9])(?:[ .-]?\d{2}){4}/g, " ")
    .split(/\s+/)
    .map((token) => token.replace(/^[,.;:]+|[,.;:]+$/g, ""))
    .filter(Boolean);

  const firstNumberIndex = tokens.findIndex((token) => /^\d+[A-Za-z]?$/.test(token) || /^\d+$/.test(token));
  if (firstNumberIndex < 0) {
    return null;
  }

  const collected = [];
  for (let index = firstNumberIndex; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (index > firstNumberIndex && isProjectKeywordToken(tokens, index)) {
      break;
    }
    if (index > firstNumberIndex && /^\d{5}$/.test(token)) {
      break;
    }
    collected.push(token);
  }

  const candidate = normalizeSpaces(collected.join(" "));
  if (!candidate || !streetRegex.test(normalizeText(candidate))) {
    return null;
  }

  const numberMatch = candidate.match(/^(\d+\s*(?:bis|ter|quater|[A-Za-z])?)\s+(.+)$/i);
  if (!numberMatch) {
    return null;
  }

  return {
    streetNumber: normalizeSpaces(numberMatch[1]) || null,
    streetName: normalizeSpaces(numberMatch[2]) || null
  };
}

function parseAddress(lines, segments) {
  const result = {
    streetNumber: null,
    streetName: null,
    addressLine: null,
    postalCode: null,
    city: null
  };

  const fragments = toAddressFragments(lines, segments);

  for (const fragment of fragments) {
    const street = extractStreetFromFragment(fragment);
    if (street?.streetNumber && street?.streetName) {
      result.streetNumber = street.streetNumber;
      result.streetName = street.streetName;
      result.addressLine = `${street.streetNumber} ${street.streetName}`;
      break;
    }
  }

  for (let index = 0; index < fragments.length; index += 1) {
    const fragment = fragments[index];
    const postcodeMatch = fragment.match(/\b(\d{5})\b/);
    if (!postcodeMatch) {
      continue;
    }

    result.postalCode = postcodeMatch[1].trim();

    const afterPostcode = normalizeSpaces(fragment.replace(new RegExp(`^.*?${postcodeMatch[1]}\\s*`), ""));
    let cityCandidate = afterPostcode;
    if (!cityCandidate && fragments[index + 1]) {
      cityCandidate = fragments[index + 1];
    }

    const city = trimCityAtProjectVocabulary(cityCandidate);
    result.city = city || null;
    break;
  }

  return result;
}

function extractElectricalPhase(normalizedText) {
  for (const entry of QUICK_PROJECT_PARSER_CONFIG_V1.electricalPhase || []) {
    if ((entry.keywords || []).some((keyword) => hasKeyword(normalizedText, keyword))) {
      return entry.value;
    }
  }
  return null;
}

function extractBuildingType(normalizedText) {
  for (const entry of QUICK_PROJECT_PARSER_CONFIG_V1.buildingType || []) {
    if ((entry.keywords || []).some((keyword) => hasKeyword(normalizedText, keyword))) {
      return entry.value;
    }
  }
  return null;
}

function extractBatteryInfo(normalizedText, warnings) {
  const negative = (QUICK_PROJECT_PARSER_CONFIG_V1.battery?.negativeKeywords || [])
    .some((keyword) => hasKeyword(normalizedText, keyword));
  const positive = (QUICK_PROJECT_PARSER_CONFIG_V1.battery?.positiveKeywords || [])
    .some((keyword) => hasKeyword(normalizedText, keyword));
  const mention = (QUICK_PROJECT_PARSER_CONFIG_V1.battery?.mentionKeywords || [])
    .some((keyword) => hasKeyword(normalizedText, keyword));

  const capacityMatch = normalizedText.match(/(?:batterie|stockage)[^\d]{0,24}(\d+(?:[.,]\d+)?)\s*kwh\b|\b(\d+(?:[.,]\d+)?)\s*kwh\b[^\n]{0,24}(?:batterie|stockage)/i);
  const capacityRaw = capacityMatch ? (capacityMatch[1] || capacityMatch[2]) : null;
  const capacityValue = capacityRaw ? parseNumberLoose(capacityRaw) : null;
  const batteryCapacityKwh = Number.isFinite(capacityValue) ? Number(capacityValue.toFixed(2)) : null;

  if (negative) {
    if (batteryCapacityKwh != null || positive) {
      warnings.push("Information contradictoire batterie: negation prioritaire, verifiez la valeur.");
    }
    return {
      batteryRequired: false,
      batteryCapacityKwh
    };
  }

  if (batteryCapacityKwh != null) {
    return {
      batteryRequired: true,
      batteryCapacityKwh
    };
  }

  if (positive) {
    return {
      batteryRequired: true,
      batteryCapacityKwh: null
    };
  }

  if (mention) {
    warnings.push("Batterie a confirmer.");
  }

  return {
    batteryRequired: null,
    batteryCapacityKwh: null
  };
}

function extractPvPowerKwc(normalizedText) {
  const kwcMatch = normalizedText.match(/\b(\d+(?:[.,]\d+)?)\s*(?:kwc|kw crete|kilowatts?\s*crete|kilowatt-?crete)\b/i);
  if (kwcMatch) {
    const value = parseNumberLoose(kwcMatch[1]);
    return Number.isFinite(value) ? Number(value.toFixed(2)) : null;
  }

  const wcMatch = normalizedText.match(/\b(\d+(?:[.,]\d+)?)\s*wc\b/i);
  if (wcMatch) {
    const value = parseNumberLoose(wcMatch[1]);
    if (!Number.isFinite(value)) {
      return null;
    }
    return Number((value / 1000).toFixed(2));
  }

  return null;
}

function extractAnnualConsumptionKwh(normalizedText) {
  const directUnit = normalizedText.match(/\b(\d{1,3}(?:[ .]\d{3})+|\d+(?:[.,]\d+)?)\s*(kwh\/an|kwh|mwh\/an|mwh)\b/i);
  if (directUnit) {
    const value = parseNumberLoose(String(directUnit[1]).replace(/ /g, ""));
    if (!Number.isFinite(value)) {
      return null;
    }
    const unit = String(directUnit[2] || "").toLowerCase();
    return unit.startsWith("mwh")
      ? Math.round(value * 1000)
      : Math.round(value);
  }

  const consumptionWithLabel = normalizedText.match(/consommation(?:\s+annuelle)?[^\d]{0,20}(\d{1,3}(?:[ .]\d{3})+|\d+(?:[.,]\d+)?)/i);
  if (consumptionWithLabel) {
    const value = parseNumberLoose(String(consumptionWithLabel[1]).replace(/ /g, ""));
    return Number.isFinite(value) ? Math.round(value) : null;
  }

  const shortPattern = normalizedText.match(/\b(\d{1,3}(?:[ .]\d{3})+|\d+)\s+de\s+consommation\b/i);
  if (shortPattern) {
    const value = parseNumberLoose(String(shortPattern[1]).replace(/ /g, ""));
    return Number.isFinite(value) ? Math.round(value) : null;
  }

  return null;
}

function extractRoof(normalizedText) {
  let best = null;
  for (const entry of QUICK_PROJECT_PARSER_CONFIG_V1.roof || []) {
    for (const keyword of entry.keywords || []) {
      if (!hasKeyword(normalizedText, keyword)) {
        continue;
      }
      const score = normalizeText(keyword).length;
      if (!best || score > best.score) {
        best = {
          coveringType: entry.coveringType,
          coveringSubtype: entry.coveringSubtype,
          score
        };
      }
    }
  }

  return {
    coveringType: best?.coveringType || null,
    coveringSubtype: best?.coveringSubtype || null
  };
}

function setConfidence(confidence, path, value, certainty = false) {
  if (value == null || value === "") {
    return;
  }
  confidence[path] = certainty
    ? QUICK_PROJECT_PARSER_CONFIG_V1.confidence.certain
    : QUICK_PROJECT_PARSER_CONFIG_V1.confidence.probable;
}

export function parseQuickProjectDescription(rawText) {
  const text = String(rawText || "");
  const normalizedText = normalizeText(text);
  const lines = toLines(text);
  const segments = toSegments(text);
  const warnings = [];

  const inferredName = inferName(segments, normalizedText);
  const address = parseAddress(lines, segments);
  const electricalPhase = extractElectricalPhase(normalizedText);
  const buildingType = extractBuildingType(normalizedText);
  const battery = extractBatteryInfo(normalizedText, warnings);
  const pvPowerKwc = extractPvPowerKwc(normalizedText);
  const annualConsumptionKwh = extractAnnualConsumptionKwh(normalizedText);
  const roof = extractRoof(normalizedText);

  if (!address.addressLine) {
    warnings.push("Adresse non reconnue: numero + rue attendus sur la meme ligne.");
  }
  if (!address.postalCode || !address.city) {
    warnings.push("Code postal/ville non reconnus: ligne de type '75000 Ville' attendue.");
  }
  if (!electricalPhase) {
    warnings.push("Phase electrique non reconnue (monophase/triphase). ");
  }
  if (!pvPowerKwc) {
    warnings.push("Puissance projet non reconnue (ex: 6 kWc).");
  }
  if (!roof.coveringType) {
    warnings.push("Type de toiture non reconnu (ex: tuile, ardoise).");
  }

  const result = {
    client: {
      firstName: inferredName.firstName,
      lastName: inferredName.lastName,
      phone: extractPhone(text),
      email: extractEmail(text),
      address
    },
    project: {
      pvPowerKwc,
      annualConsumptionKwh,
      batteryRequired: battery.batteryRequired,
      batteryCapacityKwh: battery.batteryCapacityKwh,
      electricalPhase,
      buildingType
    },
    roof: {
      coveringType: roof.coveringType,
      coveringSubtype: roof.coveringSubtype
    },
    confidence: {},
    warnings
  };

  setConfidence(result.confidence, "client.firstName", result.client.firstName, inferredName.confidence === QUICK_PROJECT_PARSER_CONFIG_V1.confidence.certain);
  setConfidence(result.confidence, "client.lastName", result.client.lastName, inferredName.confidence === QUICK_PROJECT_PARSER_CONFIG_V1.confidence.certain);
  setConfidence(result.confidence, "client.phone", result.client.phone, true);
  setConfidence(result.confidence, "client.email", result.client.email, true);
  setConfidence(result.confidence, "client.address.addressLine", result.client.address.addressLine, true);
  setConfidence(result.confidence, "client.address.postalCode", result.client.address.postalCode, true);
  setConfidence(result.confidence, "client.address.city", result.client.address.city, result.client.address.postalCode != null);
  setConfidence(result.confidence, "project.pvPowerKwc", result.project.pvPowerKwc, true);
  setConfidence(result.confidence, "project.annualConsumptionKwh", result.project.annualConsumptionKwh, true);
  setConfidence(result.confidence, "project.batteryRequired", result.project.batteryRequired, true);
  setConfidence(result.confidence, "project.batteryCapacityKwh", result.project.batteryCapacityKwh, true);
  setConfidence(result.confidence, "project.electricalPhase", result.project.electricalPhase, true);
  setConfidence(result.confidence, "project.buildingType", result.project.buildingType, true);
  setConfidence(result.confidence, "roof.coveringType", result.roof.coveringType, true);
  setConfidence(result.confidence, "roof.coveringSubtype", result.roof.coveringSubtype, true);

  return result;
}

export { QUICK_PROJECT_PARSER_CONFIG_V1 };
