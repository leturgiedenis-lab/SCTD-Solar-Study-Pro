const state = {
  rows: [],
  allowedStatuses: [],
  allowedSources: [],
  index: 0,
};

const acceptedStatuses = new Set(["Validé conforme", "Correction technique approuvée", "Valide conforme", "Correction technique approuvee"]);
const waitingStatuses = new Set(["En attente fiche technique", "En attente fournisseur", "En attente visite chantier"]);
const criticalHints = ["strings", "mppt", "tension_dc", "courant_dc", "protection", "section", "cable", "batterie", "backup", "terre"];

const el = {
  progress: document.getElementById("progress"),
  casePanel: document.getElementById("casePanel"),
  caseCounter: document.getElementById("caseCounter"),
  dossierTitle: document.getElementById("dossierTitle"),
  client: document.getElementById("client"),
  dossier: document.getElementById("dossier"),
  component: document.getElementById("component"),
  field: document.getElementById("field"),
  graphValue: document.getElementById("graphValue"),
  quoteValue: document.getElementById("quoteValue"),
  wattuneedValue: document.getElementById("wattuneedValue"),
  ruleConcerned: document.getElementById("ruleConcerned"),
  expectedDocument: document.getElementById("expectedDocument"),
  retainedSource: document.getElementById("retainedSource"),
  validatedValue: document.getElementById("validatedValue"),
  justification: document.getElementById("justification"),
  referenceDocument: document.getElementById("referenceDocument"),
  validatorName: document.getElementById("validatorName"),
  validationDate: document.getElementById("validationDate"),
  finalStatus: document.getElementById("finalStatus"),
  propagationConfirmed: document.getElementById("propagationConfirmed"),
  prevBtn: document.getElementById("prevBtn"),
  nextBtn: document.getElementById("nextBtn"),
  saveDraftBtn: document.getElementById("saveDraftBtn"),
  validateCaseBtn: document.getElementById("validateCaseBtn"),
  openQuoteBtn: document.getElementById("openQuoteBtn"),
  openWattuneedBtn: document.getElementById("openWattuneedBtn"),
  openSchemaBtn: document.getElementById("openSchemaBtn"),
  openClientFolderBtn: document.getElementById("openClientFolderBtn"),
  errorBox: document.getElementById("errorBox"),
  successBox: document.getElementById("successBox"),
  finalSection: document.getElementById("finalSection"),
  finalSummary: document.getElementById("finalSummary"),
  finalConfirm: document.getElementById("finalConfirm"),
  runFinalBtn: document.getElementById("runFinalBtn"),
  executionResult: document.getElementById("executionResult"),
};

function asDisplay(value) {
  if (value === null || value === undefined || value === "") {
    return "-";
  }
  return String(value);
}

function normalizeStatus(status) {
  const lowered = String(status || "").trim().toLowerCase();
  if (lowered === "valide conforme") return "Validé conforme";
  if (lowered === "correction technique approuvee") return "Correction technique approuvée";
  return String(status || "").trim();
}

function isCriticalCase(row) {
  const merged = `${row.field || ""} ${row.component || ""}`.toLowerCase();
  return criticalHints.some((hint) => merged.includes(hint));
}

function toEditablePayload() {
  return {
    retainedSource: el.retainedSource.value,
    validatedValue: el.validatedValue.value === "" ? null : el.validatedValue.value,
    justification: el.justification.value.trim(),
    referenceDocument: el.referenceDocument.value.trim(),
    validatorName: el.validatorName.value.trim(),
    validationDate: el.validationDate.value,
    finalStatus: el.finalStatus.value,
    propagationConfirmed: el.propagationConfirmed.checked,
  };
}

function applyFormToStateRow() {
  const row = state.rows[state.index];
  Object.assign(row, toEditablePayload());
}

function progressFromRows() {
  let accepted = 0;
  let waiting = 0;
  let maintained = 0;
  for (const row of state.rows) {
    const status = normalizeStatus(row.finalStatus);
    if (acceptedStatuses.has(status)) accepted += 1;
    else if (waitingStatuses.has(status)) waiting += 1;
    else if (status === "Bloquant maintenu") maintained += 1;
  }
  return { accepted, waiting, maintained, total: state.rows.length };
}

function renderProgress() {
  const p = progressFromRows();
  el.progress.textContent = `${p.accepted}/${p.total} valides | ${p.waiting} en attente | ${p.maintained} bloquants maintenus`;
}

function fillSelect(selectEl, values, withEmpty) {
  selectEl.innerHTML = "";
  if (withEmpty) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "--";
    selectEl.appendChild(opt);
  }
  for (const value of values) {
    const opt = document.createElement("option");
    opt.value = value;
    opt.textContent = value;
    selectEl.appendChild(opt);
  }
}

