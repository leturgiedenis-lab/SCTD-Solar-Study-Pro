function safeText(value, fallback = "") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function formatDateTimeFr(value) {
  if (!value) {
    return "-";
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "-";
  }
  return parsed.toLocaleString("fr-FR");
}

function decisionLabel(action) {
  if (action === "create") {
    return "Creer une fiche";
  }
  if (action === "ignore") {
    return "Ignorer";
  }
  return "Confirmer";
}

function appendPreviewList(container, title, rows, actions) {
  const section = document.createElement("section");
  section.className = "wattuneed-preview-block";

  const h4 = document.createElement("h4");
  h4.textContent = `${title} (${rows.length})`;
  section.appendChild(h4);

  if (!rows.length) {
    const empty = document.createElement("p");
    empty.textContent = "Aucune ligne.";
    section.appendChild(empty);
    container.appendChild(section);
    return;
  }

  rows.forEach((row) => {
    const card = document.createElement("article");
    card.className = "wattuneed-preview-row";

    const summary = document.createElement("h5");
    summary.textContent = `${safeText(row.supplierOrderReference, "-")} | ${safeText(row.recipientLabel, "-")} | score ${Number(row.score || 0)}`;
    card.appendChild(summary);

    const info = document.createElement("p");
    info.textContent = `${safeText(row.addressLabel, "-")} | ${safeText(row.materialSummary, "-")} | ${row.totalInclTax ?? "-"} EUR`;
    card.appendChild(info);

    const proposed = document.createElement("p");
    proposed.textContent = `Client propose: ${safeText(row.proposedClientLabel, "Aucun")} | Statut: ${safeText(row.customerCreationRecommendation, "manual-review")}`;
    card.appendChild(proposed);

    const actionRow = document.createElement("div");
    actionRow.className = "wattuneed-row-actions";

    const select = document.createElement("select");
    select.className = "crm-search-input";
    [
      { value: "confirm", label: "Confirmer" },
      { value: "create", label: "Creer une fiche" },
      { value: "ignore", label: "Ignorer" }
    ].forEach((opt) => {
      const option = document.createElement("option");
      option.value = opt.value;
      option.textContent = opt.label;
      select.appendChild(option);
    });

    const existingDecision = actions.getDecision(row.supplierOrderReference);
    select.value = existingDecision?.action || "confirm";

    const apply = document.createElement("button");
    apply.type = "button";
    apply.className = "secondary-action";
    apply.textContent = "Enregistrer choix";
    apply.addEventListener("click", () => {
      actions.setDecision(row.supplierOrderReference, {
        supplierOrderReference: row.supplierOrderReference,
        action: select.value,
        clientId: row.proposedClientId || null
      });
    });

    const saved = document.createElement("small");
    saved.className = "crm-module-counter";
    const currentDecision = actions.getDecision(row.supplierOrderReference);
    saved.textContent = currentDecision
      ? `Decision enregistree: ${decisionLabel(currentDecision.action)}`
      : "Decision actuelle: Confirmer";

    actionRow.appendChild(select);
    actionRow.appendChild(apply);
    actionRow.appendChild(saved);
    card.appendChild(actionRow);
    section.appendChild(card);
  });

  container.appendChild(section);
}

