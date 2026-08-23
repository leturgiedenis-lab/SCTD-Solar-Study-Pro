function isEmptyValue(value) {
  if (value === null || value === undefined) {
    return true;
  }

  if (typeof value === "string") {
    return value.trim() === "";
  }

  if (Array.isArray(value)) {
    return value.length === 0;
  }

  if (typeof value === "object") {
    return Object.keys(value).length === 0;
  }

  return false;
}

function mergePreservingExisting(existingValue, incomingValue) {
  if (isEmptyValue(existingValue)) {
    return incomingValue;
  }

  if (isEmptyValue(incomingValue)) {
    return existingValue;
  }

  if (
    Array.isArray(existingValue)
    && Array.isArray(incomingValue)
    && existingValue.length > 0
    && incomingValue.length === 0
  ) {
    return existingValue;
  }

  if (
    Array.isArray(existingValue)
    && existingValue.length > 0
    && !(Array.isArray(incomingValue))
  ) {
    return existingValue;
  }

  if (
    typeof existingValue === "object"
    && existingValue !== null
    && !Array.isArray(existingValue)
    && typeof incomingValue === "object"
    && incomingValue !== null
    && !Array.isArray(incomingValue)
  ) {
    const merged = { ...existingValue };
    for (const [key, value] of Object.entries(incomingValue)) {
      if (Object.prototype.hasOwnProperty.call(merged, key)) {
        merged[key] = mergePreservingExisting(merged[key], value);
      } else {
        merged[key] = value;
      }
    }
    return merged;
  }

  return existingValue;
}

export function mergeHydratedProjectState(previousState = {}, backendPayload = {}, options = {}) {
  const targetProjectId = String(options.targetProjectId || backendPayload?.projectId || "").trim();
  const backendState = backendPayload?.state && typeof backendPayload.state === "object" ? backendPayload.state : {};

  const next = {
    ...previousState,
    project: mergePreservingExisting(previousState?.project || {}, backendState?.project || {}),
    client: mergePreservingExisting(previousState?.client || {}, backendState?.client || {}),
    layoutState: mergePreservingExisting(previousState?.layoutState || {}, backendState?.layout || backendState?.layoutState || {}),
    quote: mergePreservingExisting(previousState?.quote || {}, backendState?.quotation || backendState?.quote || {}),
    crmPersistence: mergePreservingExisting(previousState?.crmPersistence || {}, backendPayload?.crmPersistence || backendState?.crm || {}),
  };

  const backendProjectId = String(backendPayload?.projectId || backendState?.crm?.projectId || "").trim();
  if (targetProjectId && !isEmptyValue(next.project?.id)) {
    next.project.id = String(next.project.id).trim() || targetProjectId;
  } else if (backendProjectId) {
    next.project = { ...(next.project || {}), id: backendProjectId };
  }

  if (targetProjectId && (!next.project?.reference || !String(next.project.reference).trim())) {
    next.project.reference = targetProjectId;
  }

  if (backendState?.crm?.projectId && (!next.crmPersistence?.projectId || !String(next.crmPersistence.projectId).trim())) {
    next.crmPersistence.projectId = backendState.crm.projectId;
  }

  if (backendState?.crm?.clientId && (!next.crmPersistence?.clientId || !String(next.crmPersistence.clientId).trim())) {
    next.crmPersistence.clientId = backendState.crm.clientId;
  }

  if (backendState?.quotation?.activeQuoteId && (!next.crmPersistence?.quoteId || !String(next.crmPersistence.quoteId).trim())) {
    next.crmPersistence.quoteId = backendState.quotation.activeQuoteId;
  }

  if (Array.isArray(next.layoutState?.roofs) && next.layoutState.roofs.length > 0) {
    next.layoutState.roofs = next.layoutState.roofs;
  } else if (Array.isArray(backendState?.layout?.roofs)) {
    next.layoutState.roofs = backendState.layout.roofs;
  }

  if (Array.isArray(next.layoutState?.panels) && next.layoutState.panels.length > 0) {
    next.layoutState.panels = next.layoutState.panels;
  } else if (Array.isArray(backendState?.layout?.panels)) {
    next.layoutState.panels = backendState.layout.panels;
  }

  if (Array.isArray(next.quote?.items) && next.quote.items.length > 0) {
    next.quote = { ...next.quote };
  } else if (Array.isArray(backendState?.quotation?.items)) {
    next.quote.items = backendState.quotation.items;
  }

  return next;
}
