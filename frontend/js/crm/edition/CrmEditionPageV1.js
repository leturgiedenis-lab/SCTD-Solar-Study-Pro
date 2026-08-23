import { analyzeEditionRawTextV1, mergeEditionFormWithAnalysisV1 } from "./CrmEditionAutofillV1.js?cb=20260811-edition-ai-v1";

function clearElement(element) {
  while (element.firstChild) {
    element.removeChild(element.firstChild);
  }
}

function safeText(value, fallback = "") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function safeNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatDateFr(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return safeText(value, "-");
  return date.toLocaleDateString("fr-FR");
}

function formatDateTimeFr(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return safeText(value, "-");
  return date.toLocaleString("fr-FR");
}

function computeCallbackLabel(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const time = date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  if (target.getTime() === today.getTime()) return `Aujourd'hui ${time}`;
  if (target.getTime() === tomorrow.getTime()) return `Demain ${time}`;
  return `${date.toLocaleDateString("fr-FR")} ${time}`;
}

function statusTone(status) {
  const key = safeText(status, "Nouveau").toLowerCase();
  if (key.includes("prêt")) return "ok";
  if (key.includes("attente") || key.includes("rapp")) return "warn";
  if (key.includes("convert")) return "neutral";
  return "neutral";
}

function createEmptyLead() {
  return {
    id: "",
    firstName: "",
    lastName: "",
    phone: "",
    email: "",
    address: "",
    postalCode: "",
    city: "",
    annualConsumptionKwh: "",
    electricalPhase: "",
    batteryRequired: "",
    batteryCapacityKwh: "",
    desiredPowerKwc: "",
    roofType: "",
    roofOrientation: "",
    roofSlope: "",
    notes: "",
    callbackDate: "",
    callbackTime: "",
    callbackAt: null,
    status: "Nouveau",
    sourceType: "",
    sourceProspectId: "",
    updatedAt: null,
    createdAt: null,
  };
}

function normalizeLead(lead) {
  const callbackAt = lead?.callbackAt || null;
  let callbackDate = safeText(lead?.callbackDate, "");
  let callbackTime = safeText(lead?.callbackTime, "");
  if (!callbackDate && callbackAt) {
    const date = new Date(callbackAt);
    if (!Number.isNaN(date.getTime())) {
      callbackDate = date.toISOString().slice(0, 10);
      callbackTime = date.toISOString().slice(11, 16);
    }
  }
  return {
    ...createEmptyLead(),
    ...lead,
    callbackAt,
    callbackDate,
    callbackTime,
    annualConsumptionKwh: lead?.annualConsumptionKwh ?? "",
    batteryCapacityKwh: lead?.batteryCapacityKwh ?? "",
    desiredPowerKwc: lead?.desiredPowerKwc ?? "",
  };
}

function buildPayload(form) {
  return {
    firstName: safeText(form.firstName),
    lastName: safeText(form.lastName),
    phone: safeText(form.phone),
    email: safeText(form.email),
    address: safeText(form.address),
    postalCode: safeText(form.postalCode),
    city: safeText(form.city),
    annualConsumptionKwh: safeNumber(form.annualConsumptionKwh),
    electricalPhase: safeText(form.electricalPhase),
    batteryRequired: safeText(form.batteryRequired),
    batteryCapacityKwh: safeNumber(form.batteryCapacityKwh),
    desiredPowerKwc: safeNumber(form.desiredPowerKwc),
    roofType: safeText(form.roofType),
    roofOrientation: safeText(form.roofOrientation),
    roofSlope: safeText(form.roofSlope),
    notes: String(form.notes || ""),
    callbackDate: safeText(form.callbackDate),
    callbackTime: safeText(form.callbackTime),
    status: safeText(form.status, "Nouveau"),
    sourceType: safeText(form.sourceType),
    sourceProspectId: safeText(form.sourceProspectId),
  };
}