function showMessage(type, text) {
  el.errorBox.classList.add("hidden");
  el.successBox.classList.add("hidden");
  if (!text) return;
  if (type === "error") {
    el.errorBox.textContent = text;
    el.errorBox.classList.remove("hidden");
  } else {
    el.successBox.textContent = text;
    el.successBox.classList.remove("hidden");
  }
}

function rowLinks(row) {
  const dossier = encodeURIComponent(row.dossierReference || "");
  return {
    quote: `/?v=CRMFOCUS&focus=devis&dossier=${dossier}`,
    wattuneed: `/?v=CRMFOCUS&focus=wattuneed&dossier=${dossier}`,
    schema: `/?v=CRMFOCUS&focus=schema&dossier=${dossier}`,
    clientFolder: `/?v=CRMFOCUS&focus=client-folder&dossier=${dossier}`,
  };
}

function renderCurrentCase() {
  const row = state.rows[state.index];
  if (!row) {
    el.casePanel.classList.add("hidden");
    return;
  }

  el.casePanel.classList.remove("hidden");
  el.caseCounter.textContent = `Cas ${state.index + 1}/${state.rows.length}`;
  el.dossierTitle.textContent = `Dossier ${row.dossierReference || "-"}`;
  el.client.textContent = asDisplay(row.client);
  el.dossier.textContent = asDisplay(row.dossierReference);
  el.component.textContent = asDisplay(row.component);
  el.field.textContent = asDisplay(row.field);
  el.graphValue.textContent = asDisplay(row.sourceSnapshot?.graphValue);
  el.quoteValue.textContent = asDisplay(row.sourceSnapshot?.quoteValue);
  el.wattuneedValue.textContent = asDisplay(row.sourceSnapshot?.wattuneedValue);
  el.ruleConcerned.textContent = asDisplay(row.ruleConcerned);
  el.expectedDocument.textContent = asDisplay(row.expectedDocument);

  el.retainedSource.value = row.retainedSource || "";
  el.validatedValue.value = row.validatedValue === null || row.validatedValue === undefined ? "" : String(row.validatedValue);
  el.justification.value = row.justification || "";
  el.referenceDocument.value = row.referenceDocument || "";
  el.validatorName.value = row.validatorName || "";
  el.validationDate.value = row.validationDate || "";
  el.finalStatus.value = row.finalStatus || "";
  el.propagationConfirmed.checked = row.propagationConfirmed === true;

  el.prevBtn.disabled = state.index <= 0;
  el.nextBtn.disabled = state.index >= state.rows.length - 1;
  showMessage("", "");

  const links = rowLinks(row);
  el.openQuoteBtn.onclick = () => window.open(links.quote, "_blank", "noopener");
  el.openWattuneedBtn.onclick = () => window.open(links.wattuneed, "_blank", "noopener");
  el.openSchemaBtn.onclick = () => window.open(links.schema, "_blank", "noopener");
  el.openClientFolderBtn.onclick = () => window.open(links.clientFolder, "_blank", "noopener");

  renderProgress();
  renderFinalSection();
}

function caseIsFullyFilled(row) {
  if (!row) return false;
  const status = String(row.finalStatus || "").trim();
  if (!status) return false;
  if (!String(row.retainedSource || "").trim()) return false;
  if (!String(row.justification || "").trim()) return false;
  if (!String(row.referenceDocument || "").trim()) return false;
  if (!String(row.validatorName || "").trim()) return false;
  if (!String(row.validationDate || "").trim()) return false;
  if (acceptedStatuses.has(normalizeStatus(status)) && (row.validatedValue === null || row.validatedValue === "")) {
    return false;
  }
  return true;
}

function allCasesFilled() {
  return state.rows.length === 12 && state.rows.every(caseIsFullyFilled);
}

function renderFinalSection() {
  if (!allCasesFilled()) {
    el.finalSection.classList.add("hidden");
    return;
  }

  el.finalSection.classList.remove("hidden");
  const rows = state.rows
    .map(
      (row, idx) =>
        `<tr><td>${idx + 1}</td><td>${row.dossierReference || "-"}</td><td>${row.field || "-"}</td><td>${row.finalStatus || "-"}</td><td>${row.validatorName || "-"}</td></tr>`,
    )
    .join("");

  el.finalSummary.innerHTML = `
    <table class="summary-table">
      <thead><tr><th>#</th><th>Dossier</th><th>Champ</th><th>Statut</th><th>Validateur</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  `;

  el.runFinalBtn.disabled = !el.finalConfirm.checked;
}

