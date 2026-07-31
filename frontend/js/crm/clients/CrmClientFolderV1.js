function clearElement(element) {
  while (element.firstChild) {
    element.removeChild(element.firstChild);
  }
}

function safeText(value, fallback = "-") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function formatDateFr(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return safeText(value, "-");
  return date.toLocaleString("fr-FR");
}

function toObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function toArray(value) {
  return Array.isArray(value) ? value : [];
}

function headersV2() {
  return {
    "Content-Type": "application/json",
    "X-SCTD-User-Id": "crm-ui",
    "X-SCTD-Permissions": "crm.clients.read,crm.clients.update,supplier.wattuneed.read"
  };
}

async function patchSheetTabV2(projectId, tabKey, payload) {
  const response = await fetch(`/api/extensions/crm-v2/projects/${encodeURIComponent(projectId)}/client-sheet/${encodeURIComponent(tabKey)}`, {
    method: "PATCH",
    headers: headersV2(),
    body: JSON.stringify({ actor: "crm-ui", payload: payload || {} })
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(String(body?.detail || `HTTP ${response.status}`));
  }
  return body;
}

async function loadSingleLineTwinV2(projectId, rebuild = false) {
  const response = await fetch(`/api/extensions/single-line-v2/projects/${encodeURIComponent(projectId)}/digital-twin?rebuild=${rebuild ? "true" : "false"}`, {
    method: "GET",
    headers: headersV2()
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(String(body?.detail || `HTTP ${response.status}`));
  }
  return body;
}

function createKvGrid(entries) {
  const wrap = document.createElement("div");
  wrap.className = "crm-sheet-kv-grid-v2";
  entries.forEach(([label, value]) => {
    const row = document.createElement("div");
    row.className = "crm-sheet-kv-row-v2";
    const left = document.createElement("strong");
    left.textContent = label;
    const right = document.createElement("span");
    right.textContent = safeText(value, "-");
    row.appendChild(left);
    row.appendChild(right);
    wrap.appendChild(row);
  });
  return wrap;
}

function aiSummaryV2(sheet, folder) {
  const state = toObject(folder?.projectState);
  const data = toObject(sheet?.data);
  const client = toObject(data.client);
  const quotation = toObject(data.quotation);
  const wattuneed = toObject(data.wattuneed);
  const payments = toObject(data.payments);
  const planning = toObject(data.planning);
  const sav = toObject(data.sav);

  const blockers = [];
  if (!toArray(quotation.items).length && Number(quotation.totalTtc || 0) <= 0) blockers.push("Devis non généré");
  if (!toArray(wattuneed.orders).length) blockers.push("Commande Wattuneed absente");
  if (Number(payments.remaining || payments.remainingToPay || 0) > 0) blockers.push("Paiement restant");
  if (!planning.date && !planning.nextDate) blockers.push("Planning non confirmé");

  const nextAction = blockers.length ? blockers[0] : "Dossier prêt pour la prochaine étape.";
  const resume = [
    `Client: ${safeText(client.fullName || `${client.firstName || ""} ${client.lastName || ""}`.trim(), "-")}`,
    `Projet: ${safeText(sheet?.projectReference || folder?.projectReference, "-")}`,
    `Statut: ${safeText(toObject(state.metadata).projectStatus || sheet?.header?.status, "-")}`,
    `Montant devis TTC: ${Number(quotation.totalTtc || quotation.ttc || 0).toLocaleString("fr-FR")} EUR`,
    `Reste à payer: ${Number(payments.remaining || payments.remainingToPay || 0).toLocaleString("fr-FR")} EUR`,
    `SAV: ${toArray(sav.tickets).length} ticket(s)`,
    `Points bloquants: ${blockers.length ? blockers.join(" | ") : "Aucun"}`,
    `Prochaine action: ${nextAction}`
  ];
  return { text: resume.join("\n"), blockers, nextAction };
}

export function renderCrmClientFolderV1(container, folder, actions) {
  const sheet = toObject(folder?.erpSheetV2);
  const tabs = toArray(sheet.tabs);
  const data = toObject(sheet.data);
  const header = toObject(sheet.header);
  const sidebar = toObject(sheet.sidebar);

  const localState = {
    activeTab: tabs[0]?.key || "client",
    message: "",
    error: false,
    twin: null,
    aiText: ""
  };

  const wrapper = document.createElement("section");
  wrapper.className = "crm-client-sheet-v2";

  function setMessage(message, isError = false) {
    localState.message = String(message || "");
    localState.error = Boolean(isError);
  }

  function getTabPayload(tabKey) {
    return toObject(data[tabKey]);
  }

  function renderTabEditor(target, tabKey, payload) {
    const block = document.createElement("section");
    block.className = "crm-sheet-editor-v2";

    const title = document.createElement("h5");
    title.textContent = "Synchronisation ProjectState";
    block.appendChild(title);

    const textarea = document.createElement("textarea");
    textarea.className = "crm-sheet-json-editor-v2";
    textarea.value = JSON.stringify(payload || {}, null, 2);
    block.appendChild(textarea);

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "primary-action";
    saveBtn.textContent = "Enregistrer et synchroniser";
    saveBtn.addEventListener("click", async () => {
      try {
        const parsed = JSON.parse(textarea.value || "{}");
        await patchSheetTabV2(folder.projectId, tabKey, parsed);
        setMessage(`Onglet ${tabKey} synchronisé via ProjectState.`);
        render();
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Erreur de synchronisation.", true);
        render();
      }
    });
    block.appendChild(saveBtn);

    target.appendChild(block);
  }

  function renderSingleLineTab(target, payload) {
    const versionInfo = toObject(payload);
    const versions = toArray(versionInfo.versions);
    const activeVersion = Number(versionInfo.activeVersion || 0);
    const latest = versions.length ? versions[versions.length - 1] : null;

    target.appendChild(createKvGrid([
      ["Version active", activeVersion || "-"],
      ["Dernière reconstruction", latest?.at || versionInfo.lastBuiltAt || "-"],
      ["Signature source", versionInfo.sourceSignature || "-"],
      ["Validation", latest?.snapshot?.validation?.valid === false ? "Erreur" : "OK"],
      ["Alertes", (latest?.snapshot?.validation?.errors || []).join(" | ") || "Aucune"]
    ]));

    const actionsBar = document.createElement("div");
    actionsBar.className = "crm-bottom-actions";
    const regen = document.createElement("button");
    regen.type = "button";
    regen.className = "secondary-action";
    regen.textContent = "Régénérer";
    regen.addEventListener("click", async () => {
      try {
        localState.twin = await loadSingleLineTwinV2(folder.projectId, true);
        setMessage("Schéma unifilaire régénéré.");
        render();
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Erreur régénération schéma.", true);
        render();
      }
    });
    actionsBar.appendChild(regen);

    const exportBtn = document.createElement("button");
    exportBtn.type = "button";
    exportBtn.className = "secondary-action";
    exportBtn.textContent = "Exporter";
    exportBtn.addEventListener("click", async () => {
      try {
        const twin = localState.twin || await loadSingleLineTwinV2(folder.projectId, false);
        const svg = twin?.exports?.svg?.contentBase64 || "";
        if (!svg) {
          setMessage("Aucun export SVG disponible.", true);
        } else {
          setMessage("Exports disponibles: SVG/PDF/PNG/DXF.");
        }
        render();
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Erreur export schéma.", true);
        render();
      }
    });
    actionsBar.appendChild(exportBtn);

    const compare = document.createElement("button");
    compare.type = "button";
    compare.className = "secondary-action";
    compare.textContent = "Comparer devis";
    compare.addEventListener("click", async () => {
      try {
        const twin = localState.twin || await loadSingleLineTwinV2(folder.projectId, false);
        const gaps = toArray(twin?.consistency?.mismatches || []);
        setMessage(gaps.length ? `Écarts détectés: ${gaps.length}` : "Aucun écart entre devis et schéma.", gaps.length > 0);
        render();
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Erreur comparaison devis.", true);
        render();
      }
    });
    actionsBar.appendChild(compare);

    target.appendChild(actionsBar);

    const svgWrap = document.createElement("div");
    svgWrap.className = "crm-sheet-svg-preview-v2";
    if (localState.twin?.svg) {
      svgWrap.innerHTML = localState.twin.svg;
    } else {
      svgWrap.innerHTML = "<p>Aperçu SVG: utilisez Régénérer pour charger le schéma officiel.</p>";
    }
    target.appendChild(svgWrap);
  }

  function renderAssistantTab(target) {
    const panel = document.createElement("section");
    panel.className = "crm-sheet-panel-v2";
    panel.innerHTML = "<h4>Assistant IA</h4>";

    const questionList = document.createElement("ul");
    [
      "Résumé du dossier",
      "Points bloquants",
      "Matériel manquant",
      "Paiements",
      "Planning",
      "SAV",
      "Prochaine action"
    ].forEach((item) => {
      const li = document.createElement("li");
      li.textContent = item;
      questionList.appendChild(li);
    });
    panel.appendChild(questionList);

    const explainBtn = document.createElement("button");
    explainBtn.type = "button";
    explainBtn.className = "primary-action";
    explainBtn.textContent = "Expliquer ce dossier";
    explainBtn.addEventListener("click", () => {
      localState.aiText = aiSummaryV2(sheet, folder).text;
      render();
    });
    panel.appendChild(explainBtn);

    const answer = document.createElement("pre");
    answer.className = "crm-sheet-ai-answer-v2";
    answer.textContent = localState.aiText || "Cliquez sur Expliquer ce dossier pour générer un résumé complet.";
    panel.appendChild(answer);

    target.appendChild(panel);
  }

  function renderTabContent(contentHost) {
    const tabKey = localState.activeTab;
    const payload = getTabPayload(tabKey);

    const panel = document.createElement("section");
    panel.className = "crm-sheet-panel-v2";
    panel.innerHTML = `<h4>${safeText(tabs.find((tab) => tab.key === tabKey)?.label, tabKey)}</h4>`;

    if (tabKey === "client") {
      panel.appendChild(createKvGrid([
        ["Coordonnées", payload.fullName || `${payload.firstName || ""} ${payload.lastName || ""}`.trim()],
        ["Adresse", payload.address || payload.fullAddress || "-"],
        ["Téléphone", payload.phone || "-"],
        ["Email", payload.email || "-"],
        ["Consommation", payload.annualConsumptionKwh || payload.consumption || "-"],
        ["Compteur", payload.meterType || payload.meter || "-"],
        ["GPS", JSON.stringify(payload.gps || {})],
        ["Notes", payload.notes || "-"]
      ]));
    } else if (tabKey === "study") {
      panel.appendChild(createKvGrid([
        ["Toiture", payload.roof || payload.toiture || "-"],
        ["Orientation", payload.orientation || "-"],
        ["Pente", payload.pente || payload.tilt || "-"],
        ["Surface", payload.surface || "-"],
        ["Masques", JSON.stringify(payload.masks || payload.masques || [])],
        ["Production", payload.production || payload.annualProductionKwh || "-"],
        ["Carte", payload.map || payload.capture || "Source ProjectState"]
      ]));
    } else if (tabKey === "layout") {
      panel.appendChild(createKvGrid([
        ["Capture", payload.capture || payload.layoutCapture || "-"],
        ["Nombre panneaux", payload.panelCount || payload.panelsCount || "-"],
        ["Dimensions", payload.panelDimensions || "-"],
        ["Espacement", payload.spacing || "-"],
        ["Orientation", payload.orientation || "-"],
        ["Rotation", payload.rotation || "-"],
        ["Edition directe", "Disponible via synchronisation JSON"]
      ]));
    } else if (tabKey === "quotation") {
      panel.appendChild(createKvGrid([
        ["Version", payload.version || "-"],
        ["Montant HT", payload.totalHt || payload.ht || "-"],
        ["TVA", payload.totalVat || payload.vat || "-"],
        ["TTC", payload.totalTtc || payload.ttc || "-"],
        ["Signature", payload.signed ? "Oui" : "Non"],
        ["Historique", JSON.stringify(payload.history || [])]
      ]));

      const openQuote = document.createElement("button");
      openQuote.type = "button";
      openQuote.className = "secondary-action";
      openQuote.textContent = "Ouvrir devis";
      openQuote.addEventListener("click", () => {
        setMessage("Ouverture devis: utilisez le module Étude/Devis pour édition détaillée.");
        render();
      });
      panel.appendChild(openQuote);
    } else if (tabKey === "singleLine") {
      renderSingleLineTab(panel, payload);
    } else if (tabKey === "wattuneed") {
      panel.appendChild(createKvGrid([
        ["Commande", payload.orderReference || payload.reference || "-"],
        ["État", payload.status || "-"],
        ["Paiement", payload.paymentStatus || "-"],
        ["Livraison", payload.deliveryStatus || "-"],
        ["Suivi", payload.tracking || "-"],
        ["Matériel", JSON.stringify(payload.items || payload.lines || [])],
        ["Rapprochement", JSON.stringify(payload.reconciliation || {})]
      ]));
    } else if (tabKey === "material") {
      panel.appendChild(createKvGrid([
        ["Prévu", JSON.stringify(payload.planned || {})],
        ["Commandé", JSON.stringify(payload.ordered || {})],
        ["Livré", JSON.stringify(payload.delivered || {})],
        ["Posé", JSON.stringify(payload.installed || {})],
        ["Manquant", JSON.stringify(payload.missing || [])],
        ["Supplémentaire", JSON.stringify(payload.supplementary || [])],
        ["Différent", JSON.stringify(payload.different || [])]
      ]));
    } else if (tabKey === "installer") {
      panel.appendChild(createKvGrid([
        ["Equipe", payload.team || "-"],
        ["Date", payload.date || "-"],
        ["Documents", JSON.stringify(payload.documents || [])],
        ["Checklist", JSON.stringify(payload.checklist || [])],
        ["Photos", JSON.stringify(payload.photos || [])],
        ["Signatures", JSON.stringify(payload.signatures || {})]
      ]));
    } else if (tabKey === "planning") {
      panel.appendChild(createKvGrid([
        ["Calendrier", payload.calendar || "-"],
        ["Pose", payload.installation || payload.date || "-"],
        ["Technicien", payload.technician || payload.team || "-"],
        ["Véhicule", payload.vehicle || "-"],
        ["Confirmation client", payload.clientConfirmation ? "Oui" : "Non"]
      ]));
    } else if (tabKey === "billing") {
      panel.appendChild(createKvGrid([
        ["Devis", JSON.stringify(payload.quotes || payload.quote || [])],
        ["Factures", JSON.stringify(payload.invoices || [])],
        ["Acompte", payload.deposit || "-"],
        ["Solde", payload.balance || "-"],
        ["TVA", JSON.stringify(payload.vat || {})],
        ["Avoirs", JSON.stringify(payload.creditNotes || [])]
      ]));
    } else if (tabKey === "payments") {
      panel.appendChild(createKvGrid([
        ["Historique", JSON.stringify(payload.entries || payload.history || [])],
        ["Montants", JSON.stringify(payload.amounts || {})],
        ["Reste", payload.remaining || payload.remainingToPay || "-"],
        ["Relances", JSON.stringify(payload.reminders || [])],
        ["Justificatifs", JSON.stringify(payload.proofs || [])]
      ]));
    } else if (tabKey === "sav") {
      panel.appendChild(createKvGrid([
        ["Tickets", JSON.stringify(payload.tickets || [])],
        ["Historique", JSON.stringify(payload.history || [])],
        ["Photos", JSON.stringify(payload.photos || [])],
        ["Interventions", JSON.stringify(payload.interventions || [])],
        ["Résolution", JSON.stringify(payload.resolutions || payload.resolution || [])]
      ]));
    } else if (tabKey === "documents") {
      panel.appendChild(createKvGrid([
        ["Devis", JSON.stringify(payload.quotes || [])],
        ["Rapports", JSON.stringify(payload.reports || [])],
        ["Schémas", JSON.stringify(payload.diagrams || [])],
        ["Factures", JSON.stringify(payload.invoices || [])],
        ["Garanties", JSON.stringify(payload.warranties || [])],
        ["Photos", JSON.stringify(payload.photos || [])],
        ["Commandes", JSON.stringify(payload.orders || [])],
        ["Poseur", JSON.stringify(payload.installer || [])],
        ["SAV", JSON.stringify(payload.sav || [])]
      ]));
    } else if (tabKey === "history") {
      const timeline = toArray(folder?.timeline);
      const ul = document.createElement("ul");
      timeline.slice(0, 200).forEach((row) => {
        const li = document.createElement("li");
        li.textContent = `${formatDateFr(row.at || row.date)} | ${safeText(row.eventType || row.action)} | ${safeText(row.sourceModule || row.source)}`;
        ul.appendChild(li);
      });
      if (!ul.children.length) {
        const li = document.createElement("li");
        li.textContent = "Aucun événement.";
        ul.appendChild(li);
      }
      panel.appendChild(ul);
    } else if (tabKey === "assistantIa") {
      renderAssistantTab(panel);
    }

    if (tabKey !== "assistantIa") {
      renderTabEditor(panel, tabKey, payload);
    }

    contentHost.appendChild(panel);
  }

  function render() {
    clearElement(wrapper);

    const headerBlock = document.createElement("header");
    headerBlock.className = "crm-sheet-header-v2";

    const avatar = document.createElement("div");
    avatar.className = "crm-sheet-avatar-v2";
    if (header.photo) {
      avatar.innerHTML = `<img src="${String(header.photo)}" alt="Photo client">`;
    } else {
      avatar.textContent = "CL";
    }

    const identity = document.createElement("div");
    identity.className = "crm-sheet-identity-v2";
    identity.innerHTML = `<h3>${safeText(header.fullName, folder?.header?.fullName || "Client")}</h3><p>${safeText(header.firstName)} ${safeText(header.lastName)}</p><p>Référence SCTD: ${safeText(header.reference, folder?.projectReference || folder?.clientReference)}</p><p>Commercial: ${safeText(header.salesOwner, folder?.header?.responsible)}</p><p>Statut: ${safeText(header.status)}</p><p>Date création: ${formatDateFr(header.createdAt)}</p><p>Dernière activité: ${formatDateFr(header.lastActivity)}</p><p>Alertes: ${(toArray(header.alerts).join(" | ") || "Aucune")}</p><p>Progression dossier: ${safeText(header.progression, 0)}%</p>`;

    const topActions = document.createElement("div");
    topActions.className = "crm-sheet-actions-v2";
    [
      ["PDF", () => setMessage("Export PDF: action disponible via moteur PDF V2.")],
      ["Modifier", () => {
        localState.activeTab = "client";
        setMessage("Mode édition: onglet Client ouvert.");
        render();
      }],
      ["Planning", () => {
        localState.activeTab = "planning";
        render();
      }],
      ["Facture", () => {
        localState.activeTab = "billing";
        render();
      }],
      ["Paiement", () => {
        localState.activeTab = "payments";
        render();
      }],
      ["SAV", () => {
        localState.activeTab = "sav";
        render();
      }],
      ["Historique", () => {
        localState.activeTab = "history";
        render();
      }]
    ].forEach(([label, handler]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "secondary-action";
      button.textContent = label;
      button.addEventListener("click", handler);
      topActions.appendChild(button);
    });

    headerBlock.appendChild(avatar);
    headerBlock.appendChild(identity);
    headerBlock.appendChild(topActions);
    wrapper.appendChild(headerBlock);

    if (localState.message) {
      const msg = document.createElement("p");
      msg.className = localState.error ? "crm-warning-line" : "crm-success-line";
      msg.textContent = localState.message;
      wrapper.appendChild(msg);
    }

    const body = document.createElement("div");
    body.className = "crm-sheet-body-v2";

    const aside = document.createElement("aside");
    aside.className = "crm-sheet-sidebar-v2";
    aside.innerHTML = "<h4>Barre latérale</h4>";
    aside.appendChild(createKvGrid([
      ["Etat", sidebar.status || header.status],
      ["Alertes", (toArray(sidebar.alerts).join(" | ") || "Aucune")],
      ["Tâches", toArray(sidebar.tasks).length],
      ["Notifications", toArray(sidebar.notifications).length],
      ["Synchronisation", sidebar.synchronization || "ProjectState actif"],
      ["Dernière sauvegarde", formatDateFr(sidebar.lastBackup || header.lastActivity)]
    ]));

    const main = document.createElement("div");
    main.className = "crm-sheet-main-v2";

    const tabBar = document.createElement("div");
    tabBar.className = "crm-sheet-tabs-v2";
    tabs.forEach((tab) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = tab.key === localState.activeTab ? "primary-action" : "secondary-action";
      button.textContent = tab.label;
      button.addEventListener("click", () => {
        localState.activeTab = tab.key;
        render();
      });
      tabBar.appendChild(button);
    });
    main.appendChild(tabBar);

    const content = document.createElement("div");
    content.className = "crm-sheet-content-v2";
    renderTabContent(content);
    main.appendChild(content);

    body.appendChild(aside);
    body.appendChild(main);
    wrapper.appendChild(body);

    const backBtn = document.createElement("button");
    backBtn.type = "button";
    backBtn.className = "secondary-action";
    backBtn.textContent = "Retour tableau clients";
    backBtn.addEventListener("click", () => actions.closeFolder());
    wrapper.appendChild(backBtn);
  }

  render();
  container.appendChild(wrapper);
}