export function renderWattuneedIntegrationV1(container, state, actions) {
  const wrapper = document.createElement("section");
  wrapper.className = "crm-module-view wattuneed-integration";

  const title = document.createElement("h3");
  title.textContent = "Fournisseurs > Wattuneed";
  wrapper.appendChild(title);

  const status = document.createElement("div");
  status.className = "crm-billing-summary";
  [
    `Connexion: ${state.status.connected ? "Connecte" : "Deconnecte"}`,
    `Compte: ${safeText(state.status.accountLabel, "-")}`,
    `Derniere synchronisation: ${formatDateTimeFr(state.status.lastSuccessfulSyncAt)}`,
    `Session expire: ${formatDateTimeFr(state.status.sessionExpiresAt)}`,
    `Commandes importees: ${Array.isArray(state.orders.rows) ? state.orders.rows.length : 0}`
  ].forEach((line) => {
    const p = document.createElement("p");
    p.textContent = line;
    status.appendChild(p);
  });
  wrapper.appendChild(status);

  if (state.message) {
    const msg = document.createElement("p");
    msg.className = state.error ? "crm-warning-line" : "crm-success-line";
    msg.textContent = state.message;
    wrapper.appendChild(msg);
  }

  const controls = document.createElement("div");
  controls.className = "crm-bottom-actions";

  const connectBtn = document.createElement("button");
  connectBtn.type = "button";
  connectBtn.className = "primary-action";
  connectBtn.disabled = state.loading;
  connectBtn.textContent = state.status.connected ? "Reconnecter" : "Connecter le compte";
  connectBtn.addEventListener("click", () => actions.connect());
  controls.appendChild(connectBtn);

  const limitInput = document.createElement("input");
  limitInput.type = "number";
  limitInput.className = "crm-search-input";
  limitInput.min = "1";
  limitInput.max = "50";
  limitInput.value = String(state.limit || 50);
  limitInput.addEventListener("change", () => actions.setLimit(Number(limitInput.value || 50)));
  controls.appendChild(limitInput);

  const previewBtn = document.createElement("button");
  previewBtn.type = "button";
  previewBtn.className = "primary-action";
  previewBtn.disabled = state.loading;
  previewBtn.textContent = "Apercu avant import";
  previewBtn.addEventListener("click", () => actions.syncPreview());
  controls.appendChild(previewBtn);

  const globalDecisionSelect = document.createElement("select");
  globalDecisionSelect.className = "crm-search-input";
  [
    { value: "confirm", label: "Appliquer a tous: Confirmer" },
    { value: "create", label: "Appliquer a tous: Creer une fiche" },
    { value: "ignore", label: "Appliquer a tous: Ignorer" }
  ].forEach((opt) => {
    const option = document.createElement("option");
    option.value = opt.value;
    option.textContent = opt.label;
    globalDecisionSelect.appendChild(option);
  });
  controls.appendChild(globalDecisionSelect);

  const applyAllBtn = document.createElement("button");
  applyAllBtn.type = "button";
  applyAllBtn.className = "secondary-action";
  applyAllBtn.disabled = state.loading || !state.preview.runId;
  applyAllBtn.textContent = "Appliquer a tous";
  applyAllBtn.addEventListener("click", () =>
    actions.setGlobalDecision(globalDecisionSelect.value)
  );
  controls.appendChild(applyAllBtn);

  const resetBtn = document.createElement("button");
  resetBtn.type = "button";
  resetBtn.className = "secondary-action";
  resetBtn.disabled = state.loading && !state.preview.runId;
  resetBtn.textContent = "Reinitialiser la liste";
  resetBtn.addEventListener("click", () => actions.resetPreview());
  controls.appendChild(resetBtn);

  const importBtn = document.createElement("button");
  importBtn.type = "button";
  importBtn.className = "secondary-action";
  importBtn.disabled = state.loading || !state.preview.runId;
  importBtn.textContent = "Executer: Importer apres validation";
  importBtn.addEventListener("click", () => actions.importPreview());
  controls.appendChild(importBtn);

  const disconnectBtn = document.createElement("button");
  disconnectBtn.type = "button";
  disconnectBtn.className = "secondary-action";
  disconnectBtn.disabled = state.loading;
  disconnectBtn.textContent = "Deconnecter";
  disconnectBtn.addEventListener("click", () => actions.disconnect());
  controls.appendChild(disconnectBtn);

  wrapper.appendChild(controls);

  if (state.preview.runId) {
    const summary = document.createElement("div");
    summary.className = "wattuneed-sync-summary";
    summary.innerHTML = [
      `SYNCHRONISATION WATTUNEED`,
      `Commandes analysees: ${Number(state.preview.commandesAnalysees || 0)}`,
      `Nouvelles commandes: ${Number(state.preview.nouvellesCommandes || 0)}`,
      `Commandes deja presentes: ${Number(state.preview.commandesDejaPresentes || 0)}`,
      `Clients associes automatiquement: ${Number(state.preview.clientsAssociesAutomatiquement || 0)}`,
      `Associations a verifier: ${Number(state.preview.associationsAVerifier || 0)}`,
      `Nouvelles fiches proposees: ${Number(state.preview.nouvellesFichesProposees || 0)}`,
      `Commandes sans client identifiable: ${Number(state.preview.commandesSansClientIdentifiable || 0)}`,
      `Erreurs: ${Number(state.preview.erreurs || 0)}`
    ].map((line) => `<p>${line}</p>`).join("");
    wrapper.appendChild(summary);

    appendPreviewList(wrapper, "1. ASSOCIATIONS CERTAINES", state.preview.associationsCertaines || [], actions);
    appendPreviewList(wrapper, "2. ASSOCIATIONS A VERIFIER", state.preview.associationsAVerifierList || [], actions);
    appendPreviewList(wrapper, "3. NOUVEAUX CLIENTS PROPOSES", state.preview.nouveauxClientsProposes || [], actions);
    appendPreviewList(wrapper, "4. COMMANDES NON RAPPROCHEES", state.preview.commandesNonRapprochees || [], actions);
  } else {
    const hint = document.createElement("p");
    hint.className = "crm-warning-line";
    hint.textContent = "Les options ligne par ligne s'affichent apres un clic sur \"Apercu avant import\".";
    wrapper.appendChild(hint);
  }

  const table = document.createElement("table");
  table.className = "crm-table";
  table.innerHTML = "<thead><tr><th>Commande</th><th>Date</th><th>Client</th><th>Materiel</th><th>Detail materiel</th><th>Montant</th><th>Statut</th><th>Correspondance</th></tr></thead>";
  const tbody = document.createElement("tbody");
  const rows = Array.isArray(state.orders.rows) ? state.orders.rows : [];
  rows.forEach((row) => {
    const tr = document.createElement("tr");
    const materialDetails = Array.isArray(row.materialDetails) ? row.materialDetails : [];
    const materialDetailLabel = materialDetails.length ? materialDetails.slice(0, 8).join(" | ") : "-";
    [
      safeText(row.supplierOrderReference, "-"),
      formatDateTimeFr(row.orderDate),
      safeText(row.clientLabel, "-"),
      safeText(row.materialSummary, "-"),
      materialDetailLabel,
      row.totalInclTax ?? "-",
      safeText(row.status, "-"),
      safeText(row.matchStatus, "-")
    ].forEach((value) => {
      const td = document.createElement("td");
      td.textContent = String(value);
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  wrapper.appendChild(table);

  container.appendChild(wrapper);
}
