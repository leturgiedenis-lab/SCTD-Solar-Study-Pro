function safeText(value, fallback = "") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function asJsonText(value) {
  if (value === null || value === undefined || value === "") {
    return "-";
  }
  if (typeof value === "string") {
    return value;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function createOption(select, value, label, selectedValue) {
  const option = document.createElement("option");
  option.value = value;
  option.textContent = label;
  option.selected = String(selectedValue || "") === String(value || "");
  select.appendChild(option);
}

function renderSummary(wrapper, summary) {
  const box = document.createElement("div");
  box.className = "dtvc-kpi-grid";

  const items = [
    ["Dossiers testes", Number(summary?.dossiersTestes || 0)],
    ["Ecarts conformes", Number(summary?.ecartsConformes || 0)],
    ["Avertissements", Number(summary?.avertissements || 0)],
    ["Bloquants", Number(summary?.bloquants || 0)],
    ["Donnees manquantes", Number(summary?.donneesManquantes || 0)],
    ["Restants a valider", Number(summary?.ecartsRestantsAValider || 0)],
    ["Conformite", `${Number(summary?.pourcentageConformite || 0)}%`],
    ["Total ecarts", Number(summary?.totalRows || 0)],
  ];

  items.forEach(([label, value]) => {
    const card = document.createElement("article");
    card.className = "dtvc-kpi-card";
    const h4 = document.createElement("h4");
    h4.textContent = String(label);
    const p = document.createElement("p");
    p.textContent = String(value);
    card.appendChild(h4);
    card.appendChild(p);
    box.appendChild(card);
  });

  wrapper.appendChild(box);
}

function renderFilters(wrapper, state, actions) {
  const panel = document.createElement("section");
  panel.className = "dtvc-panel";

  const title = document.createElement("h4");
  title.textContent = "Filtres";
  panel.appendChild(title);

  const row = document.createElement("div");
  row.className = "dtvc-filters-row";

  const severity = document.createElement("select");
  createOption(severity, "", "Niveau: tous", state.query.severity);
  createOption(severity, "conforme", "Conforme", state.query.severity);
  createOption(severity, "avertissement", "Avertissement", state.query.severity);
  createOption(severity, "bloquant", "Bloquant", state.query.severity);
  createOption(severity, "donnee_manquante", "Donnee manquante", state.query.severity);
  severity.addEventListener("change", () => actions.setQueryField("severity", severity.value));
  row.appendChild(severity);

  const dossier = document.createElement("select");
  createOption(dossier, "", "Dossier: tous", state.query.dossier);
  (state.availableFilters?.dossiers || []).forEach((item) => createOption(dossier, item, item, state.query.dossier));
  dossier.addEventListener("change", () => actions.setQueryField("dossier", dossier.value));
  row.appendChild(dossier);

  const composant = document.createElement("select");
  createOption(composant, "", "Composant: tous", state.query.composant);
  (state.availableFilters?.components || []).forEach((item) => createOption(composant, item, item, state.query.composant));
  composant.addEventListener("change", () => actions.setQueryField("composant", composant.value));
  row.appendChild(composant);

  const gapType = document.createElement("select");
  createOption(gapType, "", "Type ecart: tous", state.query.gapType);
  (state.availableFilters?.gapTypes || []).forEach((item) => createOption(gapType, item, item, state.query.gapType));
  gapType.addEventListener("change", () => actions.setQueryField("gapType", gapType.value));
  row.appendChild(gapType);

  const status = document.createElement("select");
  createOption(status, "", "Statut: tous", state.query.validationStatus);
  (state.availableFilters?.statuses || []).forEach((item) => createOption(status, item, item, state.query.validationStatus));
  status.addEventListener("change", () => actions.setQueryField("validationStatus", status.value));
  row.appendChild(status);

  const refresh = document.createElement("button");
  refresh.type = "button";
  refresh.className = "secondary-action";
  refresh.textContent = "Rafraichir";
  refresh.disabled = Boolean(state.loading);
  refresh.addEventListener("click", () => actions.reload());
  row.appendChild(refresh);

  panel.appendChild(row);
  wrapper.appendChild(panel);
}

function renderBatchActions(wrapper, state, actions) {
  const panel = document.createElement("section");
  panel.className = "dtvc-panel";

  const title = document.createElement("h4");
  title.textContent = "Validation par lot (ecarts de synchronisation identiques uniquement)";
  panel.appendChild(title);

  const info = document.createElement("p");
  info.className = "dtvc-muted";
  info.textContent = `${state.selectedRowIds.length} ligne(s) selectionnee(s).`;
  panel.appendChild(info);

  const form = document.createElement("div");
  form.className = "dtvc-form-grid";

  const user = document.createElement("input");
  user.type = "text";
  user.placeholder = "Utilisateur";
  user.value = safeText(state.batchForm.user, "local-user");
  user.addEventListener("input", () => actions.setBatchFormField("user", user.value));
  form.appendChild(user);

  const source = document.createElement("select");
  ["ElectricalGraph", "devis", "wattuneed", "crm", "pdf", "dossierPoseur", "consuel"].forEach((item) => createOption(source, item, item, state.batchForm.sourceRetained));
  source.addEventListener("change", () => actions.setBatchFormField("sourceRetained", source.value));
  form.appendChild(source);

  const action = document.createElement("select");
  [
    "valider_graph",
    "corriger_mapping",
    "synchroniser_depuis_graph",
    "marquer_a_confirmer",
    "ignorer_avec_justification"
  ].forEach((item) => createOption(action, item, item, state.batchForm.action));
  action.addEventListener("change", () => actions.setBatchFormField("action", action.value));
  form.appendChild(action);

  const validationStatus = document.createElement("select");
  [
    "A_ANALYSER",
    "CONFIRME_CONFORME",
    "CORRECTION_VALIDEE",
    "EN_ATTENTE_DOCUMENT",
    "EN_ATTENTE_FOURNISSEUR",
    "IGNORE_JUSTIFIE",
    "BLOQUANT_NON_RESOLU"
  ].forEach((item) => createOption(validationStatus, item, item, state.batchForm.validationStatus));
  validationStatus.addEventListener("change", () => actions.setBatchFormField("validationStatus", validationStatus.value));
  form.appendChild(validationStatus);

  const oldValue = document.createElement("input");
  oldValue.type = "text";
  oldValue.placeholder = "Ancienne valeur";
  oldValue.value = safeText(state.batchForm.oldValue, "");
  oldValue.addEventListener("input", () => actions.setBatchFormField("oldValue", oldValue.value));
  form.appendChild(oldValue);

  const newValue = document.createElement("input");
  newValue.type = "text";
  newValue.placeholder = "Nouvelle valeur";
  newValue.value = safeText(state.batchForm.newValue, "");
  newValue.addEventListener("input", () => actions.setBatchFormField("newValue", newValue.value));
  form.appendChild(newValue);

  const docRef = document.createElement("input");
  docRef.type = "text";
  docRef.placeholder = "Document de reference";
  docRef.value = safeText(state.batchForm.documentReference, "");
  docRef.addEventListener("input", () => actions.setBatchFormField("documentReference", docRef.value));
  form.appendChild(docRef);

  const justify = document.createElement("textarea");
  justify.rows = 2;
  justify.placeholder = "Justification obligatoire";
  justify.value = safeText(state.batchForm.justification, "");
  justify.addEventListener("input", () => actions.setBatchFormField("justification", justify.value));
  form.appendChild(justify);

  const propagationLabel = document.createElement("label");
  propagationLabel.className = "dtvc-checkbox";
  const propagation = document.createElement("input");
  propagation.type = "checkbox";
  propagation.checked = Boolean(state.batchForm.confirmPropagation);
  propagation.addEventListener("change", () => actions.setBatchFormField("confirmPropagation", propagation.checked));
  propagationLabel.appendChild(propagation);
  propagationLabel.appendChild(document.createTextNode(" Confirmer la propagation controlee"));
  form.appendChild(propagationLabel);

  const submit = document.createElement("button");
  submit.type = "button";
  submit.className = "primary-action";
  submit.textContent = "Appliquer au lot";
  submit.disabled = Boolean(state.loading) || state.selectedRowIds.length === 0;
  submit.addEventListener("click", () => actions.submitBatch());
  form.appendChild(submit);

  panel.appendChild(form);
  wrapper.appendChild(panel);
}

function renderRows(wrapper, state, actions) {
  const tableWrap = document.createElement("section");
  tableWrap.className = "dtvc-panel";

  const title = document.createElement("h4");
  title.textContent = `Ecarts detectes (${state.rows.length})`;
  tableWrap.appendChild(title);

  if (!state.rows.length) {
    const empty = document.createElement("p");
    empty.textContent = "Aucun ecart pour les filtres actuels.";
    tableWrap.appendChild(empty);
    wrapper.appendChild(tableWrap);
    return;
  }

  const table = document.createElement("table");
  table.className = "crm-table dtvc-table";
  table.innerHTML = "<thead><tr><th></th><th>Dossier</th><th>Client</th><th>Categorie</th><th>Champ</th><th>Niveau</th><th>Type</th><th>Cause</th><th>Statut</th><th>Sources</th><th>Action</th></tr></thead>";
  const tbody = document.createElement("tbody");

  state.rows.forEach((row) => {
    const tr = document.createElement("tr");

    const checkTd = document.createElement("td");
    const check = document.createElement("input");
    check.type = "checkbox";
    check.checked = state.selectedRowIds.includes(row.rowId);
    check.addEventListener("change", () => actions.toggleSelect(row.rowId, check.checked));
    checkTd.appendChild(check);
    tr.appendChild(checkTd);

    [
      safeText(row.dossier, "-"),
      safeText(row.client, "-"),
      safeText(row.categorie, "-"),
      safeText(row.champ, "-"),
      safeText(row.niveau, "-"),
      safeText(row.gapType, "-"),
      safeText(row.causeProbable, "-")
    ].forEach((value) => {
      const td = document.createElement("td");
      td.textContent = value;
      tr.appendChild(td);
    });

    const statusTd = document.createElement("td");
    statusTd.textContent = safeText(row.validationStatus, "A_ANALYSER");
    tr.appendChild(statusTd);

    const srcTd = document.createElement("td");
    srcTd.textContent = `G:${asJsonText(row.electricalGraph)} | D:${asJsonText(row.devis)} | W:${asJsonText(row.wattuneed)} | C:${asJsonText(row.crm)} | P:${asJsonText(row.pdf)} | I:${asJsonText(row.dossierPoseur)} | K:${asJsonText(row.consuel)}`;
    tr.appendChild(srcTd);

    const actionTd = document.createElement("td");
    const open = document.createElement("button");
    open.type = "button";
    open.className = "secondary-action";
    open.textContent = "Valider";
    open.addEventListener("click", () => actions.toggleExpanded(row.rowId));
    actionTd.appendChild(open);
    tr.appendChild(actionTd);

    tbody.appendChild(tr);

    if (state.expandedRowIds.includes(row.rowId)) {
      const detailsTr = document.createElement("tr");
      const detailsTd = document.createElement("td");
      detailsTd.colSpan = 11;

      const warning = document.createElement("p");
      warning.className = "dtvc-warning";
      warning.textContent = "Protection active: devis signes et commandes Wattuneed non modifiables automatiquement.";
      detailsTd.appendChild(warning);

      if (row.criticalTechnical) {
        const critical = document.createElement("p");
        critical.className = "dtvc-warning";
        critical.textContent = "Ecart technique critique: validation manuelle unitaire obligatoire (pas de lot).";
        detailsTd.appendChild(critical);
      }

      const form = document.createElement("div");
      form.className = "dtvc-form-grid";
      const formState = state.rowForms[row.rowId] || {};

      const user = document.createElement("input");
      user.type = "text";
      user.placeholder = "Utilisateur";
      user.value = safeText(formState.user, "local-user");
      user.addEventListener("input", () => actions.setRowFormField(row.rowId, "user", user.value));
      form.appendChild(user);

      const source = document.createElement("select");
      ["ElectricalGraph", "devis", "wattuneed", "crm", "pdf", "dossierPoseur", "consuel"].forEach((item) => createOption(source, item, item, formState.sourceRetained));
      source.addEventListener("change", () => actions.setRowFormField(row.rowId, "sourceRetained", source.value));
      form.appendChild(source);

      const action = document.createElement("select");
      (row.actionSuggestions || []).forEach((item) => createOption(action, item, item, formState.action));
      if (!(row.actionSuggestions || []).length) {
        createOption(action, "valider_graph", "valider_graph", formState.action);
      }
      action.addEventListener("change", () => actions.setRowFormField(row.rowId, "action", action.value));
      form.appendChild(action);

      const validationStatus = document.createElement("select");
      [
        "A_ANALYSER",
        "CONFIRME_CONFORME",
        "CORRECTION_VALIDEE",
        "EN_ATTENTE_DOCUMENT",
        "EN_ATTENTE_FOURNISSEUR",
        "IGNORE_JUSTIFIE",
        "BLOQUANT_NON_RESOLU"
      ].forEach((item) => createOption(validationStatus, item, item, formState.validationStatus));
      validationStatus.addEventListener("change", () => actions.setRowFormField(row.rowId, "validationStatus", validationStatus.value));
      form.appendChild(validationStatus);

      const oldValue = document.createElement("input");
      oldValue.type = "text";
      oldValue.placeholder = "Ancienne valeur";
      oldValue.value = safeText(formState.oldValue, "");
      oldValue.addEventListener("input", () => actions.setRowFormField(row.rowId, "oldValue", oldValue.value));
      form.appendChild(oldValue);

      const newValue = document.createElement("input");
      newValue.type = "text";
      newValue.placeholder = "Nouvelle valeur";
      newValue.value = safeText(formState.newValue, "");
      newValue.addEventListener("input", () => actions.setRowFormField(row.rowId, "newValue", newValue.value));
      form.appendChild(newValue);

      const docRef = document.createElement("input");
      docRef.type = "text";
      docRef.placeholder = "Document de reference";
      docRef.value = safeText(formState.documentReference, "");
      docRef.addEventListener("input", () => actions.setRowFormField(row.rowId, "documentReference", docRef.value));
      form.appendChild(docRef);

      const justify = document.createElement("textarea");
      justify.rows = 2;
      justify.placeholder = "Justification obligatoire";
      justify.value = safeText(formState.justification, "");
      justify.addEventListener("input", () => actions.setRowFormField(row.rowId, "justification", justify.value));
      form.appendChild(justify);

      const propagationLabel = document.createElement("label");
      propagationLabel.className = "dtvc-checkbox";
      const propagation = document.createElement("input");
      propagation.type = "checkbox";
      propagation.checked = Boolean(formState.confirmPropagation);
      propagation.addEventListener("change", () => actions.setRowFormField(row.rowId, "confirmPropagation", propagation.checked));
      propagationLabel.appendChild(propagation);
      propagationLabel.appendChild(document.createTextNode(" Confirmer propagation controlee"));
      form.appendChild(propagationLabel);

      const save = document.createElement("button");
      save.type = "button";
      save.className = "primary-action";
      save.textContent = "Enregistrer decision";
      save.disabled = Boolean(state.loading);
      save.addEventListener("click", () => actions.submitRow(row.rowId));
      form.appendChild(save);

      const quick = document.createElement("div");
      quick.className = "dtvc-inline-actions";
      ["ouvrir_dossier", "ouvrir_schema", "ouvrir_commande", "ouvrir_devis"].forEach((item) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "secondary-action";
        btn.textContent = item;
        btn.addEventListener("click", () => actions.quickAction(row, item));
        quick.appendChild(btn);
      });
      form.appendChild(quick);

      detailsTd.appendChild(form);
      detailsTr.appendChild(detailsTd);
      tbody.appendChild(detailsTr);
    }
  });

  table.appendChild(tbody);
  tableWrap.appendChild(table);
  wrapper.appendChild(tableWrap);
}

function renderHistory(wrapper, state) {
  const panel = document.createElement("section");
  panel.className = "dtvc-panel";
  const title = document.createElement("h4");
  title.textContent = "Historique des validations";
  panel.appendChild(title);

  const rows = Array.isArray(state.historyRows) ? state.historyRows.slice(0, 25) : [];
  if (!rows.length) {
    const empty = document.createElement("p");
    empty.textContent = "Aucune validation enregistree.";
    panel.appendChild(empty);
    wrapper.appendChild(panel);
    return;
  }

  const table = document.createElement("table");
  table.className = "crm-table dtvc-history-table";
  table.innerHTML = "<thead><tr><th>Date</th><th>Utilisateur</th><th>Ligne</th><th>Action</th><th>Source</th><th>Statut</th><th>Justification</th><th>Document</th></tr></thead>";
  const tbody = document.createElement("tbody");

  rows.forEach((row) => {
    const tr = document.createElement("tr");
    [
      safeText(row.date, "-"),
      safeText(row.user, "-"),
      safeText(row.rowId, "-"),
      safeText(row.action, "-"),
      safeText(row.sourceRetained, "-"),
      safeText(row.validationStatus, "-"),
      safeText(row.justification, "-"),
      safeText(row.documentReference, "-")
    ].forEach((value) => {
      const td = document.createElement("td");
      td.textContent = value;
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });

  table.appendChild(tbody);
  panel.appendChild(table);
  wrapper.appendChild(panel);
}

function renderExports(wrapper, state, actions) {
  const panel = document.createElement("section");
  panel.className = "dtvc-panel";
  const title = document.createElement("h4");
  title.textContent = "Rapport final";
  panel.appendChild(title);

  const row = document.createElement("div");
  row.className = "dtvc-inline-actions";

  ["json", "html", "pdf"].forEach((format) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = format === "pdf" ? "primary-action" : "secondary-action";
    btn.textContent = `Exporter ${format.toUpperCase()}`;
    btn.disabled = Boolean(state.loading) || Boolean(state.exportLoading);
    btn.addEventListener("click", () => actions.exportReport(format));
    row.appendChild(btn);
  });

  panel.appendChild(row);
  wrapper.appendChild(panel);
}

export function renderDigitalTwinValidationCenterV1(container, state, actions) {
  container.innerHTML = "";

  const wrapper = document.createElement("section");
  wrapper.className = "dtvc-root";

  const title = document.createElement("h3");
  title.textContent = "Validation technique Digital Twin";
  wrapper.appendChild(title);

  const sub = document.createElement("p");
  sub.className = "dtvc-muted";
  sub.textContent = "Aucune correction technique automatique. Validation humaine obligatoire avec journal d'audit.";
  wrapper.appendChild(sub);

  if (state.message) {
    const msg = document.createElement("p");
    msg.className = state.error ? "dtvc-warning" : "dtvc-success";
    msg.textContent = state.message;
    wrapper.appendChild(msg);
  }

  renderSummary(wrapper, state.summary || {});
  renderFilters(wrapper, state, actions);
  renderBatchActions(wrapper, state, actions);
  renderRows(wrapper, state, actions);
  renderHistory(wrapper, state);
  renderExports(wrapper, state, actions);

  container.appendChild(wrapper);
}
