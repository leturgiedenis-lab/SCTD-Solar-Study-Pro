function safeText(value, fallback = "") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function formatDateTimeFr(value) {
  if (!value) return "-";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return safeText(value, "-");
  return parsed.toLocaleString("fr-FR");
}

function decisionLabel(action) {
  if (action === "create") return "Creer nouveau client";
  if (action === "ignore") return "Ignorer";
  return "Associer";
}

function getVisibleRows(state) {
  const source = Array.isArray(state.centerRows) ? state.centerRows : [];
  return source.filter((row) => ["UNMATCHED", "A_VERIFIER", "PROBABLE"].includes(String(row.matchState || row.matchStatus || "").toUpperCase()));
}

function getDecisionForRow(actions, row) {
  const reference = safeText(row.supplierOrderReference, "");
  const existing = actions.getDecision(reference);
  if (existing) return existing;
  if (Number(row.score || 0) >= 95) {
    return { supplierOrderReference: reference, action: "confirm", clientId: row.proposedClientId || null };
  }
  if (Number(row.score || 0) >= 80) {
    return { supplierOrderReference: reference, action: "confirm", clientId: row.proposedClientId || null };
  }
  return { supplierOrderReference: reference, action: "create", clientId: null };
}

function renderDifferences(container, row) {
  const diffs = Array.isArray(row?.differences) ? row.differences : [];
  if (!diffs.length) {
    const empty = document.createElement("p");
    empty.textContent = "Aucune difference detaillee.";
    container.appendChild(empty);
    return;
  }

  const table = document.createElement("table");
  table.className = "crm-table wattuneed-diff-table";
  table.innerHTML = "<thead><tr><th>Champ</th><th>Commande</th><th>Client</th></tr></thead>";
  const tbody = document.createElement("tbody");

  const allowed = ["name", "full_name", "first_name", "last_name", "address", "phone", "email", "amount", "power", "battery"];
  diffs.forEach((line) => {
    const field = String(line?.field || "").toLowerCase();
    if (!allowed.some((token) => field.includes(token))) return;

    const tr = document.createElement("tr");
    [
      String(line?.field || "").replaceAll("_", " "),
      safeText(line?.orderValue, "-"),
      safeText(line?.clientValue, "-")
    ].forEach((value) => {
      const td = document.createElement("td");
      td.textContent = String(value);
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });

  table.appendChild(tbody);
  container.appendChild(table);
}

function renderAiPanel(container, detailsPayload) {
  if (!detailsPayload) return;

  const panel = document.createElement("div");
  panel.className = "wattuneed-ai-box";

  const h5 = document.createElement("h5");
  h5.textContent = "IA";
  panel.appendChild(h5);

  const why = document.createElement("p");
  why.textContent = `Pourquoi cette commande n'est pas reconnue ? ${safeText(detailsPayload.whyNotAssociated, "Score insuffisant ou champs divergents")}`;
  panel.appendChild(why);

  const best = detailsPayload.bestCandidate || null;
  const bestLine = document.createElement("p");
  bestLine.textContent = best
    ? `Quel est le meilleur client ? ${safeText(best.clientLabel, "Client")} (${Number(best.score || 0)}%)`
    : "Quel est le meilleur client ? Aucun candidat";
  panel.appendChild(bestLine);

  const diffLine = document.createElement("p");
  diffLine.textContent = `Quels champs different ? ${Array.isArray(detailsPayload.differences) ? detailsPayload.differences.length : 0} champ(s)`;
  panel.appendChild(diffLine);

  const gaps = Array.isArray(detailsPayload.materialGap) ? detailsPayload.materialGap : [];
  if (gaps.length) {
    const title = document.createElement("p");
    title.textContent = "Comparaison materiel (Prevu / Commande / Recu / Pose):";
    panel.appendChild(title);

    const table = document.createElement("table");
    table.className = "crm-table wattuneed-gap-table";
    table.innerHTML = "<thead><tr><th>Produit</th><th>Prevu</th><th>Commande</th><th>Recu</th><th>Pose</th><th>Ecart</th></tr></thead>";
    const tbody = document.createElement("tbody");

    gaps.slice(0, 12).forEach((line) => {
      const tr = document.createElement("tr");
      [
        safeText(line.product, "-"),
        Number(line.planned || 0),
        Number(line.ordered || 0),
        Number(line.received || 0),
        Number(line.installed || 0),
        Number(line.deltaPlannedVsOrdered || 0)
      ].forEach((value) => {
        const td = document.createElement("td");
        td.textContent = String(value);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });

    table.appendChild(tbody);
    panel.appendChild(table);
  }

  container.appendChild(panel);
}

function renderDashboard(wrapper, state) {
  const d = state.centerDashboard || {};
  const box = document.createElement("div");
  box.className = "wattuneed-center-dashboard";

  [
    `Commandes reconnues: ${Number(d.recognized || 0)}`,
    `Commandes a verifier: ${Number(d.toReview || 0)}`,
    `Commandes non reconnues: ${Number(d.unrecognized || 0)}`,
    `Taux de reconnaissance: ${Number(d.recognitionRate || 0)}%`,
    `Objectif >95%: ${d.target95 ? "ATTEINT" : "EN COURS"}`
  ].forEach((line) => {
    const p = document.createElement("p");
    p.textContent = line;
    box.appendChild(p);
  });

  wrapper.appendChild(box);
}

function renderCenterTable(wrapper, state, actions) {
  const rows = getVisibleRows(state);
  const section = document.createElement("section");
  section.className = "wattuneed-center-table-wrap";

  const h4 = document.createElement("h4");
  h4.textContent = `Centre de rapprochement (${rows.length})`;
  section.appendChild(h4);

  if (!rows.length) {
    const empty = document.createElement("p");
    empty.textContent = "Aucune commande UNMATCHED / A_VERIFIER / PROBABLE.";
    section.appendChild(empty);
    wrapper.appendChild(section);
    return;
  }

  const table = document.createElement("table");
  table.className = "crm-table wattuneed-center-table";
  table.innerHTML = "<thead><tr><th>Reference</th><th>Date</th><th>Fournisseur</th><th>Montant</th><th>Etat livraison</th><th>Etat paiement</th><th>Nb articles</th><th>Suggestions</th><th>Actions</th></tr></thead>";
  const tbody = document.createElement("tbody");

  rows.forEach((row) => {
    const tr = document.createElement("tr");

    const suggestions = Array.isArray(row.suggestions) ? row.suggestions.slice(0, 3) : [];
    const suggestionsLabel = suggestions.length
      ? suggestions.map((s, idx) => `${idx + 1}. ${safeText(s.clientLabel, "Client")} (${Number(s.score || 0)}%)`).join(" | ")
      : "Aucune suggestion";

    [
      safeText(row.supplierOrderReference, "-"),
      formatDateTimeFr(row.orderDate),
      safeText(row.supplierName, "Wattuneed"),
      row.totalInclTax ?? "-",
      safeText(row.deliveryState, "-"),
      safeText(row.paymentState, "-"),
      Number(row.itemsCount || 0),
      suggestionsLabel
    ].forEach((value) => {
      const td = document.createElement("td");
      td.textContent = String(value);
      tr.appendChild(td);
    });

    const actionTd = document.createElement("td");
    actionTd.className = "wattuneed-center-actions";
    const reference = safeText(row.supplierOrderReference, "");
    const decision = getDecisionForRow(actions, row);

    const btnAssociate = document.createElement("button");
    btnAssociate.type = "button";
    btnAssociate.className = "primary-action";
    btnAssociate.textContent = "Associer";
    btnAssociate.addEventListener("click", () => {
      actions.setDecision(reference, {
        supplierOrderReference: reference,
        action: "confirm",
        clientId: row.proposedClientId || null
      });
    });

    const btnCreate = document.createElement("button");
    btnCreate.type = "button";
    btnCreate.className = "secondary-action";
    btnCreate.textContent = "Creer nouveau client";
    btnCreate.addEventListener("click", () => {
      actions.setDecision(reference, {
        supplierOrderReference: reference,
        action: "create",
        clientId: null
      });
    });

    const btnIgnore = document.createElement("button");
    btnIgnore.type = "button";
    btnIgnore.className = "secondary-action";
    btnIgnore.textContent = "Ignorer";
    btnIgnore.addEventListener("click", () => {
      actions.setDecision(reference, {
        supplierOrderReference: reference,
        action: "ignore",
        clientId: null
      });
    });

    const btnOrder = document.createElement("button");
    btnOrder.type = "button";
    btnOrder.className = "secondary-action";
    btnOrder.textContent = "Voir commande";
    btnOrder.addEventListener("click", () => {
      actions.openMatchDetails(reference);
    });

    const btnClient = document.createElement("button");
    btnClient.type = "button";
    btnClient.className = "secondary-action";
    btnClient.textContent = "Voir client";
    btnClient.addEventListener("click", () => {
      if (row.proposedClientId) {
        actions.openMatchDetails(reference);
      }
    });

    actionTd.appendChild(btnAssociate);
    actionTd.appendChild(btnCreate);
    actionTd.appendChild(btnIgnore);
    actionTd.appendChild(btnOrder);
    actionTd.appendChild(btnClient);

    if (Number(row.score || 0) >= 95) {
      const autoBtn = document.createElement("button");
      autoBtn.type = "button";
      autoBtn.className = "primary-action";
      autoBtn.textContent = "Associer automatiquement";
      autoBtn.addEventListener("click", () => {
        actions.setDecision(reference, {
          supplierOrderReference: reference,
          action: "confirm",
          clientId: row.proposedClientId || null
        });
      });
      actionTd.appendChild(autoBtn);
    } else {
      const note = document.createElement("small");
      note.className = "crm-module-counter";
      note.textContent = "Validation utilisateur obligatoire";
      actionTd.appendChild(note);
    }

    const current = document.createElement("small");
    current.className = "crm-module-counter";
    current.textContent = `Decision: ${decisionLabel(decision.action)}`;
    actionTd.appendChild(current);

    tr.appendChild(actionTd);
    tbody.appendChild(tr);

    const detailsTr = document.createElement("tr");
    detailsTr.className = "wattuneed-center-details-row";
    const detailsTd = document.createElement("td");
    detailsTd.colSpan = 9;

    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = `Details ${reference}: differences + IA`;
    details.appendChild(summary);

    renderDifferences(details, row);
    renderAiPanel(details, state.matchDetailsByRef?.[reference]);

    const aiButtons = document.createElement("div");
    aiButtons.className = "wattuneed-ai-questions";
    [
      "Pourquoi cette commande n'est pas reconnue ?",
      "Quel est le meilleur client ?",
      "Quels champs different ?"
    ].forEach((label) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "secondary-action";
      btn.textContent = label;
      btn.addEventListener("click", () => actions.openMatchDetails(reference));
      aiButtons.appendChild(btn);
    });
    details.appendChild(aiButtons);

    detailsTd.appendChild(details);
    detailsTr.appendChild(detailsTd);
    tbody.appendChild(detailsTr);
  });

  table.appendChild(tbody);
  section.appendChild(table);
  wrapper.appendChild(section);
}

function renderJournal(wrapper, state) {
  const journalRows = Array.isArray(state.journalRows) ? state.journalRows : [];
  const section = document.createElement("section");
  section.className = "wattuneed-journal";

  const h4 = document.createElement("h4");
  h4.textContent = `Journal (${journalRows.length})`;
  section.appendChild(h4);

  if (!journalRows.length) {
    const empty = document.createElement("p");
    empty.textContent = "Aucun evenement de journal.";
    section.appendChild(empty);
    wrapper.appendChild(section);
    return;
  }

  const table = document.createElement("table");
  table.className = "crm-table";
  table.innerHTML = "<thead><tr><th>Date</th><th>Utilisateur</th><th>Reference</th><th>Ancienne association</th><th>Nouvelle association</th><th>Raison</th></tr></thead>";

  const tbody = document.createElement("tbody");
  journalRows.forEach((row) => {
    const tr = document.createElement("tr");
    [
      formatDateTimeFr(row.date),
      safeText(row.utilisateur, "-") ,
      safeText(row.reference, "-"),
      safeText(row.ancienneAssociation, "-"),
      safeText(row.nouvelleAssociation, "-"),
      safeText(row.raison, "-")
    ].forEach((value) => {
      const td = document.createElement("td");
      td.textContent = String(value);
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });

  table.appendChild(tbody);
  section.appendChild(table);
  wrapper.appendChild(section);
}

export function renderWattuneedIntegrationV1(container, state, actions) {
  const wrapper = document.createElement("section");
  wrapper.className = "crm-module-view wattuneed-integration";

  const title = document.createElement("h3");
  title.textContent = "Centre de rapprochement";
  wrapper.appendChild(title);

  const status = document.createElement("div");
  status.className = "crm-billing-summary";
  [
    `Connexion: ${state.status.connected ? "Connecte" : "Deconnecte"}`,
    `Compte: ${safeText(state.status.accountLabel, "-")}`,
    `Derniere synchro: ${formatDateTimeFr(state.status.lastSuccessfulSyncAt)}`,
    `Commandes visibles: ${getVisibleRows(state).length}`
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
  connectBtn.textContent = state.status.connected ? "Reconnecter" : "Connecter";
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

  const analyzeBtn = document.createElement("button");
  analyzeBtn.type = "button";
  analyzeBtn.className = "primary-action";
  analyzeBtn.disabled = state.loading;
  analyzeBtn.textContent = "Importer / analyser";
  analyzeBtn.addEventListener("click", () => actions.syncPreview());
  controls.appendChild(analyzeBtn);

  const executeBtn = document.createElement("button");
  executeBtn.type = "button";
  executeBtn.className = "secondary-action";
  executeBtn.disabled = state.loading || !state.preview.runId;
  executeBtn.textContent = "Executer validations";
  executeBtn.addEventListener("click", () => actions.importPreview());
  controls.appendChild(executeBtn);

  const refreshBtn = document.createElement("button");
  refreshBtn.type = "button";
  refreshBtn.className = "secondary-action";
  refreshBtn.disabled = state.loading;
  refreshBtn.textContent = "Rafraichir centre";
  refreshBtn.addEventListener("click", () => actions.refreshCenter());
  controls.appendChild(refreshBtn);

  const disconnectBtn = document.createElement("button");
  disconnectBtn.type = "button";
  disconnectBtn.className = "secondary-action";
  disconnectBtn.disabled = state.loading;
  disconnectBtn.textContent = "Deconnecter";
  disconnectBtn.addEventListener("click", () => actions.disconnect());
  controls.appendChild(disconnectBtn);

  wrapper.appendChild(controls);

  renderDashboard(wrapper, state);
  renderCenterTable(wrapper, state, actions);
  renderJournal(wrapper, state);

  container.appendChild(wrapper);
}
