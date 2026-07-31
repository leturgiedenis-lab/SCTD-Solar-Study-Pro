function normalizeRawToken(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

const VALIDATED_TOKENS = new Set([
  "validated",
  "valide",
  "signed",
  "signe",
  "accepted",
  "accepte",
]);

const DRAFT_TOKENS = new Set([
  "draft",
  "brouillon",
  "brouillon_enregistre",
]);

const CANCELLED_TOKENS = new Set([
  "cancelled",
  "canceled",
  "annule",
  "deleted",
  "supprime",
  "supprime_logique",
]);

export function normalizeQuoteLifecycleStatus(status) {
  const token = normalizeRawToken(status);
  if (VALIDATED_TOKENS.has(token)) {
    return "validated";
  }
  if (DRAFT_TOKENS.has(token)) {
    return "draft";
  }
  if (CANCELLED_TOKENS.has(token)) {
    return "cancelled";
  }
  return "draft";
}

export function isQuoteVisibleInMainLists(status, includeDrafts = false) {
  const normalized = normalizeQuoteLifecycleStatus(status);
  if (normalized === "validated") {
    return true;
  }
  if (normalized === "draft" && includeDrafts === true) {
    return true;
  }
  return false;
}

export function quoteStatusLabelFromLifecycle(status) {
  const normalized = normalizeQuoteLifecycleStatus(status);
  if (normalized === "validated") {
    const token = normalizeRawToken(status);
    if (token === "signed" || token === "signe") {
      return "Signe";
    }
    if (token === "accepted" || token === "accepte") {
      return "Accepte";
    }
    return "Valide";
  }
  if (normalized === "cancelled") {
    return "Annule";
  }
  return "Brouillon";
}
