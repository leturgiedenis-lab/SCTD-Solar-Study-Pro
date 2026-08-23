import { parseQuickProjectDescription } from "../../autofill/QuickProjectParserV1.js";

function safeText(value, fallback = "") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function normalizePhoneForEdition(value) {
  const raw = safeText(value);
  if (!raw) {
    return "";
  }
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("33") && digits.length >= 11) {
    return `0${digits.slice(2)}`;
  }
  return digits || raw;
}

function mapElectricalPhaseLabel(value) {
  if (value === "single_phase") return "Monophasé";
  if (value === "three_phase") return "Triphasé";
  return "";
}

function mapBatteryLabel(value) {
  if (value === true) return "Avec batterie";
  if (value === false) return "Sans batterie";
  return "";
}

function mapRoofTypeLabel(value) {
  if (value === "tile") return "Tuile";
  if (value === "slate") return "Ardoise";
  if (value === "flat_roof") return "Toit plat";
  return "";
}

function inferLooseFirstName(rawText, analysis) {
  if (safeText(analysis?.client?.firstName)) {
    return safeText(analysis.client.firstName);
  }

  const normalized = safeText(rawText)
    .replace(/[\r\n]+/g, " ")
    .replace(/[;,|]+/g, " ")
    .trim();
  if (!normalized) {
    return "";
  }

  const firstToken = normalized.split(/\s+/).find(Boolean) || "";
  if (!/^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\-']*$/.test(firstToken)) {
    return "";
  }

  const blocked = [
    "client",
    "monsieur",
    "madame",
    "mme",
    "mr",
    "m",
    "appel",
    "rappeler",
    "rappel",
    "interesse",
    "interessé",
  ];
  if (blocked.includes(firstToken.toLowerCase())) {
    return "";
  }

  return firstToken;
}

function chooseFieldValue(currentValue, nextValue) {
  const current = safeText(currentValue);
  const next = safeText(nextValue);
  if (!next) {
    return currentValue ?? "";
  }
  if (current) {
    return currentValue;
  }
  return nextValue;
}

function chooseNumericValue(currentValue, nextValue) {
  const hasCurrent = currentValue !== null && currentValue !== undefined && String(currentValue).trim() !== "";
  const hasNext = nextValue !== null && nextValue !== undefined && String(nextValue).trim() !== "";
  if (!hasNext) {
    return currentValue ?? "";
  }
  if (hasCurrent) {
    return currentValue;
  }
  return nextValue;
}

export function buildEditionMissingInfoSummaryV1(form) {
  const checks = [
    ["prénom", form?.firstName],
    ["nom", form?.lastName],
    ["adresse", form?.address],
    ["téléphone", form?.phone],
    ["email", form?.email],
  ];

  return checks
    .filter(([, value]) => !safeText(value))
    .map(([label]) => label);
}

export function analyzeEditionRawTextV1(rawText) {
  const analysis = parseQuickProjectDescription(rawText);
  const address = analysis?.client?.address || {};
  const looseFirstName = inferLooseFirstName(rawText, analysis);
  return {
    analysis,
    parsed: {
      firstName: looseFirstName,
      lastName: analysis?.client?.lastName || "",
      phone: normalizePhoneForEdition(analysis?.client?.phone),
      email: safeText(analysis?.client?.email),
      address: safeText(address?.addressLine),
      postalCode: safeText(address?.postalCode),
      city: safeText(address?.city),
      annualConsumptionKwh: analysis?.project?.annualConsumptionKwh ?? "",
      electricalPhase: mapElectricalPhaseLabel(analysis?.project?.electricalPhase),
      batteryRequired: mapBatteryLabel(analysis?.project?.batteryRequired),
      batteryCapacityKwh: analysis?.project?.batteryCapacityKwh ?? "",
      desiredPowerKwc: analysis?.project?.pvPowerKwc ?? "",
      roofType: mapRoofTypeLabel(analysis?.roof?.coveringType),
    },
    missingInfo: buildEditionMissingInfoSummaryV1({
      firstName: looseFirstName,
      lastName: analysis?.client?.lastName,
      address: address?.addressLine,
      phone: analysis?.client?.phone,
      email: analysis?.client?.email,
    }),
    warnings: Array.isArray(analysis?.warnings) ? analysis.warnings : [],
  };
}

export function mergeEditionFormWithAnalysisV1(form, rawText, parsedBundle) {
  const nextForm = { ...(form || {}) };
  const bundle = parsedBundle || analyzeEditionRawTextV1(rawText || "");
  const parsed = bundle.parsed || {};

  nextForm.firstName = chooseFieldValue(nextForm.firstName, parsed.firstName);
  nextForm.lastName = chooseFieldValue(nextForm.lastName, parsed.lastName);
  nextForm.phone = chooseFieldValue(nextForm.phone, parsed.phone);
  nextForm.email = chooseFieldValue(nextForm.email, parsed.email);
  nextForm.address = chooseFieldValue(nextForm.address, parsed.address);
  nextForm.postalCode = chooseFieldValue(nextForm.postalCode, parsed.postalCode);
  nextForm.city = chooseFieldValue(nextForm.city, parsed.city);
  nextForm.electricalPhase = chooseFieldValue(nextForm.electricalPhase, parsed.electricalPhase);
  nextForm.batteryRequired = chooseFieldValue(nextForm.batteryRequired, parsed.batteryRequired);
  nextForm.roofType = chooseFieldValue(nextForm.roofType, parsed.roofType);
  nextForm.annualConsumptionKwh = chooseNumericValue(nextForm.annualConsumptionKwh, parsed.annualConsumptionKwh);
  nextForm.batteryCapacityKwh = chooseNumericValue(nextForm.batteryCapacityKwh, parsed.batteryCapacityKwh);
  nextForm.desiredPowerKwc = chooseNumericValue(nextForm.desiredPowerKwc, parsed.desiredPowerKwc);

  const raw = safeText(rawText);
  const existingNotes = String(nextForm.notes || "").trim();
  if (raw && !existingNotes.includes(raw)) {
    nextForm.notes = existingNotes ? `${existingNotes}\n\n${raw}` : raw;
  }

  return {
    form: nextForm,
    missingInfo: bundle.missingInfo || [],
    warnings: bundle.warnings || [],
    analysis: bundle.analysis || null,
  };
}