export function createCrmEditionPageV1(options = {}) {
  const container = options.container;
  const crmApi = typeof options.crmApi === "function" ? options.crmApi : null;
  const openProjectById = typeof options.openProjectById === "function" ? options.openProjectById : (() => false);
  if (!container) {
    throw new Error("CrmEditionPageV1: container missing");
  }
  if (!crmApi) {
    throw new Error("CrmEditionPageV1: crmApi missing");
  }

  const state = {
    loading: false,
    saving: false,
    converting: false,
    deleting: false,
    rows: [],
    selectedId: "",
    form: createEmptyLead(),
    rawAiInput: "",
    aiMissingInfo: [],
    aiWarnings: [],
    message: "",
    error: "",
  };

  function setFeedback(message, isError = false) {
    state.message = isError ? "" : safeText(message);
    state.error = isError ? safeText(message) : "";
  }

  function syncSelectedFromRows(preferredId = null) {
    const targetId = safeText(preferredId || state.selectedId);
    const selected = state.rows.find((row) => row.id === targetId) || state.rows[0] || null;
    state.selectedId = selected?.id || "";
    state.form = normalizeLead(selected || createEmptyLead());
  }

  async function loadRows(preferredId = null) {
    state.loading = true;
    render();
    try {
      const payload = await crmApi("/api/crm/edition");
      state.rows = Array.isArray(payload?.rows) ? payload.rows.map(normalizeLead) : [];
      syncSelectedFromRows(preferredId);
      if (!state.message && !state.error) {
        setFeedback("");
      }
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Impossible de charger les clients à traiter.", true);
    } finally {
      state.loading = false;
      render();
    }
  }

  function updateFormField(key, value) {
    state.form = { ...state.form, [key]: value };
  }

  function updateAiInput(value) {
    state.rawAiInput = String(value || "");
  }

  function runAiAnalysis() {
    const rawText = String(state.rawAiInput || "").trim();
    if (!rawText) {
      setFeedback("Collez d'abord des informations client à analyser.", true);
      render();
      return;
    }

    const analysisBundle = analyzeEditionRawTextV1(rawText);
    const merged = mergeEditionFormWithAnalysisV1(state.form, rawText, analysisBundle);
    state.form = normalizeLead(merged.form);
    state.aiMissingInfo = Array.isArray(merged.missingInfo) ? merged.missingInfo : [];
    state.aiWarnings = Array.isArray(merged.warnings) ? merged.warnings : [];
    setFeedback("Analyse IA terminée. Vous pouvez enregistrer la fiche même si certaines informations manquent.");
    render();
  }

  async function saveLead() {
    state.saving = true;
    setFeedback("");
    render();
    try {
      const payload = buildPayload(state.form);
      const saved = state.form.id
        ? await crmApi(`/api/crm/edition/${encodeURIComponent(state.form.id)}`, { method: "PATCH", body: payload })
        : await crmApi("/api/crm/edition", { method: "POST", body: payload });
      const normalized = normalizeLead(saved);
      setFeedback("Client enregistré");
      await loadRows(normalized.id);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Enregistrement impossible.", true);
      render();
    } finally {
      state.saving = false;
      render();
    }
  }

  async function deleteLead() {
    if (!state.form.id) return;
    if (!window.confirm("Supprimer ce client de la liste à traiter ?")) return;
    state.deleting = true;
    setFeedback("");
    render();
    try {
      await crmApi(`/api/crm/edition/${encodeURIComponent(state.form.id)}`, { method: "DELETE" });
      setFeedback("Fiche supprimée de la liste à traiter");
      await loadRows();
      if (!state.rows.length) {
        state.form = createEmptyLead();
      }
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Suppression impossible.", true);
      render();
    } finally {
      state.deleting = false;
      render();
    }
  }

  async function createStudy() {
    if (!state.form.id) {
      await saveLead();
      if (!state.form.id && !state.selectedId) {
        return;
      }
    }
    const leadId = state.form.id || state.selectedId;
    if (!leadId) return;
    state.converting = true;
    setFeedback("");
    render();
    try {
      const payload = await crmApi(`/api/crm/edition/${encodeURIComponent(leadId)}/create-study`, {
        method: "POST",
        body: { actorUser: "crm-ui" }
      });
      const projectId = payload?.client?.projectId;
      setFeedback("Étude créée avec succès");
      await loadRows();
      if (projectId) {
        openProjectById(projectId, {
          firstName: payload?.lead?.firstName || state.form.firstName,
          lastName: payload?.lead?.lastName || state.form.lastName,
          address: payload?.lead?.address || state.form.address,
          postalCode: payload?.lead?.postalCode || state.form.postalCode,
          city: payload?.lead?.city || state.form.city,
          phone: payload?.lead?.phone || state.form.phone,
          email: payload?.lead?.email || state.form.email,
          annualConsumptionKwh: payload?.lead?.annualConsumptionKwh || state.form.annualConsumptionKwh,
          roofType: payload?.lead?.roofType || state.form.roofType,
          electricalPhase: payload?.lead?.electricalPhase || state.form.electricalPhase,
          powerKwc: payload?.lead?.desiredPowerKwc || state.form.desiredPowerKwc,
          comment: payload?.lead?.notes || state.form.notes,
        });
      }
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Création de l'étude impossible.", true);
      render();
    } finally {
      state.converting = false;
      render();
    }
  }

  function createField(labelText, input) {
    const wrap = document.createElement("label");
    wrap.className = "crm-edition-field";
    const label = document.createElement("span");
    label.className = "crm-edition-label";
    label.textContent = labelText;
    wrap.appendChild(label);
    wrap.appendChild(input);
    return wrap;
  }

  function buildTextInput(key, label, type = "text", placeholder = "") {
    const input = document.createElement("input");
    input.type = type;
    input.className = "crm-search-input crm-edition-input";
    input.placeholder = placeholder;
    input.value = safeText(state.form[key]);
    input.addEventListener("input", () => updateFormField(key, input.value));
    return createField(label, input);
  }

  function buildSelect(key, label, values) {
    const select = document.createElement("select");
    select.className = "crm-search-input crm-edition-input";
    values.forEach((value) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value || "-";
      if (String(value) === String(state.form[key] || "")) {
        option.selected = true;
      }
      select.appendChild(option);
    });
    select.addEventListener("change", () => updateFormField(key, select.value));
    return createField(label, select);
  }

  function buildTextarea(key, label, rows = 8) {
    const textarea = document.createElement("textarea");
    textarea.className = "crm-search-input crm-edition-textarea";
    textarea.rows = rows;
    textarea.value = String(state.form[key] || "");
    textarea.addEventListener("input", () => updateFormField(key, textarea.value));
    return createField(label, textarea);
  }

  function renderList(root) {
    const wrap = document.createElement("div");
    wrap.className = "crm-table-wrap";
    const table = document.createElement("table");
    table.className = "crm-table";
    table.innerHTML = "<thead><tr><th>Date</th><th>Nom</th><th>Téléphone</th><th>Adresse</th><th>Puissance envisagée</th><th>Dernière modification</th><th>Rappel</th><th>Statut</th><th>Actions</th></tr></thead>";
    const body = document.createElement("tbody");
    if (!state.rows.length) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 9;
      cell.className = "crm-empty-state";
      cell.textContent = state.loading ? "Chargement..." : "Aucun client à traiter.";
      row.appendChild(cell);
      body.appendChild(row);
    } else {
      state.rows.forEach((row) => {
        const tr = document.createElement("tr");
        if (row.id === state.selectedId) {
          tr.classList.add("is-selected");
        }
        const callbackLabel = computeCallbackLabel(row.callbackAt);
        const isOverdue = row.callbackAt ? new Date(row.callbackAt).getTime() < Date.now() : false;
        tr.innerHTML = [
          `<td>${formatDateFr(row.createdAt)}</td>`,
          `<td><strong>${safeText(`${safeText(row.firstName)} ${safeText(row.lastName)}`.trim(), "Client sans nom")}</strong></td>`,
          `<td>${safeText(row.phone, "-")}</td>`,
          `<td>${safeText([safeText(row.address), safeText(row.postalCode), safeText(row.city)].filter(Boolean).join(", "), "-")}</td>`,
          `<td>${row.desiredPowerKwc ? `${row.desiredPowerKwc} kWc` : "-"}</td>`,
          `<td>${formatDateTimeFr(row.updatedAt)}</td>`,
          `<td${isOverdue ? ' class="crm-warning-line"' : ""}>${callbackLabel}</td>`,
          `<td><span class="crm-status-badge crm-status-${statusTone(row.status)}">${safeText(row.status, "Nouveau")}</span></td>`,
          `<td class="crm-edition-actions-cell"></td>`
        ].join("");

        const actionCell = tr.querySelector(".crm-edition-actions-cell");
        const openButton = document.createElement("button");
        openButton.type = "button";
        openButton.className = "secondary-action";
        openButton.textContent = "OUVRIR";
        openButton.addEventListener("click", () => {
          state.selectedId = row.id;
          state.form = normalizeLead(row);
          render();
        });

        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.className = "secondary-action";
        deleteButton.textContent = "SUPPRIMER";
        deleteButton.addEventListener("click", () => {
          state.selectedId = row.id;
          state.form = normalizeLead(row);
          deleteLead();
        });

        const createButton = document.createElement("button");
        createButton.type = "button";
        createButton.className = "primary-action";
        createButton.textContent = "CRÉER L'ÉTUDE";
        createButton.addEventListener("click", () => {
          state.selectedId = row.id;
          state.form = normalizeLead(row);
          createStudy();
        });

        actionCell.appendChild(openButton);
        actionCell.appendChild(deleteButton);
        if (safeText(row.status).toLowerCase().includes("prêt")) {
          actionCell.appendChild(createButton);
        }

        tr.addEventListener("click", (event) => {
          if (event.target?.closest?.("button")) {
            return;
          }
          state.selectedId = row.id;
          state.form = normalizeLead(row);
          render();
        });
        body.appendChild(tr);
      });
    }
    table.appendChild(body);
    wrap.appendChild(table);
    root.appendChild(wrap);
  }

  function renderForm(root) {
    const panel = document.createElement("section");
    panel.className = "crm-module-view crm-edition-panel";

    const header = document.createElement("div");
    header.className = "crm-module-view-header";
    const titleBox = document.createElement("div");
    const title = document.createElement("h3");
    title.textContent = "CLIENTS À TRAITER";
    const subtitle = document.createElement("p");
    subtitle.className = "crm-empty-state";
    subtitle.textContent = "Notes et informations recueillies avant création de l'étude.";
    titleBox.appendChild(title);
    titleBox.appendChild(subtitle);

    const newButton = document.createElement("button");
    newButton.type = "button";
    newButton.className = "primary-action";
    newButton.textContent = "+ NOUVEAU CLIENT À TRAITER";
    newButton.addEventListener("click", () => {
      state.selectedId = "";
      state.form = createEmptyLead();
      setFeedback("");
      render();
    });

    header.appendChild(titleBox);
    header.appendChild(newButton);
    panel.appendChild(header);

    const aiSection = document.createElement("div");
    aiSection.className = "crm-edition-section";
    aiSection.innerHTML = "<h4>Assistant IA — informations client</h4>";

    const aiTextarea = document.createElement("textarea");
    aiTextarea.className = "crm-search-input crm-edition-textarea crm-edition-ai-textarea";
    aiTextarea.rows = 7;
    aiTextarea.placeholder = "Jean Dupont\n12 rue des Lilas 75015 Paris\n06 12 34 56 78\njean.dupont@email.fr\nsouhaite du 9 kWc avec batterie\nà rappeler vendredi";
    aiTextarea.value = String(state.rawAiInput || "");
    aiTextarea.addEventListener("input", () => updateAiInput(aiTextarea.value));
    aiSection.appendChild(aiTextarea);

    const aiActions = document.createElement("div");
    aiActions.className = "crm-bottom-actions";
    const aiButton = document.createElement("button");
    aiButton.type = "button";
    aiButton.className = "secondary-action";
    aiButton.textContent = "ANALYSER LES INFORMATIONS";
    aiButton.addEventListener("click", () => runAiAnalysis());
    aiActions.appendChild(aiButton);
    aiSection.appendChild(aiActions);

    const missingInfo = document.createElement("div");
    missingInfo.className = "crm-edition-ai-summary";
    const missingList = state.aiMissingInfo.length > 0
      ? state.aiMissingInfo.map((item) => `- ${item}`).join("\n")
      : "- aucune priorité manquante détectée";
    missingInfo.textContent = `Informations non renseignées :\n${missingList}\n\nVous pouvez enregistrer la fiche même si certaines informations manquent.`;
    aiSection.appendChild(missingInfo);

    if (state.aiWarnings.length > 0) {
      const warning = document.createElement("p");
      warning.className = "crm-warning-line";
      warning.textContent = state.aiWarnings.join(" | ");
      aiSection.appendChild(warning);
    }

    panel.appendChild(aiSection);

    renderList(panel);

    const grid = document.createElement("div");
    grid.className = "crm-edition-grid";

    const left = document.createElement("div");
    left.className = "crm-edition-column";
    const right = document.createElement("div");
    right.className = "crm-edition-column";

    const clientSection = document.createElement("div");
    clientSection.className = "crm-edition-section";
    clientSection.innerHTML = "<h4>Client</h4>";
    clientSection.appendChild(buildTextInput("firstName", "Prénom", "text", "Prénom"));
    clientSection.appendChild(buildTextInput("lastName", "Nom", "text", "Nom"));
    clientSection.appendChild(buildTextInput("phone", "Téléphone", "tel", "Téléphone"));
    clientSection.appendChild(buildTextInput("email", "Email", "email", "Email"));

    const projectSection = document.createElement("div");
    projectSection.className = "crm-edition-section";
    projectSection.innerHTML = "<h4>Projet</h4>";
    projectSection.appendChild(buildTextInput("address", "Adresse", "text", "Adresse"));
    projectSection.appendChild(buildTextInput("postalCode", "Code postal", "text", "Code postal"));
    projectSection.appendChild(buildTextInput("city", "Ville", "text", "Ville"));

    const electricitySection = document.createElement("div");
    electricitySection.className = "crm-edition-section";
    electricitySection.innerHTML = "<h4>Électricité</h4>";
    electricitySection.appendChild(buildTextInput("annualConsumptionKwh", "Consommation annuelle kWh", "number", "10000"));
    electricitySection.appendChild(buildSelect("electricalPhase", "Phase", ["", "Monophasé", "Triphasé", "Je ne sais pas"]));

    left.appendChild(clientSection);
    left.appendChild(projectSection);
    left.appendChild(electricitySection);

    const solarSection = document.createElement("div");
    solarSection.className = "crm-edition-section";
    solarSection.innerHTML = "<h4>Solaire</h4>";
    solarSection.appendChild(buildTextInput("desiredPowerKwc", "Puissance envisagée kWc", "number", "9"));
    solarSection.appendChild(buildSelect("batteryRequired", "Batterie", ["", "Avec batterie", "Sans batterie", "À définir"]));
    solarSection.appendChild(buildTextInput("batteryCapacityKwh", "Capacité batterie", "number", "15.36"));

    const roofSection = document.createElement("div");
    roofSection.className = "crm-edition-section";
    roofSection.innerHTML = "<h4>Toiture</h4>";
    roofSection.appendChild(buildSelect("roofType", "Type", ["", "Tuile", "Ardoise", "Toit plat", "Autre"]));
    roofSection.appendChild(buildTextInput("roofOrientation", "Orientation", "text", "Sud, sud-ouest..."));
    roofSection.appendChild(buildTextInput("roofSlope", "Inclinaison", "text", "30°"));

    const commercialSection = document.createElement("div");
    commercialSection.className = "crm-edition-section";
    commercialSection.innerHTML = "<h4>Commercial</h4>";
    commercialSection.appendChild(buildTextarea("notes", "Notes", 10));
    commercialSection.appendChild(buildTextInput("callbackDate", "Date de rappel", "date"));
    commercialSection.appendChild(buildTextInput("callbackTime", "Heure de rappel", "time"));
    commercialSection.appendChild(buildSelect("status", "Statut", ["Nouveau", "À rappeler", "En discussion", "En attente documents", "Prêt pour étude"]));

    right.appendChild(solarSection);
    right.appendChild(roofSection);
    right.appendChild(commercialSection);

    grid.appendChild(left);
    grid.appendChild(right);
    panel.appendChild(grid);

    if (state.error || state.message) {
      const feedback = document.createElement("p");
      feedback.className = state.error ? "crm-status-error" : "crm-success-line";
      feedback.textContent = state.error || state.message;
      panel.appendChild(feedback);
    }

    const actions = document.createElement("div");
    actions.className = "crm-bottom-actions";

    const saveButton = document.createElement("button");
    saveButton.type = "button";
    saveButton.className = "primary-action";
    saveButton.textContent = state.saving ? "ENREGISTREMENT..." : "ENREGISTRER";
    saveButton.disabled = state.saving || state.converting || state.deleting;
    saveButton.addEventListener("click", () => saveLead());

    const createButton = document.createElement("button");
    createButton.type = "button";
    createButton.className = "primary-action crm-edition-create-study";
    createButton.textContent = state.converting ? "CRÉATION..." : "CRÉER L'ÉTUDE";
    createButton.disabled = state.saving || state.converting || state.deleting;
    createButton.addEventListener("click", () => createStudy());

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "secondary-action";
    deleteButton.textContent = state.deleting ? "SUPPRESSION..." : "SUPPRIMER";
    deleteButton.disabled = !state.form.id || state.saving || state.converting || state.deleting;
    deleteButton.addEventListener("click", () => deleteLead());

    actions.appendChild(saveButton);
    actions.appendChild(createButton);
    actions.appendChild(deleteButton);
    panel.appendChild(actions);

    root.appendChild(panel);
  }

  function render() {
    clearElement(container);
    renderForm(container);
  }

  return {
    mount() {
      render();
      loadRows();
    },
    refresh() {
      loadRows(state.selectedId);
    }
  };
}