async function apiGetPayload() {
  const response = await fetch("/api/tools/human-validation/v1/payload");
  if (!response.ok) throw new Error(`Chargement impossible (${response.status})`);
  return response.json();
}

async function apiPost(url, payload) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload || {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = data?.detail ? JSON.stringify(data.detail) : `Erreur ${response.status}`;
    throw new Error(detail);
  }
  return data;
}

function localCaseValidation(row) {
  const errors = [];
  const status = normalizeStatus(row.finalStatus);
  if (!row.retainedSource) errors.push("source retenue obligatoire");
  if (!row.justification) errors.push("justification obligatoire");
  if (!row.referenceDocument) errors.push("document de reference obligatoire");
  if (!row.validatorName) errors.push("nom du validateur obligatoire");
  if (!row.validationDate) errors.push("date de validation obligatoire");
  if (!row.finalStatus) errors.push("statut final obligatoire");
  if (acceptedStatuses.has(status) && (row.validatedValue === null || row.validatedValue === "")) {
    errors.push("valeur validee obligatoire pour un statut approuve");
  }
  if (isCriticalCase(row) && !row.referenceDocument) {
    errors.push("champ critique: document obligatoire");
  }
  return errors;
}

async function init() {
  try {
    const payload = await apiGetPayload();
    state.rows = Array.isArray(payload.rows) ? payload.rows : [];
    state.allowedStatuses = payload.allowedStatuses || [];
    state.allowedSources = payload.allowedSources || [];

    fillSelect(el.retainedSource, state.allowedSources, true);
    fillSelect(el.finalStatus, state.allowedStatuses, true);

    if (!state.rows.length) {
      showMessage("error", "Aucun cas charge depuis human_validation_inputs_v1.json");
      return;
    }

    renderCurrentCase();
  } catch (error) {
    showMessage("error", `Erreur initialisation: ${error.message}`);
  }
}

el.prevBtn.addEventListener("click", () => {
  applyFormToStateRow();
  if (state.index > 0) {
    state.index -= 1;
    renderCurrentCase();
  }
});

el.nextBtn.addEventListener("click", () => {
  applyFormToStateRow();
  if (state.index < state.rows.length - 1) {
    state.index += 1;
    renderCurrentCase();
  }
});

el.saveDraftBtn.addEventListener("click", async () => {
  applyFormToStateRow();
  const row = state.rows[state.index];
  try {
    const response = await apiPost(`/api/tools/human-validation/v1/cases/${encodeURIComponent(row.rowId)}/draft`, toEditablePayload());
    renderProgress();
    showMessage("success", response.message || "Brouillon enregistre.");
  } catch (error) {
    showMessage("error", `Sauvegarde impossible: ${error.message}`);
  }
});

el.validateCaseBtn.addEventListener("click", async () => {
  applyFormToStateRow();
  const row = state.rows[state.index];
  const errors = localCaseValidation(row);
  if (errors.length > 0) {
    showMessage("error", `Validation locale refusee: ${errors.join(" | ")}`);
    return;
  }

  try {
    const response = await apiPost(`/api/tools/human-validation/v1/cases/${encodeURIComponent(row.rowId)}/validate`, toEditablePayload());
    renderProgress();
    renderFinalSection();
    showMessage("success", response.message || "Cas valide.");
  } catch (error) {
    showMessage("error", `Validation impossible: ${error.message}`);
  }
});

el.finalConfirm.addEventListener("change", () => {
  el.runFinalBtn.disabled = !el.finalConfirm.checked;
});

el.runFinalBtn.addEventListener("click", async () => {
  if (!allCasesFilled()) {
    showMessage("error", "Les 12 cas doivent etre renseignes avant le lancement final.");
    return;
  }

  el.executionResult.classList.add("hidden");
  try {
    const result = await apiPost("/api/tools/human-validation/v1/finalize", {});
    const summary = result.summary || {};
    el.executionResult.innerHTML = `
      <h3>Execution terminee</h3>
      <p>validations acceptees: ${summary.validationsAcceptees ?? 0}</p>
      <p>validations refusees: ${summary.validationsRefusees ?? 0}</p>
      <p>documents manquants: ${summary.documentsManquants ?? 0}</p>
      <p>propagations executees: ${summary.propagationsExecutees ?? 0}</p>
      <p>remainingTechnicalBlockers: ${summary.remainingTechnicalBlockers ?? 0}</p>
      <p>Rapports: human_validation_report_v1.md et human_validation_report_v1.json</p>
    `;
    el.executionResult.classList.remove("hidden");
    showMessage("success", "Rapports mis a jour apres execution finale.");
  } catch (error) {
    showMessage("error", `Execution finale echouee: ${error.message}`);
  }
});

init();
