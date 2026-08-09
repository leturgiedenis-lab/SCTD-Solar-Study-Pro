function buildHeaders() {
  return {
    "Content-Type": "application/json",
    "X-SCTD-User-Id": "local-user",
    "X-SCTD-Permissions": [
      "crm.clients.read",
      "crm.clients.update",
      "supplier.wattuneed.read"
    ].join(",")
  };
}

async function parseResponse(response) {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = payload?.detail || `HTTP ${response.status}`;
    throw new Error(String(detail));
  }
  return payload;
}

export async function fetchDigitalTwinV1(projectId, { rebuild = false } = {}) {
  const response = await fetch(`/api/extensions/single-line-v2/projects/${encodeURIComponent(projectId)}/digital-twin?rebuild=${rebuild ? "true" : "false"}`, {
    method: "GET",
    headers: buildHeaders()
  });
  return parseResponse(response);
}

export async function fetchDigitalTwinDeliverablesIntegrationV1(projectId, { rebuild = false, actor = "system" } = {}) {
  const query = new URLSearchParams({
    rebuild: rebuild ? "true" : "false",
    actor: String(actor || "system")
  });
  const response = await fetch(`/api/extensions/single-line-v2/projects/${encodeURIComponent(projectId)}/deliverables-integration?${query.toString()}`, {
    method: "GET",
    headers: buildHeaders()
  });
  return parseResponse(response);
}

export async function fetchEquipmentDetailsV1(projectId, equipmentId) {
  const response = await fetch(`/api/extensions/single-line-v2/projects/${encodeURIComponent(projectId)}/equipment/${encodeURIComponent(equipmentId)}`, {
    method: "GET",
    headers: buildHeaders()
  });
  return parseResponse(response);
}

export async function askDigitalTwinWhyV1(projectId, equipmentId, question) {
  const response = await fetch(`/api/extensions/single-line-v2/projects/${encodeURIComponent(projectId)}/ai/explain`, {
    method: "POST",
    headers: buildHeaders(),
    body: JSON.stringify({
      actor: "local-user",
      equipmentId,
      question
    })
  });
  return parseResponse(response);
}

export async function patchDigitalTwinOverridesV1(projectId, overrides) {
  const response = await fetch(`/api/extensions/single-line-v2/projects/${encodeURIComponent(projectId)}/overrides`, {
    method: "PATCH",
    headers: buildHeaders(),
    body: JSON.stringify({
      actor: "local-user",
      overrides: overrides || {}
    })
  });
  return parseResponse(response);
}
