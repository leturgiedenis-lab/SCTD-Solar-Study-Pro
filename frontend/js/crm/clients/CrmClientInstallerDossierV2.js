function safeText(value, fallback = "-") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function formatDateFr(value) {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return safeText(value, "-");
  return d.toLocaleString("fr-FR");
}

function renderMaterialComparison(container, comparison) {
  const block = document.createElement("section");
  block.className = "crm-client-folder-panel-v1";
  block.innerHTML = "<h5>Comparaison matériel Prévu → Commandé → Livré → Posé</h5>";

  const table = document.createElement("table");
  table.className = "crm-table";
  table.innerHTML = "<thead><tr><th>Ligne</th><th>Prévu</th><th>Commandé</th><th>Livré</th><th>Posé</th></tr></thead>";
  const tbody = document.createElement("tbody");

  const keys = Array.from(new Set([
    ...Object.keys(comparison?.planned || {}),
    ...Object.keys(comparison?.ordered || {}),
    ...Object.keys(comparison?.delivered || {}),
    ...Object.keys(comparison?.installed || {})
  ]));

  keys.forEach((key) => {
    const tr = document.createElement("tr");
    [
      key,
      Number(comparison?.planned?.[key] || 0),
      Number(comparison?.ordered?.[key] || 0),
      Number(comparison?.delivered?.[key] || 0),
      Number(comparison?.installed?.[key] || 0)
    ].forEach((value) => {
      const td = document.createElement("td");
      td.textContent = String(value);
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });

  table.appendChild(tbody);
  block.appendChild(table);

  const alerts = document.createElement("p");
  alerts.textContent = `Manquant: ${Number((comparison?.missing || []).length)} | Supplémentaire: ${Number((comparison?.supplementary || []).length)} | Différent: ${Number((comparison?.different || []).length)}`;
  block.appendChild(alerts);

  container.appendChild(block);
}

function renderChecklist(container, dossier, actions) {
  const block = document.createElement("section");
  block.className = "crm-client-folder-panel-v1";
  block.innerHTML = "<h5>Checklist pose</h5>";

  const list = document.createElement("div");
  const checks = Array.isArray(dossier?.checklist) ? dossier.checklist : [];
  checks.forEach((row) => {
    const line = document.createElement("label");
    line.style.display = "block";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = Boolean(row.checked);
    checkbox.addEventListener("change", () => {
      row.checked = checkbox.checked;
    });
    line.appendChild(checkbox);
    const text = document.createElement("span");
    text.textContent = ` ${safeText(row.label, row.key)}`;
    line.appendChild(text);
    list.appendChild(line);
  });
  block.appendChild(list);

  const save = document.createElement("button");
  save.type = "button";
  save.className = "primary-action";
  save.textContent = "Enregistrer checklist";
  save.addEventListener("click", () => actions.updateChecklist(checks));
  block.appendChild(save);

  container.appendChild(block);
}

export function renderCrmClientInstallerDossierV2(container, folder, state, actions) {
  const panel = document.createElement("section");
  panel.className = "crm-client-folder-panel-v1";
  panel.innerHTML = "<h4>Dossier Poseur V2</h4>";

  const controls = document.createElement("div");
  controls.className = "crm-bottom-actions";

  const generateBtn = document.createElement("button");
  generateBtn.type = "button";
  generateBtn.className = "primary-action";
  generateBtn.textContent = "Générer le dossier poseur";
  generateBtn.addEventListener("click", () => actions.generate());
  controls.appendChild(generateBtn);

  const exportPdfBtn = document.createElement("button");
  exportPdfBtn.type = "button";
  exportPdfBtn.className = "secondary-action";
  exportPdfBtn.textContent = "Exporter PDF";
  exportPdfBtn.addEventListener("click", () => actions.exportDossier("pdf"));
  controls.appendChild(exportPdfBtn);

  const exportZipBtn = document.createElement("button");
  exportZipBtn.type = "button";
  exportZipBtn.className = "secondary-action";
  exportZipBtn.textContent = "Exporter ZIP";
  exportZipBtn.addEventListener("click", () => actions.exportDossier("zip"));
  controls.appendChild(exportZipBtn);

  const queueOfflineBtn = document.createElement("button");
  queueOfflineBtn.type = "button";
  queueOfflineBtn.className = "secondary-action";
  queueOfflineBtn.textContent = "Stocker hors ligne";
  queueOfflineBtn.addEventListener("click", () => actions.queueOffline());
  controls.appendChild(queueOfflineBtn);

  const syncOfflineBtn = document.createElement("button");
  syncOfflineBtn.type = "button";
  syncOfflineBtn.className = "secondary-action";
  syncOfflineBtn.textContent = "Synchroniser hors ligne";
  syncOfflineBtn.addEventListener("click", () => actions.syncOffline());
  controls.appendChild(syncOfflineBtn);

  panel.appendChild(controls);

  if (state.message) {
    const msg = document.createElement("p");
    msg.className = state.error ? "crm-warning-line" : "crm-success-line";
    msg.textContent = state.message;
    panel.appendChild(msg);
  }

  const dossier = state.dossier || null;
  if (!dossier || !dossier.meta || !dossier.meta.version) {
    const empty = document.createElement("p");
    empty.textContent = dossier?.warning || "Aucun dossier généré pour ce client.";
    panel.appendChild(empty);
    container.appendChild(panel);
    return;
  }

  const summary = document.createElement("div");
  summary.className = "crm-billing-summary";
  [
    `Version: ${Number(dossier.meta.version || 0)}`,
    `Déclencheur: ${safeText(dossier.meta.generationTrigger, "-")}`,
    `Généré le: ${formatDateFr(dossier.meta.generatedAt)}`,
    `Client: ${safeText(dossier.client?.name, "-")}`,
    `Adresse: ${safeText(dossier.client?.address, "-")}`,
    `Téléphone: ${safeText(dossier.client?.phone, "-")}`,
    `Date chantier: ${formatDateFr(dossier.site?.date)}`,
    `Heure: ${safeText(dossier.site?.time, "-")}`,
    `Durée estimée: ${safeText(dossier.site?.estimatedDurationHours, "-")}`,
    `Équipe: ${safeText(dossier.site?.team, "-")}`,
    `Véhicule: ${safeText(dossier.site?.vehicle, "-")}`,
    `QR Code: ${safeText(dossier.signatures?.qrCode, "-")}`
  ].forEach((line) => {
    const p = document.createElement("p");
    p.textContent = line;
    summary.appendChild(p);
  });
  panel.appendChild(summary);

  const materialSection = document.createElement("section");
  materialSection.className = "crm-client-folder-panel-v1";
  materialSection.innerHTML = "<h5>Matériel (lignes détaillées Wattuneed)</h5>";

  const materialTable = document.createElement("table");
  materialTable.className = "crm-table";
  materialTable.innerHTML = "<thead><tr><th>Photo</th><th>Référence</th><th>Désignation</th><th>Quantité</th><th>Statut</th></tr></thead>";
  const materialBody = document.createElement("tbody");
  (dossier.material?.lines || []).forEach((line) => {
    const tr = document.createElement("tr");
    const photoTd = document.createElement("td");
    if (line.photo) {
      const img = document.createElement("img");
      img.src = String(line.photo);
      img.width = 40;
      img.height = 40;
      img.alt = safeText(line.designation, "produit");
      photoTd.appendChild(img);
    } else {
      photoTd.textContent = "-";
    }
    tr.appendChild(photoTd);

    [
      safeText(line.reference, "-"),
      safeText(line.designation, "-"),
      Number(line.quantityOrdered || 0),
      safeText(line.status, "-")
    ].forEach((value) => {
      const td = document.createElement("td");
      td.textContent = String(value);
      tr.appendChild(td);
    });
    materialBody.appendChild(tr);
  });
  materialTable.appendChild(materialBody);
  materialSection.appendChild(materialTable);
  panel.appendChild(materialSection);

  renderMaterialComparison(panel, dossier.material?.comparison || {});
  renderChecklist(panel, dossier, actions);

  const history = document.createElement("section");
  history.className = "crm-client-folder-panel-v1";
  history.innerHTML = "<h5>Historique dossier poseur</h5>";
  const ul = document.createElement("ul");
  (state.history || []).forEach((row) => {
    const li = document.createElement("li");
    li.textContent = `${formatDateFr(row.createdAt)} | ${safeText(row.eventType)} | ${safeText(row.actorUser)}`;
    ul.appendChild(li);
  });
  if (!ul.children.length) {
    const li = document.createElement("li");
    li.textContent = "Aucun événement.";
    ul.appendChild(li);
  }
  history.appendChild(ul);
  panel.appendChild(history);

  container.appendChild(panel);
}
