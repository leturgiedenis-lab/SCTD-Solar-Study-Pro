import { renderWattuneedIntegrationV1 } from "./integrations/WattuneedIntegrationV1.js";
import { createCrmClientsPageV1 } from "./clients/CrmClientsPageV1.js?cb=20260731-crm-pipeline-v4-sync";
import { renderDigitalTwinValidationCenterV1 } from "./DigitalTwinValidationCenterV1.js";

const CRM_MODULES = [
  { id: "clients", title: "Clients", subtitle: "Suivi des dossiers clients", icon: "👥" },
  { id: "digital-twin-validation", title: "Validation technique Digital Twin", subtitle: "Centre de validation des ecarts", icon: "🧪" },
  { id: "reconciliation", title: "Centre de rapprochement", subtitle: "Validation des commandes Wattuneed", icon: "🧭" },
  { id: "billing", title: "Facturation", subtitle: "Factures, paiements et verification", icon: "🧾" },
  { id: "quotes", title: "Devis", subtitle: "Tableau des devis", icon: "📄" },
  { id: "invoices", title: "Factures", subtitle: "Tableau des factures", icon: "💶" },
  { id: "suppliers", title: "Fournisseurs", subtitle: "Commandes et suivis fournisseurs", icon: "📦" },
  { id: "installers", title: "Poseurs", subtitle: "Equipes et planification chantier", icon: "🛠" },
  { id: "bank", title: "Banque", subtitle: "Rapprochement et synchronisation", icon: "🏦" },
  { id: "assistant", title: "Assistant IA", subtitle: "Questions sur les donnees CRM", icon: "🤖" },
  { id: "settings", title: "Parametres", subtitle: "Connexion email et securite", icon: "⚙" }
];

const DEFAULT_EMAIL_STATUS = {
  account_email: null,
  status: "DISCONNECTED",
  last_sync_at: null,
  messages_analyzed: 0,
  signed_quotes_detected: 0,
  documents_to_verify: 0,
  authorization_expires_at: null,
  imported_new_documents: 0,
  duplicates_detected: 0
};

const DEFAULT_EXCEL_STATUS = {
  account_email: null,
  status: "DISCONNECTED",
  last_sync_at: null,
  authorization_expires_at: null,
  last_workbook_item_id: null,
  last_table_name: null,
  last_rows_count: 0
};

function safeText(value, fallback = "") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function clearElement(element) {
  while (element.firstChild) {
    element.removeChild(element.firstChild);
  }
}

function readProjectPayloads(storagePrefix, lastKeyName) {
  if (!window?.localStorage) {
    return [];
  }

  const payloads = [];
  for (let index = 0; index < window.localStorage.length; index += 1) {
    const key = window.localStorage.key(index);
    if (!key || key === lastKeyName || !key.startsWith(`${storagePrefix}:`) || key === `${storagePrefix}:last`) {
      continue;
    }

    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) {
        continue;
      }
      const parsed = JSON.parse(raw);
      payloads.push({ key, payload: parsed });
    } catch {
      // Ignore corrupted payloads.
    }
  }

  return payloads;
}

function buildCrmDataset(payloads = []) {
  const clients = [];
  const quotes = [];

  payloads.forEach((entry) => {
    const appState = entry?.payload?.applicationState || {};
    const client = appState.client || {};
    const quote = appState.quote || null;
    const production = appState.production?.totals || {};

    const fullName = `${safeText(client.firstName)} ${safeText(client.lastName)}`.trim() || "Client non renseigne";
    const city = safeText(client.city, "-");
    const address = safeText(client.confirmedAddress || client.address, "Adresse non renseignee");
    const phone = safeText(client.phone, "-");
    const email = safeText(client.email, "-");

    clients.push({
      storageKey: entry.key,
      projectReference: safeText(appState.projectReference, "-"),
      fullName,
      city,
      address,
      phone,
      email,
      status: safeText(quote?.status, "etude_en_cours"),
      panelCount: Number(production.panelCount || 0),
      battery: appState.financialData?.battery?.enabled ? "Avec batterie" : "Sans batterie",
      updatedAt: safeText(appState.updatedAt || appState.lastUpdatedAt, "-")
    });

    if (quote) {
      const totals = quote.totals || {};
      quotes.push({
        storageKey: entry.key,
        projectReference: safeText(appState.projectReference, "-"),
        quoteReference: safeText(quote.reference, "-"),
        status: safeText(quote.status, "draft"),
        date: safeText(quote.date, "-"),
        totalHt: Number(totals.totalHt || 0),
        totalVat: Number(totals.totalVat || 0),
        totalTtc: Number(totals.totalTtc || 0),
        clientName: fullName
      });
    }
  });

  return {
    clients,
    quotes,
    invoices: [],
    suppliers: [],
    supplierOrders: [],
    installers: [],
    installationJobs: [],
    bankAccounts: [],
    bankTransactions: [],
    lastSyncAt: null
  };
}

function getActiveClients(dataset) {
  const rows = Array.isArray(dataset?.clients) ? dataset.clients : [];
  return rows.filter((row) => {
    const status = safeText(row?.status, "").toLowerCase();
    if (status.includes("supprime") || status.includes("deleted")) {
      return false;
    }
    return true;
  });
}

function formatCurrencyFr(value) {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR"
  }).format(Number(value || 0));
}

function createStatusBadge(label, tone = "neutral") {
  const badge = document.createElement("span");
  badge.className = `crm-status-badge crm-status-${tone}`;
  badge.textContent = label;
  return badge;
}

function createModuleCard(moduleItem, countLabel, onOpen, statusBadge = null) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "crm-module-card";

  const icon = document.createElement("span");
  icon.className = "crm-module-icon";
  icon.textContent = moduleItem.icon || moduleItem.title.slice(0, 1);

  const title = document.createElement("h3");
  title.textContent = moduleItem.title;

  const subtitle = document.createElement("p");
  subtitle.textContent = moduleItem.subtitle;

  const counter = document.createElement("small");
  counter.className = "crm-module-counter";
  counter.textContent = countLabel;

  button.appendChild(icon);
  button.appendChild(title);
  button.appendChild(subtitle);
  button.appendChild(counter);
  if (statusBadge) {
    button.appendChild(statusBadge);
  }
  button.addEventListener("click", () => onOpen(moduleItem.id));
  return button;
}

function appendEmptyState(container, label) {
  const empty = document.createElement("p");
  empty.className = "crm-empty-state";
  empty.textContent = label;
  container.appendChild(empty);
}

async function crmApi(path, options = {}) {
  const timeoutMs = Number(options.timeoutMs || 45000);
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);

  let response;
  try {
    response = await fetch(path, {
      method: options.method || "GET",
      headers: {
        "Content-Type": "application/json",
        "X-SCTD-User-Id": "local-user",
        "X-SCTD-Permissions": [
          "supplier.wattuneed.read",
          "crm.clients.read",
          "crm.clients.create",
          "crm.clients.update",
          "crm.clients.documents.read",
          "crm.clients.documents.write",
          "crm.clients.supplier.read",
          "crm.clients.finance.read",
          "crm.finance.margin.read"
        ].join(",")
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal
    });
  } catch (error) {
    if (error && error.name === "AbortError") {
      throw new Error("La requete a expire (timeout). Verifiez la connexion Gmail/API puis recommencez.");
    }
    throw error;
  } finally {
    window.clearTimeout(timeoutId);
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const detail = safeText(payload?.detail, "Erreur CRM email.");
    throw new Error(detail);
  }

  return payload || {};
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

function statusLabel(status) {
  if (status === "CONNECTED") {
    return "Connecte";
  }
  if (status === "EXPIRED") {
    return "Expire";
  }
  return "Deconnecte";
}

function renderClientsModule(container, dataset, actions) {
  const wrapper = document.createElement("section");
  wrapper.className = "crm-module-view";

  const header = document.createElement("div");
  header.className = "crm-module-view-header";
  const title = document.createElement("h3");
  title.textContent = "Clients";
  const search = document.createElement("input");
  search.type = "search";
  search.placeholder = "Rechercher un client, ville, telephone, email...";
  search.className = "crm-search-input";

  header.appendChild(title);
  header.appendChild(search);
  wrapper.appendChild(header);

  const tableWrap = document.createElement("div");
  tableWrap.className = "crm-table-wrap";
  wrapper.appendChild(tableWrap);

  const renderTable = (term = "") => {
    clearElement(tableWrap);

    const normalized = term.trim().toLowerCase();
    const rows = dataset.clients.filter((item) => {
      if (!normalized) return true;
      const haystack = [item.fullName, item.city, item.phone, item.email, item.address, item.projectReference]
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalized);
    });

    if (!rows.length) {
      appendEmptyState(tableWrap, "Aucune donnee disponible");
      return;
    }

    const table = document.createElement("table");
    table.className = "crm-table";

    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");
    ["Nom", "Ville", "Telephone", "Email", "Statut", "Puissance", "Batterie", "Action"].forEach((label) => {
      const th = document.createElement("th");
      th.textContent = label;
      headerRow.appendChild(th);
    });
    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    rows.forEach((item) => {
      const tr = document.createElement("tr");
      const values = [
        item.fullName,
        item.city,
        item.phone,
        item.email,
        item.status,
        item.panelCount > 0 ? `${item.panelCount} panneaux` : "Non renseigne",
        item.battery
      ];

      values.forEach((value) => {
        const td = document.createElement("td");
        td.textContent = value;
        tr.appendChild(td);
      });

      const actionTd = document.createElement("td");
      const openButton = document.createElement("button");
      openButton.type = "button";
      openButton.className = "secondary-action";
      openButton.textContent = "Ouvrir dans ETUDE DEVIS";
      openButton.addEventListener("click", () => actions.openClientStudy(item));
      actionTd.appendChild(openButton);
      tr.appendChild(actionTd);
      tbody.appendChild(tr);
    });

    table.appendChild(tbody);
    tableWrap.appendChild(table);
  };

  search.addEventListener("input", () => {
    renderTable(search.value);
  });

  renderTable();
  container.appendChild(wrapper);
}

function renderBillingRowsTable(wrapper, rows, fallbackType) {
  if (!Array.isArray(rows) || rows.length === 0) {
    appendEmptyState(wrapper, "Aucun element");
    return;
  }

  const table = document.createElement("table");
  table.className = "crm-table";
  table.innerHTML = "<thead><tr><th>Document</th><th>Type</th><th>Source</th><th>Numero devis</th><th>Numero facture</th><th>Client</th><th>Import</th><th>Action</th></tr></thead>";
  const tbody = document.createElement("tbody");
  rows.forEach((item) => {
    const tr = document.createElement("tr");
    [
      safeText(item.fileName, "Document"),
      safeText(item.detectedType, fallbackType),
      safeText(item.sourceType, "-"),
      safeText(item.quoteNumber, "-"),
      safeText(item.invoiceNumber, "-"),
      safeText(item.clientMatch, "Client a identifier"),
      formatDateTimeFr(item.importedAt),
      safeText(item.proposedAction, "MOVE_TO_REVIEW")
    ].forEach((value) => {
      const td = document.createElement("td");
      td.textContent = value;
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  wrapper.appendChild(table);
}

function getSafeBillingData(overview) {
  const counts = overview?.counts || {};
  const tabs = overview?.tabs || {};
  const quotesRows = (Array.isArray(tabs?.quotes) ? tabs.quotes : []).filter((item) => String(item?.detectedType || "").toUpperCase() === "QUOTE");
  const signedQuotesRows = (Array.isArray(tabs?.signedQuotes) ? tabs.signedQuotes : []).filter((item) => String(item?.detectedType || "").toUpperCase() === "SIGNED_QUOTE");
  const invoiceRows = (Array.isArray(tabs?.invoices) ? tabs.invoices : []).filter((item) => {
    const detectedType = String(item?.detectedType || "").toUpperCase();
    const invoiceNumber = String(item?.invoiceNumber || "").toUpperCase();
    return detectedType === "INVOICE" && /^SFC-\d+/.test(invoiceNumber);
  });
  const paymentRows = (Array.isArray(tabs?.payments) ? tabs.payments : []).filter((item) => String(item?.detectedType || "").toUpperCase() === "PAYMENT");
  const reviewRows = Array.isArray(tabs?.toReview) ? tabs.toReview : [];

  return {
    counts: {
      ...counts,
      quotes: quotesRows.length,
      signedQuotes: signedQuotesRows.length,
      invoices: invoiceRows.length,
      payments: paymentRows.length,
      toReview: reviewRows.length
    },
    tabs: {
      ...tabs,
      quotes: quotesRows,
      signedQuotes: signedQuotesRows,
      invoices: invoiceRows,
      payments: paymentRows,
      toReview: reviewRows
    }
  };
}

function getFacturationDisplayData(overview) {
  const safeBilling = getSafeBillingData(overview);
  const isNotGmail = (item) => String(item?.sourceType || "").toUpperCase() !== "GMAIL";
  const invoices = (safeBilling.tabs.invoices || []).filter(isNotGmail);
  const payments = (safeBilling.tabs.payments || []).filter(isNotGmail);
  const toReview = (safeBilling.tabs.toReview || []).filter(isNotGmail);

  return {
    counts: {
      ...safeBilling.counts,
      invoices: invoices.length,
      payments: payments.length,
      toReview: toReview.length
    },
    tabs: {
      ...safeBilling.tabs,
      invoices,
      payments,
      toReview
    }
  };
}

function renderBillingModule(container, dataset, dashboardState) {
  const wrapper = document.createElement("section");
  wrapper.className = "crm-module-view";

  const title = document.createElement("h3");
  title.textContent = "Facturation";
  wrapper.appendChild(title);

  const overview = dashboardState?.stats?.billingOverview || null;
  const safeBilling = getFacturationDisplayData(overview);
  const safeCounts = safeBilling.counts;
  const safeTabs = safeBilling.tabs;

  const summary = document.createElement("div");
  summary.className = "crm-billing-summary";
  const totalTtc = Number(dashboardState?.stats?.billingAmountTtc || 0);
  const paid = Number(dashboardState?.stats?.billingPaidTtc || 0);
  const remaining = Math.max(0, totalTtc - paid);

  [
    `Factures reelles: ${Number(safeCounts.invoices || 0)}`,
    `Paiements: ${Number(safeCounts.payments || 0)}`,
    `A verifier: ${Number(safeCounts.toReview || 0)}`,
    `Chiffre d'affaires facture: ${formatCurrencyFr(totalTtc)}`,
    `Montant encaisse: ${formatCurrencyFr(paid)}`,
    `Montant a encaisser: ${formatCurrencyFr(remaining)}`
  ].forEach((line) => {
    const p = document.createElement("p");
    p.textContent = line;
    summary.appendChild(p);
  });

  wrapper.appendChild(summary);

  if (!overview && dashboardState?.loading) {
    appendEmptyState(wrapper, "Chargement des donnees de facturation...");
    container.appendChild(wrapper);
    return;
  }

  const sectionDefs = [
    { key: "invoices", label: "Factures", fallbackType: "INVOICE" },
    { key: "payments", label: "Paiements", fallbackType: "PAYMENT" },
    { key: "toReview", label: "A verifier", fallbackType: "REVIEW" }
  ];

  sectionDefs.forEach((section) => {
    const subtitle = document.createElement("h4");
    subtitle.textContent = `${section.label} (${Number((safeCounts || {})[section.key] || 0)})`;
    wrapper.appendChild(subtitle);
    renderBillingRowsTable(wrapper, safeTabs?.[section.key] || [], section.fallbackType);
  });

  container.appendChild(wrapper);
}

function renderQuotesModule(container, dashboardState) {
  const wrapper = document.createElement("section");
  wrapper.className = "crm-module-view";

  const title = document.createElement("h3");
  title.textContent = "Devis";
  wrapper.appendChild(title);

  const overview = dashboardState?.stats?.billingOverview || null;
  const safeBilling = getSafeBillingData(overview);
  const quoteRows = safeBilling.tabs.quotes || [];
  const signedRows = safeBilling.tabs.signedQuotes || [];

  const summary = document.createElement("div");
  summary.className = "crm-billing-summary";
  [
    `Devis detectes: ${Number(quoteRows.length || 0)}`,
    `Devis signes: ${Number(signedRows.length || 0)}`
  ].forEach((line) => {
    const p = document.createElement("p");
    p.textContent = line;
    summary.appendChild(p);
  });
  wrapper.appendChild(summary);

  const subtitle = document.createElement("h4");
  subtitle.textContent = `Tableau devis (${Number(quoteRows.length || 0)})`;
  wrapper.appendChild(subtitle);
  renderBillingRowsTable(wrapper, quoteRows, "QUOTE");

  container.appendChild(wrapper);
}

function renderInvoicesModule(container, dashboardState) {
  const wrapper = document.createElement("section");
  wrapper.className = "crm-module-view";

  const title = document.createElement("h3");
  title.textContent = "Factures";
  wrapper.appendChild(title);

  const overview = dashboardState?.stats?.billingOverview || null;
  const safeBilling = getSafeBillingData(overview);
  const invoiceRows = safeBilling.tabs.invoices || [];

  const summary = document.createElement("div");
  summary.className = "crm-billing-summary";
  [
    `Factures reelles detectees: ${Number(invoiceRows.length || 0)}`,
    "Regle appliquee: prefixe SFC- obligatoire"
  ].forEach((line) => {
    const p = document.createElement("p");
    p.textContent = line;
    summary.appendChild(p);
  });
  wrapper.appendChild(summary);

  const subtitle = document.createElement("h4");
  subtitle.textContent = `Tableau factures (${Number(invoiceRows.length || 0)})`;
  wrapper.appendChild(subtitle);
  renderBillingRowsTable(wrapper, invoiceRows, "INVOICE");

  container.appendChild(wrapper);
}

function renderSimplePlaceholderModule(container, title, description) {
  const wrapper = document.createElement("section");
  wrapper.className = "crm-module-view";
  const h3 = document.createElement("h3");
  h3.textContent = title;
  const p = document.createElement("p");
  p.textContent = description;
  wrapper.appendChild(h3);
  wrapper.appendChild(p);
  appendEmptyState(wrapper, "Module a configurer");
  container.appendChild(wrapper);
}

function detectIntent(question) {
  const q = String(question || "").toLowerCase();
  if (/reference wattuneed|ref wattuneed/.test(q)) return "crm_client_wattuneed_reference";
  if (/montant.*commande|montant wattuneed|commande.*montant/.test(q)) return "crm_client_wattuneed_amount";
  if (/materiel.*commande|quel materiel/.test(q)) return "crm_client_material";
  if (/quelle tva|tva appliquee/.test(q)) return "crm_client_vat";
  if (/quelle marge|marge reste/.test(q)) return "crm_client_margin";
  if (/commande.*livr|livree/.test(q)) return "crm_client_delivery";
  if (/quels documents|documents disponibles/.test(q)) return "crm_client_documents";
  if (/n.?ont pas encore de commande|sans commande/.test(q)) return "crm_clients_without_order";
  if (/ecart.*devis.*commande/.test(q)) return "crm_clients_quote_order_gap";
  if (/cree|creer|creation|fiche client|recuperer.*dossier|dossier.*mail|mail.*dossier/.test(q)) return "gmail_create_client_files";
  if (/gmail|mail|email|synchron|synchronis|devis sign|piece jointe|document recu|documents recus/.test(q)) return "gmail_sync_overview";
  if (/a verifier|non rattache|sans client|orphelin/.test(q)) return "gmail_unmatched_documents";
  if (/facture|retard|impaye|paiement/.test(q)) return "overdue_invoices";
  if (/client|relancer|leyment/.test(q)) return "search_clients";
  if (/chantier|poseur|pose/.test(q)) return "upcoming_installations";
  if (/commande|fournisseur/.test(q)) return "supplier_orders_pending";
  if (/banque|transaction|pointer/.test(q)) return "unmatched_bank_transactions";
  if (/chiffre d'affaires|revenu|mois/.test(q)) return "monthly_revenue";
  return "project_summary";
}

function answerIntent(intent, dataset, question) {
  const now = new Date();
  const stamp = now.toLocaleString("fr-FR");
  const gmail = dataset.gmailInsights || {};

  if (intent === "gmail_sync_overview") {
    if (gmail.status !== "CONNECTED") {
      return {
        answer: "La connexion Gmail n'est pas active. Connectez Gmail puis lancez une synchronisation pour permettre a l'assistant d'analyser vos emails synchronises.",
        sources: ["Synchronisation Gmail: compte non connecte"]
      };
    }

    const total = Number(gmail.total_imported_documents || 0);
    const toVerify = Number(gmail.documents_to_verify || 0);
    const linked = Number(gmail.documents_linked_to_client || 0);
    const docs = Array.isArray(gmail.recent_documents) ? gmail.recent_documents.slice(0, 5) : [];
    const examples = docs.length
      ? docs
          .map((doc) => `- ${safeText(doc.filename, "Document")} | ${safeText(doc.client_name, "A verifier")}`)
          .join("\n")
      : "- Aucun document recent";

    return {
      answer:
        `Analyse Gmail synchronisee: ${total} document(s) importe(s), ${linked} rattache(s) a un client, ${toVerify} a verifier.` +
        `\nDerniers documents:\n${examples}`,
      sources: [
        `Gmail sync: ${safeText(gmail.account_email, "-")}`,
        `Derniere sync: ${safeText(gmail.last_sync_at, "-")}`
      ]
    };
  }

  if (intent === "gmail_unmatched_documents") {
    if (gmail.status !== "CONNECTED") {
      return {
        answer: "Connexion Gmail inactive. Impossible de lister les documents non rattaches.",
        sources: ["Synchronisation Gmail: compte non connecte"]
      };
    }

    const docs = Array.isArray(gmail.recent_documents)
      ? gmail.recent_documents.filter((doc) => !doc?.matched).slice(0, 8)
      : [];
    if (!docs.length) {
      return {
        answer: "Aucun document non rattache detecte dans les donnees synchronisees recentes.",
        sources: [`Documents a verifier: ${Number(gmail.documents_to_verify || 0)}`]
      };
    }

    return {
      answer: `Documents a verifier (${docs.length} affiche(s)):\n${docs.map((doc) => `- ${safeText(doc.filename, "Document")}`).join("\n")}`,
      sources: [`Documents a verifier: ${Number(gmail.documents_to_verify || 0)}`]
    };
  }

  if (intent === "search_clients") {
    const q = String(question || "").toLowerCase();
    const matches = dataset.clients.filter((client) => [client.fullName, client.city, client.address].join(" ").toLowerCase().includes(q.replace(/[^a-z0-9\s]/gi, " ").trim()));
    if (!matches.length) {
      return {
        answer: "Aucun client correspondant dans les donnees actuelles du CRM.",
        sources: [`Clients: ${dataset.clients.length} dossiers analyses`]
      };
    }
    const lines = matches.slice(0, 8).map((item) => `- ${item.fullName} (${item.city})`);
    return {
      answer: `${matches.length} client(s) trouve(s):\n${lines.join("\n")}`,
      sources: [`Clients: ${dataset.clients.length} dossiers analyses`]
    };
  }

  if (intent === "overdue_invoices") {
    const unpaidQuotes = dataset.quotes.filter((item) => String(item.status).toLowerCase() !== "paid");
    const total = unpaidQuotes.reduce((sum, item) => sum + Number(item.totalTtc || 0), 0);
    if (!unpaidQuotes.length) {
      return {
        answer: "Aucun document impaye detecte dans les donnees actuelles.",
        sources: [`Facturation: ${dataset.quotes.length} documents analyses`]
      };
    }

    return {
      answer: `${unpaidQuotes.length} document(s) non regle(s) pour ${formatCurrencyFr(total)}.`,
      sources: [`Facturation: ${dataset.quotes.length} documents analyses`]
    };
  }

  if (intent === "monthly_revenue") {
    const total = dataset.quotes.reduce((sum, item) => sum + Number(item.totalTtc || 0), 0);
    return {
      answer: `Chiffre d'affaires facture disponible: ${formatCurrencyFr(total)} (devis/factures charges dans le CRM local).`,
      sources: [`Facturation: ${dataset.quotes.length} documents analyses`]
    };
  }

  if (intent === "unmatched_bank_transactions") {
    return {
      answer: "Aucun compte bancaire connecte. Le rapprochement est indisponible tant qu'un connecteur n'est pas configure.",
      sources: ["Banque: aucune synchronisation bancaire"]
    };
  }

  if (intent === "supplier_orders_pending") {
    return {
      answer: "Aucune commande fournisseur enregistree dans les donnees actuelles.",
      sources: ["Fournisseurs: module a configurer"]
    };
  }

  if (intent === "upcoming_installations") {
    return {
      answer: "Aucun chantier planifie disponible dans les donnees actuelles.",
      sources: ["Poseurs: module a configurer"]
    };
  }

  return {
    answer: `Resume CRM au ${stamp}: ${dataset.clients.length} client(s), ${dataset.quotes.length} document(s) de facturation, synchronisation Gmail ${gmail.status === "CONNECTED" ? "active" : "inactive"}.`,
    sources: [
      `Clients: ${dataset.clients.length} dossiers analyses`,
      `Facturation: ${dataset.quotes.length} documents analyses`,
      "Banque: aucune synchronisation bancaire",
      `Gmail sync: ${safeText(gmail.status, "DISCONNECTED")}`
    ]
  };
}

function buildClientCreationAssistantResponse(payload) {
  const created = Number(payload?.clients_created || 0);
  const reused = Number(payload?.clients_reused || 0);
  const scanned = Number(payload?.documents_scanned || 0);
  const rows = Array.isArray(payload?.clients) ? payload.clients : [];

  const lines = rows.map((client) => {
    const fullName = safeText(client.full_name, "Client Gmail");
    const email = safeText(client.email, "-");
    const phone = safeText(client.phone, "-");
    const city = safeText(client.city, "-");
    const doc = safeText(client.source_document, "document");
    const state = client.already_existing ? "fiche existante mise a jour" : "nouvelle fiche creee";
    return `- ${fullName} | ${email} | Tel: ${phone} | Ville: ${city} | ${state} | Source: ${doc}`;
  });

  return {
    answer:
      `Creation de fiches client terminee: ${created} creee(s), ${reused} reutilisee(s), ${scanned} document(s) analyse(s).` +
      (lines.length ? `\nFiches traitees:\n${lines.join("\n")}` : ""),
    sources: [
      `Recherche: ${safeText(payload?.search_query, "-")}`,
      "Source: documents Gmail synchronises"
    ]
  };
}

function buildCrmClientsAssistantAnswer(intent, rows) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) {
    return {
      answer: "Aucun client correspondant dans la table CRM Clients V1.",
      sources: ["Source interne: /api/crm/clients/v1"]
    };
  }

  const first = list[0];
  const references = Array.isArray(first.wattuneedReferences) && first.wattuneedReferences.length
    ? first.wattuneedReferences.join(", ")
    : "Aucune";

  if (intent === "crm_client_wattuneed_reference") {
    return {
      answer: `${first.fullName}: reference(s) Wattuneed ${references}`,
      sources: ["Source interne: /api/crm/clients/v1", `Client: ${first.clientReference || first.clientId}`]
    };
  }

  if (intent === "crm_client_wattuneed_amount") {
    return {
      answer: `${first.fullName}: montant commande Wattuneed HT ${formatCurrencyFr(first.supplierTotals?.ht || 0)}, TVA ${formatCurrencyFr(first.supplierTotals?.vat || 0)}, TTC ${formatCurrencyFr(first.supplierTotals?.ttc || 0)}.`,
      sources: ["Source interne: /api/crm/clients/v1", `Client: ${first.clientReference || first.clientId}`]
    };
  }

  if (intent === "crm_client_material") {
    return {
      answer: `${first.fullName}: materiel commande ${safeText(first.equipmentSummary, "non renseigne")}.`,
      sources: ["Source interne: /api/crm/clients/v1", `Client: ${first.clientReference || first.clientId}`]
    };
  }

  if (intent === "crm_client_vat") {
    const detail = Array.isArray(first.vatBreakdown) && first.vatBreakdown.length
      ? first.vatBreakdown.map((line) => `${line.rate}%: ${formatCurrencyFr(line.vatAmount || 0)}`).join(" | ")
      : formatCurrencyFr(first.quotationTotals?.vat || 0);
    return {
      answer: `${first.fullName}: TVA devis ${detail}.`,
      sources: ["Source interne: /api/crm/clients/v1", `Client: ${first.clientReference || first.clientId}`]
    };
  }

  if (intent === "crm_client_margin") {
    return {
      answer: `${first.fullName}: marge fournisseur estimee HT ${formatCurrencyFr(first.marginHt || 0)}.`,
      sources: ["Source interne: /api/crm/clients/v1", "Permission: crm.finance.margin.read"]
    };
  }

  if (intent === "crm_client_delivery") {
    const delivered = (first.supplierOrders || []).some((order) => String(order.status || "").toLowerCase().includes("deliver"));
    return {
      answer: `${first.fullName}: ${delivered ? "la commande est marquee livree." : "aucune commande marquee livree."}`,
      sources: ["Source interne: /api/crm/clients/v1", `Client: ${first.clientReference || first.clientId}`]
    };
  }

  if (intent === "crm_client_documents") {
    return {
      answer: `${first.fullName}: ${Number(first.documentCount || 0)} document(s) disponible(s).`,
      sources: ["Source interne: /api/crm/clients/v1", `Client: ${first.clientReference || first.clientId}`]
    };
  }

  if (intent === "crm_clients_without_order") {
    const withoutOrder = list.filter((row) => !(row.supplierOrders || []).length).slice(0, 8);
    return {
      answer: withoutOrder.length
        ? `Clients sans commande: ${withoutOrder.map((row) => row.fullName).join(", ")}`
        : "Tous les clients affiches possedent au moins une commande fournisseur.",
      sources: ["Source interne: /api/crm/clients/v1"]
    };
  }

  if (intent === "crm_clients_quote_order_gap") {
    const anomalies = list.filter((row) => Number(row.quotationTotals?.ttc || 0) > 0 && Number(row.supplierTotals?.ttc || 0) === 0).slice(0, 8);
    return {
      answer: anomalies.length
        ? `Dossiers avec ecart devis/commande: ${anomalies.map((row) => row.fullName).join(", ")}`
        : "Aucun ecart devis/commande detecte dans les donnees chargees.",
      sources: ["Source interne: /api/crm/clients/v1"]
    };
  }

  return null;
}

function normalizeLineForMatching(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/^[-*\s]+/, "")
    .trim();
}

function splitAssistantAnswerLines(answerText) {
  return String(answerText || "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => Boolean(line));
}

function findRelatedDocumentsForLine(line, dataset) {
  const docs = Array.isArray(dataset?.gmailInsights?.recent_documents) ? dataset.gmailInsights.recent_documents : [];
  if (!docs.length) {
    return [];
  }

  const normalizedLine = normalizeLineForMatching(line);
  if (!normalizedLine) {
    return [];
  }

  const byFilename = docs.filter((doc) => normalizedLine.includes(normalizeLineForMatching(doc?.filename)));
  if (byFilename.length) {
    return byFilename;
  }

  if (/documents? a verifier|a verifier/.test(normalizedLine)) {
    return docs.filter((doc) => !doc?.matched).slice(0, 8);
  }

  if (/derniers documents/.test(normalizedLine)) {
    return docs.slice(0, 8);
  }

  return [];
}

function renderAssistantLineItems(output, response, intent, dataset) {
  const lines = splitAssistantAnswerLines(response.answer);
  if (!lines.length) {
    const empty = document.createElement("p");
    empty.textContent = "Aucune reponse detaillee disponible.";
    output.appendChild(empty);
    return;
  }

  const title = document.createElement("p");
  title.textContent = "Reponse detaillee (cliquez chaque ligne pour voir le detail):";
  output.appendChild(title);

  lines.forEach((line, index) => {
    const row = document.createElement("details");
    row.className = "crm-assistant-line-item";

    const summary = document.createElement("summary");
    summary.textContent = `${index + 1}. ${line}`;
    row.appendChild(summary);

    const detailIntro = document.createElement("p");
    detailIntro.textContent = `Detail ligne ${index + 1} | Intention: ${intent}`;
    row.appendChild(detailIntro);

    const sourceTitle = document.createElement("p");
    sourceTitle.textContent = "Sources associees:";
    row.appendChild(sourceTitle);

    const sourceList = document.createElement("ul");
    (Array.isArray(response.sources) ? response.sources : []).forEach((src) => {
      const li = document.createElement("li");
      li.textContent = safeText(src, "Source indisponible");
      sourceList.appendChild(li);
    });
    row.appendChild(sourceList);

    const relatedDocs = findRelatedDocumentsForLine(line, dataset);
    if (relatedDocs.length) {
      const docsTitle = document.createElement("p");
      docsTitle.textContent = "Documents lies:";
      row.appendChild(docsTitle);

      const docsList = document.createElement("ul");
      relatedDocs.forEach((doc) => {
        const li = document.createElement("li");
        const client = safeText(doc.client_name, doc.matched ? "Client lie" : "A verifier");
        const importedAt = formatDateTimeFr(doc.imported_at);
        const projectRef = safeText(doc.project_reference, "-");
        li.textContent = `${safeText(doc.filename, "Document") } | ${client} | Projet: ${projectRef} | Import: ${importedAt}`;
        docsList.appendChild(li);
      });
      row.appendChild(docsList);
    }

    output.appendChild(row);
  });
}

function renderAssistantModule(container, dataset, actions) {
  const wrapper = document.createElement("section");
  wrapper.className = "crm-module-view crm-assistant-view";

  const title = document.createElement("h3");
  title.textContent = "Assistant IA CRM";
  wrapper.appendChild(title);

  const helper = document.createElement("p");
  helper.textContent = "Posez une question sur les donnees actuelles du CRM.";
  wrapper.appendChild(helper);

  const suggestions = document.createElement("div");
  suggestions.className = "crm-ai-suggestions";
  [
    "Quels clients dois-je relancer ?",
    "Quelles factures ne sont pas payees ?",
    "Resume l'activite du mois",
    "Que disent mes emails synchronises ?",
    "Quels documents Gmail sont a verifier ?"
  ].forEach((suggestionText) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "secondary-action";
    button.textContent = suggestionText;
    button.addEventListener("click", () => {
      input.value = suggestionText;
      submit();
    });
    suggestions.appendChild(button);
  });
  wrapper.appendChild(suggestions);

  const inputRow = document.createElement("div");
  inputRow.className = "crm-ai-input-row";
  const input = document.createElement("input");
  input.type = "text";
  input.placeholder = "Ex: Quelles factures sont en retard ?";
  input.className = "crm-search-input";
  const sendButton = document.createElement("button");
  sendButton.type = "button";
  sendButton.className = "primary-action";
  sendButton.textContent = "Envoyer";
  inputRow.appendChild(input);
  inputRow.appendChild(sendButton);
  wrapper.appendChild(inputRow);

  const output = document.createElement("div");
  output.className = "crm-ai-output";
  wrapper.appendChild(output);

  const submit = async () => {
    const question = safeText(input.value, "");
    if (!question) {
      return;
    }

    const intent = detectIntent(question);
    let response;

    if (intent.startsWith("crm_client") || intent === "crm_clients_without_order" || intent === "crm_clients_quote_order_gap") {
      try {
        const payload = await crmApi(`/api/crm/clients/v1?page=1&page_size=50&search=${encodeURIComponent(question)}`);
        response = buildCrmClientsAssistantAnswer(intent, payload?.rows || []);
      } catch (error) {
        response = {
          answer: error instanceof Error ? error.message : "Impossible d'interroger la table CRM Clients V1.",
          sources: ["Assistant IA > CRM Clients V1"]
        };
      }
    } else if (intent === "gmail_create_client_files") {
      const dossierMatch = question.match(/dossier\s+([^\s]+)/i);
      const searchQuery = question
        .replace(/cree?z?|creer|creation|fiche|client|depuis|mail|gmail|dossier|coordonnees|coordonner/gi, " ")
        .replace(/\s+/g, " ")
        .trim();
      const normalizedQuery = dossierMatch?.[1]
        ? dossierMatch[1]
        : searchQuery.split(" ").filter((token) => token.length > 2).join(" ");
      try {
        const payload = await crmApi("/api/crm/email/assistant/create-clients", {
          method: "POST",
          body: {
            search_query: normalizedQuery || question,
            max_documents: 8
          },
          timeoutMs: 90000
        });
        response = buildClientCreationAssistantResponse(payload);
      } catch (error) {
        response = {
          answer: error instanceof Error ? error.message : "Impossible de creer les fiches client depuis les emails.",
          sources: ["Assistant IA > creation de fiches client"]
        };
      }
    } else {
      response = answerIntent(intent, dataset, question);
    }

    clearElement(output);
    renderAssistantLineItems(output, response, intent, dataset);

    const openButton = document.createElement("button");
    openButton.type = "button";
    openButton.className = "secondary-action";
    openButton.textContent = "Ouvrir ETUDE DEVIS";
    openButton.addEventListener("click", () => actions.openStudyQuote());
    output.appendChild(openButton);
  };

  sendButton.addEventListener("click", submit);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      submit();
    }
  });

  container.appendChild(wrapper);
}

function renderExcelSourceSection(wrapper, source, excelState, actions) {
  const card = document.createElement("section");
  card.className = "crm-module-view";

  const title = document.createElement("h4");
  title.textContent = source.label || source.sourceKey;
  card.appendChild(title);

  const info = document.createElement("div");
  info.className = "crm-billing-summary";
  [
    `Fichier: ${safeText(source.workbookName || source.itemId, "-")}`,
    `Feuille: ${safeText(source.worksheetName, "-")}`,
    `Tableau: ${safeText(source.tableName, "-")}`,
    `Derniere synchronisation: ${formatDateTimeFr(source.lastSyncAt)}`,
    `Statut: ${safeText(source.lastSyncStatus, "-")}`,
    `Lignes lues: ${Number(source.rowsRead || 0)}`
  ].forEach((line) => {
    const p = document.createElement("p");
    p.textContent = line;
    info.appendChild(p);
  });
  card.appendChild(info);

  const row = document.createElement("div");
  row.className = "crm-bottom-actions";

  const configureButton = document.createElement("button");
  configureButton.type = "button";
  configureButton.className = "secondary-action";
  configureButton.textContent = "Configurer";
  configureButton.disabled = Boolean(excelState.loading) || excelState.status !== "CONNECTED";
  configureButton.addEventListener("click", () => actions.configure(source.sourceKey));

  const previewButton = document.createElement("button");
  previewButton.type = "button";
  previewButton.className = "secondary-action";
  previewButton.textContent = "Previsualiser";
  previewButton.disabled = Boolean(excelState.loading) || excelState.status !== "CONNECTED";
  previewButton.addEventListener("click", () => actions.preview(source.sourceKey));

  const syncButton = document.createElement("button");
  syncButton.type = "button";
  syncButton.className = "primary-action";
  syncButton.textContent = "Synchroniser";
  syncButton.disabled = Boolean(excelState.loading) || excelState.status !== "CONNECTED";
  syncButton.addEventListener("click", () => actions.sync(source.sourceKey));

  row.appendChild(configureButton);
  row.appendChild(previewButton);
  row.appendChild(syncButton);
  card.appendChild(row);

  const formState = excelState.sourceForms[source.sourceKey] || {};
  if (formState.open) {
    const config = document.createElement("div");
    config.className = "crm-billing-summary";

    const filesSelect = document.createElement("select");
    filesSelect.className = "crm-search-input";
    const emptyFile = document.createElement("option");
    emptyFile.value = "";
    emptyFile.textContent = "Selectionner un fichier Excel";
    filesSelect.appendChild(emptyFile);
    (excelState.files || []).forEach((file) => {
      const option = document.createElement("option");
      option.value = file.itemId;
      option.textContent = file.name;
      if (file.itemId === formState.itemId) {
        option.selected = true;
      }
      filesSelect.appendChild(option);
    });
    filesSelect.addEventListener("change", () => actions.pickFile(source.sourceKey, filesSelect.value));
    config.appendChild(filesSelect);

    const worksheetSelect = document.createElement("select");
    worksheetSelect.className = "crm-search-input";
    const emptyWs = document.createElement("option");
    emptyWs.value = "";
    emptyWs.textContent = "Selectionner une feuille";
    worksheetSelect.appendChild(emptyWs);
    (formState.worksheets || []).forEach((sheet) => {
      const option = document.createElement("option");
      option.value = sheet.name;
      option.textContent = sheet.name;
      if (sheet.name === formState.worksheetName) {
        option.selected = true;
      }
      worksheetSelect.appendChild(option);
    });
    worksheetSelect.addEventListener("change", () => actions.pickWorksheet(source.sourceKey, worksheetSelect.value));
    config.appendChild(worksheetSelect);

    const tableSelect = document.createElement("select");
    tableSelect.className = "crm-search-input";
    const emptyTable = document.createElement("option");
    emptyTable.value = "";
    emptyTable.textContent = "Selectionner un tableau";
    tableSelect.appendChild(emptyTable);
    (formState.tables || []).forEach((table) => {
      const option = document.createElement("option");
      option.value = table.name;
      option.textContent = `${table.name}${table.worksheetName ? ` (${table.worksheetName})` : ""}`;
      if (table.name === formState.tableName) {
        option.selected = true;
      }
      tableSelect.appendChild(option);
    });
    tableSelect.addEventListener("change", () => actions.pickTable(source.sourceKey, tableSelect.value));
    config.appendChild(tableSelect);

    const headersLine = document.createElement("p");
    headersLine.textContent = `Colonnes detectees: ${(formState.headers || []).join(" | ") || "-"}`;
    config.appendChild(headersLine);

    const mappingTextarea = document.createElement("textarea");
    mappingTextarea.className = "crm-search-input";
    mappingTextarea.rows = 6;
    mappingTextarea.value = formState.columnMappingText || "{}";
    mappingTextarea.addEventListener("change", () => actions.setMappingText(source.sourceKey, mappingTextarea.value));
    config.appendChild(mappingTextarea);

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "primary-action";
    saveBtn.textContent = "Enregistrer configuration";
    saveBtn.disabled = Boolean(excelState.loading);
    saveBtn.addEventListener("click", () => actions.saveSource(source.sourceKey));
    config.appendChild(saveBtn);

    card.appendChild(config);
  }

  const preview = excelState.previews[source.sourceKey];
  if (preview && Array.isArray(preview.rows) && preview.rows.length > 0) {
    const topRows = preview.rows.slice(0, 12);
    const previewTable = document.createElement("div");
    previewTable.className = "crm-billing-summary";
    const summary = document.createElement("p");
    summary.textContent = `Apercu: ${preview.rowsRead} lignes, actions ${JSON.stringify(preview.actionCounts || {})}`;
    previewTable.appendChild(summary);
    topRows.forEach((rowData) => {
      const p = document.createElement("p");
      p.textContent = `${rowData.externalRowId} | ${rowData.name} | ${rowData.email || "-"} | ${rowData.phone || "-"} | Action: ${rowData.action} | Confiance: ${Number(rowData.confidence || 0).toFixed(2)}`;
      previewTable.appendChild(p);
    });
    card.appendChild(previewTable);
  }

  wrapper.appendChild(card);
}

function renderEmailSettingsModule(container, emailState, excelState, actions) {
  const wrapper = document.createElement("section");
  wrapper.className = "crm-module-view";

  const title = document.createElement("h3");
  title.textContent = "Parametres > Connexions cloud";
  wrapper.appendChild(title);

  const helper = document.createElement("p");
  helper.textContent = "Connexion securisee Gmail via OAuth 2.0 uniquement. Aucun mot de passe n'est demande dans l'application.";
  wrapper.appendChild(helper);

  const helperAccount = document.createElement("p");
  helperAccount.textContent = "Le choix du compte email se fait dans la fenetre Google qui s'ouvre apres le clic sur Connecter Gmail.";
  wrapper.appendChild(helperAccount);

  if (emailState.message) {
    const msg = document.createElement("p");
    msg.className = emailState.error ? "crm-warning-line" : "crm-success-line";
    msg.textContent = emailState.message;
    wrapper.appendChild(msg);
  }

  const list = document.createElement("div");
  list.className = "crm-billing-summary";

  const items = [
    `Statut: ${statusLabel(emailState.status)}`,
    `Compte: ${safeText(emailState.account_email, "-")}`,
    `Derniere synchronisation: ${formatDateTimeFr(emailState.last_sync_at)}`,
    `Messages analyses: ${Number(emailState.messages_analyzed || 0)}`,
    `Devis signes detectes: ${Number(emailState.signed_quotes_detected || 0)}`,
    `Documents a verifier: ${Number(emailState.documents_to_verify || 0)}`,
    `Autorisation valide jusqu'au: ${formatDateTimeFr(emailState.authorization_expires_at)}`
  ];
  items.forEach((line) => {
    const p = document.createElement("p");
    p.textContent = line;
    list.appendChild(p);
  });
  wrapper.appendChild(list);

  const actionsRow = document.createElement("div");
  actionsRow.className = "crm-bottom-actions";

  const connectButton = document.createElement("button");
  connectButton.type = "button";
  connectButton.className = "primary-action";
  connectButton.textContent = emailState.status === "EXPIRED" ? "Reconnecter Gmail" : "Connecter Gmail";
  connectButton.disabled = Boolean(emailState.loading);
  connectButton.addEventListener("click", () => actions.connect());

  const logsButton = document.createElement("button");
  logsButton.type = "button";
  logsButton.className = "secondary-action";
  logsButton.textContent = "Voir les journaux";
  logsButton.disabled = Boolean(emailState.loading);
  logsButton.addEventListener("click", () => actions.showGmailLogs());

  const syncButton = document.createElement("button");
  syncButton.type = "button";
  syncButton.className = "primary-action";
  syncButton.textContent = "Synchroniser maintenant";
  syncButton.disabled = Boolean(emailState.loading) || emailState.status !== "CONNECTED";
  syncButton.addEventListener("click", () => actions.sync());

  const refreshButton = document.createElement("button");
  refreshButton.type = "button";
  refreshButton.className = "secondary-action";
  refreshButton.textContent = "Renouveler l'autorisation";
  refreshButton.disabled = Boolean(emailState.loading) || (emailState.status !== "CONNECTED" && emailState.status !== "EXPIRED");
  refreshButton.addEventListener("click", () => actions.refreshToken());

  const disconnectButton = document.createElement("button");
  disconnectButton.type = "button";
  disconnectButton.className = "secondary-action";
  disconnectButton.textContent = "Deconnecter";
  disconnectButton.disabled = Boolean(emailState.loading) || emailState.status === "DISCONNECTED";
  disconnectButton.addEventListener("click", () => actions.disconnect());

  actionsRow.appendChild(connectButton);
  actionsRow.appendChild(syncButton);
  actionsRow.appendChild(refreshButton);
  actionsRow.appendChild(logsButton);
  actionsRow.appendChild(disconnectButton);
  wrapper.appendChild(actionsRow);

  const excelTitle = document.createElement("h4");
  excelTitle.textContent = "Excel Online (Microsoft 365)";
  wrapper.appendChild(excelTitle);

  if (excelState.status === "DISCONNECTED") {
    const disconnected = document.createElement("p");
    disconnected.className = "crm-warning-line";
    disconnected.textContent = "Aucun compte Microsoft connecte";
    wrapper.appendChild(disconnected);
  }

  if (excelState.message) {
    const msg = document.createElement("p");
    msg.className = excelState.error ? "crm-warning-line" : "crm-success-line";
    msg.textContent = excelState.message;
    wrapper.appendChild(msg);
  }

  const excelInfo = document.createElement("div");
  excelInfo.className = "crm-billing-summary";
  [
    `Statut Excel: ${statusLabel(excelState.status)}`,
    `Compte Excel: ${safeText(excelState.account_email, "-")}`,
    `Derniere sync Excel: ${formatDateTimeFr(excelState.last_sync_at)}`,
    `Autorisation valide jusqu'au: ${formatDateTimeFr(excelState.authorization_expires_at)}`,
    `Workbook courant: ${safeText(excelState.last_workbook_item_id, "-")}`,
    `Table courante: ${safeText(excelState.last_table_name, "-")}`,
    `Lignes lues: ${Number(excelState.last_rows_count || 0)}`
  ].forEach((line) => {
    const p = document.createElement("p");
    p.textContent = line;
    excelInfo.appendChild(p);
  });
  wrapper.appendChild(excelInfo);

  const excelActions = document.createElement("div");
  excelActions.className = "crm-bottom-actions";

  const excelConnect = document.createElement("button");
  excelConnect.type = "button";
  excelConnect.className = "primary-action";
  excelConnect.textContent = "Connecter Excel Online";
  excelConnect.disabled = Boolean(excelState.loading);
  excelConnect.addEventListener("click", () => actions.excelConnect());

  const excelSyncBoth = document.createElement("button");
  excelSyncBoth.type = "button";
  excelSyncBoth.className = "primary-action";
  excelSyncBoth.textContent = "Synchroniser les deux tableaux";
  excelSyncBoth.disabled = Boolean(excelState.loading) || excelState.status !== "CONNECTED";
  excelSyncBoth.addEventListener("click", () => actions.excelSyncBoth());

  const excelDisconnect = document.createElement("button");
  excelDisconnect.type = "button";
  excelDisconnect.className = "secondary-action";
  excelDisconnect.textContent = "Deconnecter Excel";
  excelDisconnect.disabled = Boolean(excelState.loading) || excelState.status === "DISCONNECTED";
  excelDisconnect.addEventListener("click", () => actions.excelDisconnect());

  excelActions.appendChild(excelConnect);
  excelActions.appendChild(excelSyncBoth);
  excelActions.appendChild(excelDisconnect);
  wrapper.appendChild(excelActions);

  (excelState.sources || []).forEach((source) => {
    renderExcelSourceSection(wrapper, source, excelState, {
      configure(sourceKey) {
        actions.openSourceConfig(sourceKey);
      },
      pickFile(sourceKey, itemId) {
        actions.pickSourceFile(sourceKey, itemId);
      },
      pickWorksheet(sourceKey, worksheetName) {
        actions.pickSourceWorksheet(sourceKey, worksheetName);
      },
      pickTable(sourceKey, tableName) {
        actions.pickSourceTable(sourceKey, tableName);
      },
      setMappingText(sourceKey, mappingText) {
        actions.setSourceMappingText(sourceKey, mappingText);
      },
      saveSource(sourceKey) {
        actions.saveSource(sourceKey);
      },
      preview(sourceKey) {
        actions.previewSource(sourceKey);
      },
      sync(sourceKey) {
        actions.syncSource(sourceKey);
      }
    });
  });

  if (Array.isArray(excelState.history) && excelState.history.length > 0) {
    const historyTitle = document.createElement("h4");
    historyTitle.textContent = "Journal global";
    wrapper.appendChild(historyTitle);

    const historyBox = document.createElement("div");
    historyBox.className = "crm-billing-summary";
    excelState.history.slice(0, 10).forEach((run) => {
      const p = document.createElement("p");
      p.textContent = `${run.runScope} | ${run.status} | lignes:${Number(run.rowsRead || 0)} | crees:${Number(run.createdClients || 0)} | maj:${Number(run.updatedClients || 0)} | conflits:${Number(run.conflictsCount || 0)}`;
      historyBox.appendChild(p);
    });
    wrapper.appendChild(historyBox);
  }

  const maintenanceTitle = document.createElement("h4");
  maintenanceTitle.textContent = "Maintenance";
  wrapper.appendChild(maintenanceTitle);

  const maintenanceHelp = document.createElement("p");
  maintenanceHelp.textContent = "Analyse et correction non destructive du classement Facturation (dry-run avant application).";
  wrapper.appendChild(maintenanceHelp);

  if (excelState.maintenanceMessage) {
    const p = document.createElement("p");
    p.className = excelState.maintenanceError ? "crm-warning-line" : "crm-success-line";
    p.textContent = excelState.maintenanceMessage;
    wrapper.appendChild(p);
  }

  const maintenanceActions = document.createElement("div");
  maintenanceActions.className = "crm-bottom-actions";

  const analyzeButton = document.createElement("button");
  analyzeButton.type = "button";
  analyzeButton.className = "secondary-action";
  analyzeButton.textContent = "Analyser les donnees mal classees";
  analyzeButton.disabled = Boolean(excelState.loading) || Boolean(excelState.maintenanceLoading);
  analyzeButton.addEventListener("click", () => actions.runClassificationRepair(true));

  const applyButton = document.createElement("button");
  applyButton.type = "button";
  applyButton.className = "primary-action";
  applyButton.textContent = "Appliquer la correction";
  applyButton.disabled = Boolean(excelState.loading) || Boolean(excelState.maintenanceLoading);
  applyButton.addEventListener("click", () => actions.runClassificationRepair(false));

  maintenanceActions.appendChild(analyzeButton);
  maintenanceActions.appendChild(applyButton);
  wrapper.appendChild(maintenanceActions);

  if (excelState.maintenanceReport) {
    const report = excelState.maintenanceReport;
    const block = document.createElement("div");
    block.className = "crm-billing-summary";
    [
      `${Number(report.analyzed || 0)} elements analyses`,
      `Factures reelles conservees: ${Number(report.keptInvoices || 0)}`,
      `Devis deplaces: ${Number(report.movedQuotes || 0)}`,
      `Devis signes deplaces: ${Number(report.movedSignedQuotes || 0)}`,
      `Elements a verifier: ${Number(report.toReview || 0)}`,
      `Clients detectes: ${Number(report.detectedClientRows || 0)}`,
      `Nouveaux clients: ${Number(report.createdClients || 0)}`,
      `Clients mis a jour: ${Number(report.updatedClients || 0)}`,
      `Doublons evites: ${Number(report.duplicatesAvoided || 0)}`,
      `Statut execution: ${safeText(report.status, "-")}`,
      `Sauvegarde: ${safeText(report.backupPath, "-")}`
    ].forEach((line) => {
      const p = document.createElement("p");
      p.textContent = line;
      block.appendChild(p);
    });
    wrapper.appendChild(block);
  }

  if (Array.isArray(excelState.maintenanceHistory) && excelState.maintenanceHistory.length > 0) {
    const historyTitle = document.createElement("h4");
    historyTitle.textContent = "Historique maintenance";
    wrapper.appendChild(historyTitle);

    const historyBox = document.createElement("div");
    historyBox.className = "crm-billing-summary";
    excelState.maintenanceHistory.slice(0, 8).forEach((run) => {
      const p = document.createElement("p");
      p.textContent = `${safeText(run.executedAt, "-")} | ${safeText(run.status, "-")} | analyses:${Number(run.analyzed || 0)} | clients crees:${Number(run.createdClients || 0)} | devis:${Number(run.movedQuotes || 0)} | devis signes:${Number(run.movedSignedQuotes || 0)}`;
      historyBox.appendChild(p);
    });
    wrapper.appendChild(historyBox);
  }

  const governanceTitle = document.createElement("h4");
  governanceTitle.textContent = "Gouvernance donnees (devis / purge / suppressions metier)";
  wrapper.appendChild(governanceTitle);

  const governanceHelp = document.createElement("p");
  governanceHelp.textContent = "Sequence recommandee: 1) diagnostic devis, 2) inventaire, 3) backup, 4) dry-run, 5) execution apres confirmation explicite. Les donnees fournisseur sont protegees.";
  wrapper.appendChild(governanceHelp);

  if (excelState.dataGovernanceMessage) {
    const msg = document.createElement("p");
    msg.className = excelState.dataGovernanceError ? "crm-warning-line" : "crm-success-line";
    msg.textContent = excelState.dataGovernanceMessage;
    wrapper.appendChild(msg);
  }

  const governanceTargetBox = document.createElement("div");
  governanceTargetBox.className = "crm-billing-summary";
  governanceTargetBox.innerHTML = `
    <p><strong>Cibles maintenance</strong></p>
    <label>projectId <input id="governance-project-id" type="text" value="${safeText(excelState.governanceTargets?.projectId, "")}"></label>
    <label>clientId <input id="governance-client-id" type="text" value="${safeText(excelState.governanceTargets?.clientId, "")}"></label>
    <label>quoteId <input id="governance-quote-id" type="text" value="${safeText(excelState.governanceTargets?.quoteId, "")}"></label>
    <label>quoteVersion <input id="governance-quote-version" type="number" min="1" step="1" value="${Number(excelState.governanceTargets?.quoteVersion || 1)}"></label>
  `;
  wrapper.appendChild(governanceTargetBox);

  const governanceFlags = document.createElement("div");
  governanceFlags.className = "crm-bottom-actions";
  governanceFlags.innerHTML = `
    <label><input id="governance-op-quotes" type="checkbox" ${excelState.governanceTargets?.includeQuotes ? "checked" : ""}> Purge devis</label>
    <label><input id="governance-op-dp" type="checkbox" ${excelState.governanceTargets?.includeDp ? "checked" : ""}> Purge DP</label>
    <label><input id="governance-op-project" type="checkbox" ${excelState.governanceTargets?.includeProject ? "checked" : ""}> Suppression projet</label>
    <label><input id="governance-op-client" type="checkbox" ${excelState.governanceTargets?.includeClient ? "checked" : ""}> Suppression client</label>
    <label><input id="governance-op-invoices" type="checkbox" ${excelState.governanceTargets?.includeInvoices ? "checked" : ""}> Purge factures client</label>
    <label><input id="governance-include-drafts" type="checkbox" ${excelState.governanceTargets?.includeDraftsForDp ? "checked" : ""}> DP: afficher brouillons</label>
  `;
  wrapper.appendChild(governanceFlags);

  const governanceActions = document.createElement("div");
  governanceActions.className = "crm-bottom-actions";
  const disableGov = Boolean(excelState.loading) || Boolean(excelState.dataGovernanceLoading);

  const governanceButtons = [
    { label: "Diagnostic persistence devis", cls: "secondary-action", onClick: () => actions.runQuoteDiagnostic() },
    { label: "Inventaire avant purge", cls: "secondary-action", onClick: () => actions.runDataInventory() },
    { label: "Creer backup", cls: "secondary-action", onClick: () => actions.runDataBackup() },
    { label: "Dry-run purge controlee", cls: "primary-action", onClick: () => actions.runPurgeDryRun() },
    { label: "Executer purge controlee", cls: "primary-action", onClick: () => actions.runPurgeExecute() },
    { label: "Supprimer devis (dry-run)", cls: "secondary-action", onClick: () => actions.runDeleteQuote(true) },
    { label: "Supprimer devis", cls: "secondary-action", onClick: () => actions.runDeleteQuote(false) },
    { label: "Restaurer devis", cls: "secondary-action", onClick: () => actions.runRestoreQuote() },
    { label: "Supprimer DP (dry-run)", cls: "secondary-action", onClick: () => actions.runDeleteDp(true) },
    { label: "Supprimer DP", cls: "secondary-action", onClick: () => actions.runDeleteDp(false) },
    { label: "Supprimer projet (dry-run)", cls: "secondary-action", onClick: () => actions.runDeleteProject(true) },
    { label: "Supprimer projet", cls: "secondary-action", onClick: () => actions.runDeleteProject(false) },
    { label: "Restaurer projet", cls: "secondary-action", onClick: () => actions.runRestoreProject() },
    { label: "Supprimer client (dry-run)", cls: "secondary-action", onClick: () => actions.runDeleteClient(true) },
    { label: "Supprimer client", cls: "secondary-action", onClick: () => actions.runDeleteClient(false) },
    { label: "Restaurer client", cls: "secondary-action", onClick: () => actions.runRestoreClient() },
  ];

  governanceButtons.forEach((cfg) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = cfg.cls;
    button.disabled = disableGov;
    button.textContent = cfg.label;
    button.addEventListener("click", cfg.onClick);
    governanceActions.appendChild(button);
  });
  wrapper.appendChild(governanceActions);

  governanceTargetBox.querySelector("#governance-project-id")?.addEventListener("input", (event) => {
    actions.setGovernanceTarget("projectId", event.target.value);
  });
  governanceTargetBox.querySelector("#governance-client-id")?.addEventListener("input", (event) => {
    actions.setGovernanceTarget("clientId", event.target.value);
  });
  governanceTargetBox.querySelector("#governance-quote-id")?.addEventListener("input", (event) => {
    actions.setGovernanceTarget("quoteId", event.target.value);
  });
  governanceTargetBox.querySelector("#governance-quote-version")?.addEventListener("change", (event) => {
    actions.setGovernanceTarget("quoteVersion", Number(event.target.value || 1));
  });

  governanceFlags.querySelector("#governance-op-quotes")?.addEventListener("change", (event) => {
    actions.setGovernanceTarget("includeQuotes", event.target.checked === true);
  });
  governanceFlags.querySelector("#governance-op-dp")?.addEventListener("change", (event) => {
    actions.setGovernanceTarget("includeDp", event.target.checked === true);
  });
  governanceFlags.querySelector("#governance-op-project")?.addEventListener("change", (event) => {
    actions.setGovernanceTarget("includeProject", event.target.checked === true);
  });
  governanceFlags.querySelector("#governance-op-client")?.addEventListener("change", (event) => {
    actions.setGovernanceTarget("includeClient", event.target.checked === true);
  });
  governanceFlags.querySelector("#governance-op-invoices")?.addEventListener("change", (event) => {
    actions.setGovernanceTarget("includeInvoices", event.target.checked === true);
  });
  governanceFlags.querySelector("#governance-include-drafts")?.addEventListener("change", (event) => {
    actions.setGovernanceTarget("includeDraftsForDp", event.target.checked === true);
  });

  const governanceDataBlocks = [
    ["Diagnostic devis", excelState.quoteDiagnostic],
    ["Inventaire", excelState.dataGovernanceInventory],
    ["Backup", excelState.dataGovernanceBackup],
    ["Dry-run", excelState.dataGovernanceDryRun],
    ["Execution", excelState.dataGovernanceExecute],
  ];

  governanceDataBlocks.forEach(([titleText, payload]) => {
    if (!payload) {
      return;
    }
    const titleNode = document.createElement("h5");
    titleNode.textContent = String(titleText);
    wrapper.appendChild(titleNode);
    const pre = document.createElement("pre");
    pre.className = "crm-json-preview";
    pre.textContent = JSON.stringify(payload, null, 2);
    wrapper.appendChild(pre);
  });

  container.appendChild(wrapper);
}

export function createCrmWorkspace(options = {}) {
  const pageRoot = options.pageRoot;
  if (!pageRoot) {
    throw new Error("CrmWorkspace: pageRoot missing");
  }

  const storagePrefix = String(options.storagePrefix || "sctd-solar-study-pro-v10");
  const storageLastKey = String(options.storageLastKey || `${storagePrefix}:last`);
  const openStudyQuote = typeof options.openStudyQuote === "function" ? options.openStudyQuote : (() => {});
  const openProjectByStorageKey = typeof options.openProjectByStorageKey === "function" ? options.openProjectByStorageKey : (() => {});

  let activeModule = "clients";
  let emailStatus = { ...DEFAULT_EMAIL_STATUS };
  let excelStatus = { ...DEFAULT_EXCEL_STATUS };
  let gmailInsights = {
    status: "DISCONNECTED",
    account_email: null,
    last_sync_at: null,
    total_imported_documents: 0,
    documents_to_verify: 0,
    documents_linked_to_client: 0,
    recent_documents: [],
    top_clients: []
  };
  let emailLoading = false;
  let emailFeedback = "";
  let emailError = false;
  let excelLoading = false;
  let excelFeedback = "";
  let excelError = false;
  let excelFiles = [];
  let excelSources = [];
  let excelSourceForms = {};
  let excelPreviews = {};
  let excelHistory = [];
  let excelTop = 200;
  let dashboardState = {
    loading: true,
    error: "",
    stats: {
      clientsTotal: 0,
      signedQuotes: 0,
      documentsToVerify: 0,
      pendingInvoices: 0,
      billingOverview: null,
      billingAmountTtc: 0,
      billingPaidTtc: 0,
      suppliersOrders: 0,
      recentGmailDocs: []
    },
    clientsRows: []
  };
  let maintenanceLoading = false;
  let maintenanceMessage = "";
  let maintenanceError = false;
  let maintenanceReport = null;
  let maintenanceHistory = [];
  let dataGovernanceLoading = false;
  let dataGovernanceMessage = "";
  let dataGovernanceError = false;
  let dataGovernanceInventory = null;
  let dataGovernanceBackup = null;
  let dataGovernanceDryRun = null;
  let dataGovernanceExecute = null;
  let quoteDiagnostic = null;
  let governanceTargets = {
    projectId: "",
    clientId: "",
    quoteId: "",
    quoteVersion: 1,
    includeQuotes: true,
    includeDp: true,
    includeProject: false,
    includeClient: false,
    includeInvoices: false,
    includeDraftsForDp: false,
  };
  let wattuneedLoading = false;
  let wattuneedStatus = {
    connected: false,
    accountLabel: "",
    lastSuccessfulSyncAt: null,
    sessionExpiresAt: null,
    requiresLogin: true
  };
  let wattuneedOrders = { rows: [] };
  let wattuneedPreview = {};
  let wattuneedDecisions = {};
  let wattuneedMatchDetailsByRef = {};
  let wattuneedOrderDetailsByRef = {};
  let wattuneedActiveOrderRef = "";
  let wattuneedCenter = {
    rows: [],
    dashboard: {
      recognized: 0,
      toReview: 0,
      unrecognized: 0,
      recognitionRate: 0,
      target95: false
    }
  };
  let wattuneedJournal = { rows: [], count: 0 };
  let wattuneedLimit = 50;
  let wattuneedMessage = "";
  let wattuneedError = false;
  let validationCenterLoading = false;
  let validationCenterError = false;
  let validationCenterMessage = "";
  let validationCenterExportLoading = false;
  let validationCenterRows = [];
  let validationCenterSummary = {
    dossiersTestes: 0,
    ecartsConformes: 0,
    avertissements: 0,
    bloquants: 0,
    donneesManquantes: 0,
    ecartsRestantsAValider: 0,
    pourcentageConformite: 0,
    totalRows: 0
  };
  let validationCenterAvailableFilters = {
    dossiers: [],
    components: [],
    gapTypes: [],
    statuses: []
  };
  let validationCenterQuery = {
    severity: "",
    dossier: "",
    composant: "",
    source: "",
    gapType: "",
    validationStatus: ""
  };
  let validationCenterHistoryRows = [];
  let validationCenterSelectedRowIds = [];
  let validationCenterExpandedRowIds = [];
  let validationCenterRowForms = {};
  let validationCenterBatchForm = {
    user: "local-user",
    oldValue: "",
    newValue: "",
    sourceRetained: "ElectricalGraph",
    justification: "",
    documentReference: "",
    action: "valider_graph",
    validationStatus: "A_ANALYSER",
    confirmPropagation: false
  };

  function setEmailFeedback(message, isError = false) {
    emailFeedback = safeText(message, "");
    emailError = Boolean(isError);
  }

  function setWattuneedFeedback(message, isError = false) {
    wattuneedMessage = safeText(message, "");
    wattuneedError = Boolean(isError);
  }

  function setValidationCenterFeedback(message, isError = false) {
    validationCenterMessage = safeText(message, "");
    validationCenterError = Boolean(isError);
  }

  function setExcelFeedback(message, isError = false) {
    excelFeedback = safeText(message, "");
    excelError = Boolean(isError);
  }

  function setMaintenanceFeedback(message, isError = false) {
    maintenanceMessage = safeText(message, "");
    maintenanceError = Boolean(isError);
  }

  function setGovernanceFeedback(message, isError = false) {
    dataGovernanceMessage = safeText(message, "");
    dataGovernanceError = Boolean(isError);
  }

  function buildGovernanceOperations() {
    const operations = [];
    if (governanceTargets.includeQuotes) operations.push("quotes");
    if (governanceTargets.includeDp) operations.push("dp");
    if (governanceTargets.includeProject) operations.push("project");
    if (governanceTargets.includeClient) operations.push("client");
    if (governanceTargets.includeInvoices) operations.push("invoices");
    return operations;
  }

  function buildValidationCenterQueryString() {
    const params = new URLSearchParams();
    Object.entries(validationCenterQuery).forEach(([key, value]) => {
      const token = safeText(value, "");
      if (!token) {
        return;
      }
      params.set(key, token);
    });
    const query = params.toString();
    return query ? `?${query}` : "";
  }

  function ensureValidationRowForm(row) {
    const rowId = String(row?.rowId || "");
    if (!rowId || validationCenterRowForms[rowId]) {
      return;
    }
    validationCenterRowForms[rowId] = {
      user: "local-user",
      oldValue: "",
      newValue: "",
      sourceRetained: "ElectricalGraph",
      justification: "",
      documentReference: "",
      action: Array.isArray(row?.actionSuggestions) && row.actionSuggestions.length ? String(row.actionSuggestions[0]) : "valider_graph",
      validationStatus: safeText(row?.validationStatus, "A_ANALYSER") || "A_ANALYSER",
      confirmPropagation: false
    };
  }

  async function loadValidationCenterRows(options = {}) {
    const preserveFeedback = Boolean(options.preserveFeedback);
    validationCenterLoading = true;
    render();
    try {
      const payload = await crmApi(`/api/crm/digital-twin/validation-center/v1/rows${buildValidationCenterQueryString()}`);
      validationCenterRows = Array.isArray(payload?.rows) ? payload.rows : [];
      validationCenterSummary = payload?.summary || validationCenterSummary;
      validationCenterAvailableFilters = payload?.filters || validationCenterAvailableFilters;
      validationCenterSelectedRowIds = validationCenterSelectedRowIds.filter((rowId) => validationCenterRows.some((row) => row.rowId === rowId));
      validationCenterExpandedRowIds = validationCenterExpandedRowIds.filter((rowId) => validationCenterRows.some((row) => row.rowId === rowId));
      validationCenterRows.forEach((row) => ensureValidationRowForm(row));
      if (!preserveFeedback) {
        setValidationCenterFeedback("");
      }
    } catch (error) {
      setValidationCenterFeedback(error instanceof Error ? error.message : "Impossible de charger le centre de validation.", true);
    } finally {
      validationCenterLoading = false;
      render();
    }
  }

  async function loadValidationCenterHistory(options = {}) {
    const preserveFeedback = Boolean(options.preserveFeedback);
    try {
      const payload = await crmApi("/api/crm/digital-twin/validation-center/v1/history?limit=300");
      validationCenterHistoryRows = Array.isArray(payload?.rows) ? payload.rows : [];
      if (!preserveFeedback && !validationCenterError) {
        setValidationCenterFeedback("");
      }
    } catch (error) {
      setValidationCenterFeedback(error instanceof Error ? error.message : "Impossible de charger l'historique.", true);
    }
  }

  async function submitValidationDecision(rowId) {
    const form = validationCenterRowForms[rowId] || {};
    validationCenterLoading = true;
    setValidationCenterFeedback("");
    render();
    try {
      await crmApi(`/api/crm/digital-twin/validation-center/v1/rows/${encodeURIComponent(rowId)}/decision`, {
        method: "POST",
        body: form
      });
      setValidationCenterFeedback(`Decision enregistree pour ${rowId}.`);
      await loadValidationCenterRows({ preserveFeedback: true });
      await loadValidationCenterHistory({ preserveFeedback: true });
    } catch (error) {
      setValidationCenterFeedback(error instanceof Error ? error.message : "Echec de validation.", true);
    } finally {
      validationCenterLoading = false;
      render();
    }
  }

  async function submitValidationBatch() {
    validationCenterLoading = true;
    setValidationCenterFeedback("");
    render();
    try {
      const payload = {
        ...validationCenterBatchForm,
        rowIds: validationCenterSelectedRowIds
      };
      const result = await crmApi("/api/crm/digital-twin/validation-center/v1/batch-decision", {
        method: "POST",
        body: payload
      });
      setValidationCenterFeedback(`Validation par lot terminee (${Number(result?.count || 0)} ligne(s), batch ${safeText(result?.batchId, "-")}).`);
      await loadValidationCenterRows({ preserveFeedback: true });
      await loadValidationCenterHistory({ preserveFeedback: true });
    } catch (error) {
      setValidationCenterFeedback(error instanceof Error ? error.message : "Echec validation par lot.", true);
    } finally {
      validationCenterLoading = false;
      render();
    }
  }

  function downloadBlob(content, mimeType, fileName) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  async function exportValidationReport(formatName) {
    validationCenterExportLoading = true;
    setValidationCenterFeedback("");
    render();
    try {
      const payload = await crmApi(`/api/crm/digital-twin/validation-center/v1/report?format=${encodeURIComponent(formatName)}`);
      if (payload.format === "json") {
        downloadBlob(JSON.stringify(payload.payload || {}, null, 2), "application/json", "validation-digital-twin-v1.json");
      } else if (payload.format === "html") {
        downloadBlob(String(payload.content || ""), "text/html;charset=utf-8", "validation-digital-twin-v1.html");
      } else if (payload.format === "pdf") {
        const base64 = safeText(payload.contentBase64, "");
        const binary = window.atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
        downloadBlob(bytes, payload.mimeType || "application/pdf", "validation-digital-twin-v1.pdf");
      }
      setValidationCenterFeedback(`Export ${String(formatName || "").toUpperCase()} genere.`);
    } catch (error) {
      setValidationCenterFeedback(error instanceof Error ? error.message : "Echec export rapport.", true);
    } finally {
      validationCenterExportLoading = false;
      render();
    }
  }

  function resetWattuneedPreview() {
    wattuneedPreview = {};
    wattuneedDecisions = {};
    wattuneedOrders = { rows: [] };
    wattuneedMatchDetailsByRef = {};
    wattuneedOrderDetailsByRef = {};
    wattuneedActiveOrderRef = "";
    setWattuneedFeedback("Apercu Wattuneed reinitialise.");
    render();
  }

  function setWattuneedGlobalDecision(action) {
    const rows = [
      ...(wattuneedPreview.associationsCertaines || []),
      ...(wattuneedPreview.associationsAVerifierList || []),
      ...(wattuneedPreview.nouveauxClientsProposes || []),
      ...(wattuneedPreview.commandesNonRapprochees || [])
    ];
    rows.forEach((row) => {
      if (!row?.supplierOrderReference) {
        return;
      }
      wattuneedDecisions[row.supplierOrderReference] = {
        supplierOrderReference: row.supplierOrderReference,
        action,
        clientId: row.proposedClientId || null
      };
    });
    setWattuneedFeedback(`Decision globale appliquee a ${rows.length} dossier(s): ${action}.`);
    render();
  }

  async function loadWattuneedStatus() {
    try {
      wattuneedStatus = await crmApi("/api/integrations/wattuneed/status");
    } catch {
      // Keep module visible even when connector is not configured yet.
    }
  }

  async function loadWattuneedOrders() {
    try {
      wattuneedOrders = await crmApi("/api/integrations/wattuneed/orders");
    } catch {
      wattuneedOrders = { rows: [] };
    }
  }

  async function loadWattuneedReconciliationCenter() {
    try {
      wattuneedCenter = await crmApi("/api/integrations/wattuneed/reconciliation-center");
    } catch {
      wattuneedCenter = {
        rows: [],
        dashboard: {
          recognized: 0,
          toReview: 0,
          unrecognized: 0,
          recognitionRate: 0,
          target95: false
        }
      };
    }
  }

  async function loadWattuneedJournal() {
    try {
      wattuneedJournal = await crmApi("/api/integrations/wattuneed/reconciliation-journal?limit=120");
    } catch {
      wattuneedJournal = { rows: [], count: 0 };
    }
  }

  async function runWattuneedAction(actionFn, successMessage) {
    wattuneedLoading = true;
    setWattuneedFeedback("");
    render();
    try {
      const payload = await actionFn();
      if (successMessage) {
        setWattuneedFeedback(successMessage);
      }
      await loadWattuneedStatus();
      await loadWattuneedOrders();
      await loadWattuneedReconciliationCenter();
      await loadWattuneedJournal();
      return payload;
    } catch (error) {
      setWattuneedFeedback(error instanceof Error ? error.message : "Erreur integration Wattuneed.", true);
      return null;
    } finally {
      wattuneedLoading = false;
      render();
    }
  }

  async function loadEmailStatus(options = {}) {
    const preserveFeedback = Boolean(options.preserveFeedback);
    emailLoading = true;
    render();
    try {
      const payload = await crmApi("/api/crm/email/status");
      emailStatus = { ...DEFAULT_EMAIL_STATUS, ...payload };
      if (!preserveFeedback) {
        setEmailFeedback("");
      }
    } catch (error) {
      setEmailFeedback(error instanceof Error ? error.message : "Impossible de lire le statut email.", true);
    } finally {
      emailLoading = false;
      render();
    }
  }

  async function loadExcelStatus(options = {}) {
    const preserveFeedback = Boolean(options.preserveFeedback);
    excelLoading = true;
    render();
    try {
      const payload = await crmApi("/api/crm/excel/status");
      excelStatus = { ...DEFAULT_EXCEL_STATUS, ...payload };
      const sourcesPayload = await crmApi("/api/crm/excel/sources");
      excelSources = Array.isArray(sourcesPayload.sources) ? sourcesPayload.sources : [];

      const historyPayload = await crmApi("/api/crm/excel/history?limit=20");
      excelHistory = Array.isArray(historyPayload.runs) ? historyPayload.runs : [];

      // Keep form state aligned with persisted source setup.
      excelSources.forEach((source) => {
        const existing = excelSourceForms[source.sourceKey] || {};
        excelSourceForms[source.sourceKey] = {
          ...existing,
          itemId: existing.itemId || source.itemId || "",
          driveId: existing.driveId || source.driveId || "",
          workbookName: existing.workbookName || source.workbookName || "",
          worksheetName: existing.worksheetName || source.worksheetName || "",
          tableName: existing.tableName || source.tableName || "",
          columnMappingText: existing.columnMappingText || JSON.stringify(source.columnMapping || {}, null, 2),
          tables: existing.tables || [],
          worksheets: existing.worksheets || [],
          headers: existing.headers || []
        };
      });

      if (!preserveFeedback) {
        setExcelFeedback("");
      }
    } catch (error) {
      setExcelFeedback(error instanceof Error ? error.message : "Impossible de lire le statut Excel.", true);
    } finally {
      excelLoading = false;
      render();
    }
  }

  async function runExcelAction(actionName, actionFn) {
    excelLoading = true;
    setExcelFeedback("");
    render();
    try {
      const payload = await actionFn();
      if (actionName === "sync-both") {
        setExcelFeedback(
          `Synchronisation double terminee: ${Number(payload.createdClients || 0)} client(s) crees, ${Number(payload.updatedClients || 0)} client(s) mis a jour, ${Number(payload.duplicatesBetweenSources || 0)} doublon(s) detecte(s).`
        );
      } else if (actionName === "disconnect") {
        setExcelFeedback("Connexion Excel supprimee.");
      }
      await loadExcelStatus({ preserveFeedback: true });
      return payload;
    } catch (error) {
      setExcelFeedback(error instanceof Error ? error.message : "Erreur integration Excel Online.", true);
      return null;
    } finally {
      excelLoading = false;
      render();
    }
  }

  async function ensureExcelFilesLoaded() {
    if (excelFiles.length > 0) {
      return;
    }
    const filesPayload = await crmApi("/api/crm/excel/files?top=120");
    excelFiles = Array.isArray(filesPayload.files) ? filesPayload.files : [];
  }

  async function loadSourceMetadata(sourceKey) {
    const form = excelSourceForms[sourceKey] || {};
    if (!form.itemId) {
      return;
    }
    const file = excelFiles.find((entry) => entry.itemId === form.itemId) || null;
    const driveId = form.driveId || file?.driveId || "";
    const params = new URLSearchParams({ itemId: form.itemId });
    if (driveId) {
      params.set("driveId", driveId);
    }
    const payload = await crmApi(`/api/crm/excel/workbook-metadata?${params.toString()}`);
    const tables = Array.isArray(payload.tables) ? payload.tables : [];
    const worksheets = Array.isArray(payload.worksheets) ? payload.worksheets : [];
    const selectedTable = tables.find((table) => table.name === form.tableName) || tables[0] || null;

    excelSourceForms[sourceKey] = {
      ...form,
      driveId,
      workbookName: form.workbookName || file?.name || "",
      worksheets,
      tables,
      tableName: form.tableName || selectedTable?.name || "",
      worksheetName: form.worksheetName || selectedTable?.worksheetName || "",
      headers: selectedTable?.headers || []
    };
  }

  function parseMappingText(mappingText) {
    try {
      const parsed = JSON.parse(mappingText || "{}");
      return typeof parsed === "object" && parsed ? parsed : {};
    } catch {
      throw new Error("Mapping JSON invalide. Exemple: {\"fullName\":\"Prospect\",\"email\":\"Mail\"}");
    }
  }

  async function openSourceConfig(sourceKey) {
    excelLoading = true;
    setExcelFeedback("");
    render();
    try {
      await ensureExcelFilesLoaded();
      const current = excelSourceForms[sourceKey] || { open: false };
      excelSourceForms[sourceKey] = { ...current, open: !current.open };
      if (excelSourceForms[sourceKey].open && excelSourceForms[sourceKey].itemId) {
        await loadSourceMetadata(sourceKey);
      }
    } catch (error) {
      setExcelFeedback(error instanceof Error ? error.message : "Impossible de charger la configuration source.", true);
    } finally {
      excelLoading = false;
      render();
    }
  }

  async function previewSource(sourceKey) {
    excelLoading = true;
    setExcelFeedback("");
    render();
    try {
      const form = excelSourceForms[sourceKey] || {};
      const mapping = parseMappingText(form.columnMappingText || "{}");
      const payload = await crmApi(`/api/crm/excel/sources/${sourceKey}/preview`, {
        method: "POST",
        body: {
          top: excelTop,
          hasHeader: true,
          columnMap: mapping
        },
        timeoutMs: 180000
      });
      excelPreviews[sourceKey] = payload;
      setExcelFeedback(`${sourceKey}: apercu charge (${Number(payload.rowsRead || 0)} lignes).`);
      await loadExcelStatus({ preserveFeedback: true });
    } catch (error) {
      setExcelFeedback(error instanceof Error ? error.message : "Echec previsualisation source.", true);
    } finally {
      excelLoading = false;
      render();
    }
  }

  async function syncSource(sourceKey) {
    excelLoading = true;
    setExcelFeedback("");
    render();
    try {
      const form = excelSourceForms[sourceKey] || {};
      const mapping = parseMappingText(form.columnMappingText || "{}");
      const payload = await crmApi(`/api/crm/excel/sources/${sourceKey}/sync`, {
        method: "POST",
        body: {
          top: excelTop,
          hasHeader: true,
          columnMap: mapping,
          decisions: [],
          allowConflictOverwrite: false
        },
        timeoutMs: 180000
      });
      setExcelFeedback(
        `${sourceKey}: sync terminee (${Number(payload.createdClients || 0)} crees, ${Number(payload.updatedClients || 0)} mis a jour, ${Number(payload.conflictsToReview || 0)} conflits).`
      );
      await loadExcelStatus({ preserveFeedback: true });
    } catch (error) {
      setExcelFeedback(error instanceof Error ? error.message : "Echec synchronisation source.", true);
    } finally {
      excelLoading = false;
      render();
    }
  }

  async function connectExcel() {
    excelLoading = true;
    setExcelFeedback("");
    render();
    try {
      const payload = await crmApi("/api/crm/excel/connect");
      const authUrl = safeText(payload.auth_url, "");
      if (!authUrl) {
        throw new Error("URL OAuth Excel introuvable.");
      }

      const popup = window.open(authUrl, "excel_oauth", "popup=true,width=520,height=720");
      if (!popup) {
        throw new Error("Popup bloquee. Autorisez les popups puis recommencez.");
      }

      await new Promise((resolve) => {
        let completed = false;
        const finish = () => {
          if (completed) {
            return;
          }
          completed = true;
          window.removeEventListener("message", onMessage);
          window.clearInterval(closePoll);
          resolve();
        };

        const onMessage = (event) => {
          const data = event?.data || {};
          if (data.type !== "excel-oauth") {
            return;
          }
          if (data.ok) {
            setExcelFeedback("Connexion Excel Online validee.");
          } else {
            setExcelFeedback(safeText(data.error, "Connexion Excel annulee."), true);
          }
          finish();
        };

        const closePoll = window.setInterval(() => {
          if (popup.closed) {
            finish();
          }
        }, 600);

        window.addEventListener("message", onMessage);
      });

      await loadExcelStatus({ preserveFeedback: true });
      await ensureExcelFilesLoaded();
    } catch (error) {
      setExcelFeedback(error instanceof Error ? error.message : "Impossible de connecter Excel Online.", true);
    } finally {
      excelLoading = false;
      render();
    }
  }

  async function runEmailAction(actionName, actionFn) {
    emailLoading = true;
    if (actionName === "sync") {
      setEmailFeedback("Synchronisation Gmail en cours, merci de patienter...");
    } else {
      setEmailFeedback("");
    }
    render();
    const loadingGuard = window.setTimeout(() => {
      if (!emailLoading) {
        return;
      }
      emailLoading = false;
      setEmailFeedback("La synchronisation prend trop de temps. Reessayez dans quelques secondes.", true);
      render();
    }, 65000);
    try {
      const payload = await actionFn();
      emailStatus = { ...DEFAULT_EMAIL_STATUS, ...payload };
      if (actionName === "sync") {
        setEmailFeedback(
          `Synchronisation terminee: ${Number(payload.imported_new_documents || 0)} nouveau(x) document(s), ${Number(payload.duplicates_detected || 0)} doublon(s), ${Number(payload.failed_messages || 0)} email(s) ignores, ${Number(payload.failed_attachments || 0)} piece(s) jointe(s) ignoree(s).`
        );
      } else if (actionName === "disconnect") {
        setEmailFeedback("Connexion Gmail supprimee avec succes.");
      } else if (actionName === "refresh") {
        setEmailFeedback("Autorisation Gmail renouvelee.");
      }
      loadGmailInsights();
    } catch (error) {
      setEmailFeedback(error instanceof Error ? error.message : "Erreur email CRM.", true);
    } finally {
      window.clearTimeout(loadingGuard);
      emailLoading = false;
      render();
    }
  }

  async function connectEmail() {
    emailLoading = true;
    setEmailFeedback("");
    render();
    try {
      const payload = await crmApi("/api/crm/email/google/connect");
      const authUrl = safeText(payload.auth_url, "");
      if (!authUrl) {
        throw new Error("URL OAuth Gmail introuvable.");
      }

      const popup = window.open(authUrl, "gmail_oauth", "popup=true,width=520,height=720");
      if (!popup) {
        throw new Error("Popup bloquee. Autorisez les popups puis recommencez.");
      }

      let oauthMessageReceived = false;
      let oauthMessageSuccess = false;
      let oauthMessageError = "";

      await new Promise((resolve) => {
        let completed = false;
        const finish = () => {
          if (completed) {
            return;
          }
          completed = true;
          window.removeEventListener("message", onMessage);
          window.clearInterval(closePoll);
          resolve();
        };

        const onMessage = (event) => {
          const data = event?.data || {};
          if (data.type !== "gmail-oauth") {
            return;
          }
          oauthMessageReceived = true;
          if (data.ok) {
            oauthMessageSuccess = true;
            setEmailFeedback("Connexion Gmail validee.");
          } else {
            oauthMessageError = safeText(data.error, "Connexion Gmail annulee.");
            setEmailFeedback(oauthMessageError, true);
          }
          finish();
        };

        const closePoll = window.setInterval(() => {
          if (popup.closed) {
            finish();
          }
        }, 600);

        window.addEventListener("message", onMessage);
      });

      await loadEmailStatus({ preserveFeedback: true });

      if (emailStatus.status === "CONNECTED") {
        setEmailFeedback("Connexion Gmail active.");
        await loadGmailInsights();
      } else if (oauthMessageReceived && !oauthMessageSuccess) {
        setEmailFeedback(oauthMessageError || "Autorisation Gmail refusee ou invalide.", true);
      } else {
        setEmailFeedback(
          "Autorisation fermee sans confirmation. Verifiez les popups et que le compte sctd.pro@gmail.com est autorise en test OAuth.",
          true
        );
      }
    } catch (error) {
      setEmailFeedback(error instanceof Error ? error.message : "Impossible de connecter Gmail.", true);
    } finally {
      emailLoading = false;
      render();
    }
  }

  async function loadGmailInsights() {
    try {
      const payload = await crmApi("/api/crm/email/insights");
      gmailInsights = {
        ...gmailInsights,
        ...payload
      };
    } catch {
      // Keep assistant operational even when insights endpoint is temporarily unavailable.
    }
  }

  async function loadDashboardStats() {
    dashboardState.loading = true;
    dashboardState.error = "";
    render();
    try {
      const [clientsPayload, emailPayload, insightsPayload, suppliersPayload, billingPayload] = await Promise.all([
        crmApi("/api/crm/clients/v1?page=1&page_size=120"),
        crmApi("/api/crm/email/status"),
        crmApi("/api/crm/email/insights"),
        crmApi("/api/integrations/wattuneed/orders"),
        crmApi("/api/crm/billing/overview")
      ]);

      const clientRows = Array.isArray(clientsPayload?.rows) ? clientsPayload.rows : [];
      const activeClients = clientRows;
      const totalClients = Number(clientsPayload?.total || activeClients.length || 0);
      const signedQuotes = Number(emailPayload?.signed_quotes_detected || insightsPayload?.total_imported_documents || 0);
      const documentsToVerify = Number(emailPayload?.documents_to_verify || insightsPayload?.documents_to_verify || 0);
      const suppliersOrders = Array.isArray(suppliersPayload?.rows) ? suppliersPayload.rows.length : 0;
      const billingOverview = billingPayload || null;
      const invoiceRows = (Array.isArray(billingOverview?.tabs?.invoices) ? billingOverview.tabs.invoices : []).filter((item) => {
        const detectedType = String(item?.detectedType || "").toUpperCase();
        const invoiceNumber = String(item?.invoiceNumber || "").toUpperCase();
        return detectedType === "INVOICE" && /^SFC-\d+/.test(invoiceNumber);
      });

      dashboardState.stats = {
        clientsTotal: totalClients,
        signedQuotes,
        documentsToVerify,
        pendingInvoices: invoiceRows.length,
        billingOverview,
        billingAmountTtc: 0,
        billingPaidTtc: 0,
        suppliersOrders,
        recentGmailDocs: Array.isArray(insightsPayload?.recent_documents) ? insightsPayload.recent_documents : []
      };
      dashboardState.clientsRows = activeClients;
      dashboardState.loading = false;
      dashboardState.error = "";
    } catch (error) {
      dashboardState.loading = false;
      dashboardState.error = error instanceof Error ? error.message : "Impossible de charger les statistiques CRM.";
    } finally {
      render();
    }
  }

  async function loadMaintenanceHistory() {
    try {
      const payload = await crmApi("/api/crm/maintenance/classification/history?limit=20");
      maintenanceHistory = Array.isArray(payload?.runs) ? payload.runs : [];
    } catch {
      maintenanceHistory = [];
    }
  }

  async function runClassificationRepair(dryRun) {
    maintenanceLoading = true;
    setMaintenanceFeedback("");
    render();
    try {
      const payload = await crmApi("/api/crm/maintenance/classification/repair", {
        method: "POST",
        body: { dryRun: Boolean(dryRun) },
        timeoutMs: 240000
      });
      maintenanceReport = payload;
      const headline = `${Number(payload.analyzed || 0)} elements analyses | factures:${Number(payload.keptInvoices || 0)} | devis:${Number(payload.movedQuotes || 0)} | devis signes:${Number(payload.movedSignedQuotes || 0)} | a verifier:${Number(payload.toReview || 0)} | clients crees:${Number(payload.createdClients || 0)}`;
      setMaintenanceFeedback(Boolean(dryRun) ? `Dry-run termine: ${headline}` : `Correction appliquee: ${headline}`, false);
      await loadMaintenanceHistory();
      await loadDashboardStats();
    } catch (error) {
      setMaintenanceFeedback(error instanceof Error ? error.message : "Echec maintenance CRM.", true);
    } finally {
      maintenanceLoading = false;
      render();
    }
  }

  async function runGovernanceAction(action) {
    dataGovernanceLoading = true;
    setGovernanceFeedback("");
    render();
    try {
      await action();
    } catch (error) {
      setGovernanceFeedback(error instanceof Error ? error.message : "Erreur gouvernance des donnees.", true);
    } finally {
      dataGovernanceLoading = false;
      render();
    }
  }

  async function executeQuotePersistenceDiagnostic() {
    await runGovernanceAction(async () => {
      const payload = await crmApi("/api/crm/maintenance/quote-persistence/diagnostic", {
        method: "POST",
        body: {
          projectId: safeText(governanceTargets.projectId, "") || null
        }
      });
      quoteDiagnostic = payload;
      setGovernanceFeedback(`Diagnostic devis termine: ${Number(payload.quoteRows || 0)} devis projet, ${Number(payload.registeredQuotes || 0)} references globales.`);
    });
  }

  async function executeDataInventory() {
    await runGovernanceAction(async () => {
      const payload = await crmApi("/api/crm/maintenance/data-purge/inventory");
      dataGovernanceInventory = payload;
      setGovernanceFeedback(`Inventaire genere: clients ${Number(payload.tables?.clients || 0)}, projets ${Number(payload.tables?.projectStates || 0)}, commandes fournisseurs ${Number(payload.tables?.supplierOrders || 0)}.`);
    });
  }

  async function executeDataBackup() {
    await runGovernanceAction(async () => {
      const payload = await crmApi("/api/crm/maintenance/data-purge/backup", {
        method: "POST",
        body: { actor: "crm-ui" }
      });
      dataGovernanceBackup = payload;
      setGovernanceFeedback(`Backup cree: ${safeText(payload.backupPath, "-")}`);
    });
  }

  async function executePurgeDryRun() {
    await runGovernanceAction(async () => {
      const operations = buildGovernanceOperations();
      const payload = await crmApi("/api/crm/maintenance/data-purge/dry-run", {
        method: "POST",
        body: {
          actor: "crm-ui",
          operations,
          projectIds: safeText(governanceTargets.projectId, "") ? [safeText(governanceTargets.projectId, "")] : [],
          clientIds: safeText(governanceTargets.clientId, "") ? [safeText(governanceTargets.clientId, "")] : [],
        }
      });
      dataGovernanceDryRun = payload;
      const blockerCount = Array.isArray(payload.blockers) ? payload.blockers.length : 0;
      setGovernanceFeedback(blockerCount > 0
        ? `Dry-run termine avec ${blockerCount} blocage(s) fournisseur.`
        : "Dry-run termine sans blocage.");
    });
  }

  async function executePurgeExecute() {
    await runGovernanceAction(async () => {
      const operations = buildGovernanceOperations();
      const payload = await crmApi("/api/crm/maintenance/data-purge/execute", {
        method: "POST",
        body: {
          actor: "crm-ui",
          operations,
          projectIds: safeText(governanceTargets.projectId, "") ? [safeText(governanceTargets.projectId, "")] : [],
          clientIds: safeText(governanceTargets.clientId, "") ? [safeText(governanceTargets.clientId, "")] : [],
          confirmationPhrase: "CONFIRMER_PURGE"
        }
      });
      dataGovernanceExecute = payload;
      setGovernanceFeedback(payload.executed === true
        ? `Purge executee: ${Number((payload.actions || []).length)} action(s).`
        : `Purge refusee: ${safeText(payload.reason, "raison inconnue")}`,
      payload.executed !== true);
      await loadDashboardStats();
    });
  }

  async function executeBusinessDeleteQuote(dryRun) {
    await runGovernanceAction(async () => {
      const payload = await crmApi("/api/crm/maintenance/business-delete/quote", {
        method: "POST",
        body: {
          projectId: safeText(governanceTargets.projectId, ""),
          quoteId: safeText(governanceTargets.quoteId, ""),
          quoteVersion: Number(governanceTargets.quoteVersion || 1),
          actor: "crm-ui",
          dryRun: Boolean(dryRun),
        }
      });
      setGovernanceFeedback(Boolean(dryRun)
        ? `Suppression devis simulée: ${Number(payload.removedCount || 0)} element(s).`
        : `Suppression devis appliquée: ${Number(payload.removedCount || 0)} element(s).`);
      if (!dryRun) {
        window.dispatchEvent(new CustomEvent("quotes:data-changed", {
          detail: { source: "crm-governance", action: "quote-deleted" }
        }));
      }
      await executeQuotePersistenceDiagnostic();
    });
  }

  async function executeBusinessRestoreQuote() {
    await runGovernanceAction(async () => {
      await crmApi("/api/crm/maintenance/business-delete/quote/restore", {
        method: "POST",
        body: {
          projectId: safeText(governanceTargets.projectId, ""),
          quoteId: safeText(governanceTargets.quoteId, ""),
          quoteVersion: Number(governanceTargets.quoteVersion || 1),
          actor: "crm-ui",
        }
      });
      setGovernanceFeedback("Restauration devis effectuee.");
      window.dispatchEvent(new CustomEvent("quotes:data-changed", {
        detail: { source: "crm-governance", action: "quote-restored" }
      }));
      await executeQuotePersistenceDiagnostic();
    });
  }

  async function executeBusinessDeleteDp(dryRun) {
    await runGovernanceAction(async () => {
      const payload = await crmApi("/api/crm/maintenance/business-delete/dp", {
        method: "POST",
        body: {
          projectId: safeText(governanceTargets.projectId, ""),
          actor: "crm-ui",
          dryRun: Boolean(dryRun),
        }
      });
      setGovernanceFeedback(Boolean(dryRun)
        ? `Suppression DP simulée: ${payload.dpStateFound ? "etat present" : "etat absent"}.`
        : "Suppression DP appliquee.");
      if (!dryRun) {
        window.dispatchEvent(new CustomEvent("quotes:data-changed", {
          detail: { source: "crm-governance", action: "dp-deleted" }
        }));
      }
    });
  }

  async function executeBusinessDeleteProject(dryRun) {
    await runGovernanceAction(async () => {
      const payload = await crmApi("/api/crm/maintenance/business-delete/project", {
        method: "POST",
        body: {
          projectId: safeText(governanceTargets.projectId, ""),
          actor: "crm-ui",
          dryRun: Boolean(dryRun),
        }
      });
      if (payload.blocked) {
        setGovernanceFeedback("Suppression projet bloquee par la protection fournisseur.", true);
      } else {
        setGovernanceFeedback(Boolean(dryRun) ? "Suppression projet simulée." : "Suppression projet appliquée.");
      }
    });
  }

  async function executeBusinessRestoreProject() {
    await runGovernanceAction(async () => {
      await crmApi("/api/crm/maintenance/business-delete/project/restore", {
        method: "POST",
        body: {
          projectId: safeText(governanceTargets.projectId, ""),
          actor: "crm-ui",
        }
      });
      setGovernanceFeedback("Restauration projet effectuée.");
    });
  }

  async function executeBusinessDeleteClient(dryRun) {
    await runGovernanceAction(async () => {
      const payload = await crmApi("/api/crm/maintenance/business-delete/client", {
        method: "POST",
        body: {
          clientId: safeText(governanceTargets.clientId, ""),
          actor: "crm-ui",
          dryRun: Boolean(dryRun),
        }
      });
      if (payload.blocked) {
        setGovernanceFeedback("Suppression client bloquee par la protection fournisseur.", true);
      } else {
        setGovernanceFeedback(Boolean(dryRun) ? "Suppression client simulée." : "Suppression client appliquée.");
      }
    });
  }

  async function executeBusinessRestoreClient() {
    await runGovernanceAction(async () => {
      await crmApi("/api/crm/maintenance/business-delete/client/restore", {
        method: "POST",
        body: {
          clientId: safeText(governanceTargets.clientId, ""),
          actor: "crm-ui",
        }
      });
      setGovernanceFeedback("Restauration client effectuée.");
    });
  }

  function render() {
    clearElement(pageRoot);

    const payloads = readProjectPayloads(storagePrefix, storageLastKey);
    const dataset = buildCrmDataset(payloads);
    dataset.gmailInsights = { ...gmailInsights };
    if (Array.isArray(dashboardState.clientsRows) && dashboardState.clientsRows.length) {
      dataset.clients = getActiveClients({ clients: dashboardState.clientsRows }).map((row) => ({
        storageKey: row.clientId,
        projectReference: row.clientReference,
        fullName: safeText(row.fullName || `${safeText(row.firstName)} ${safeText(row.lastName)}`.trim(), "Client a identifier"),
        city: safeText(row.city, "-"),
        address: safeText(row.address, "Adresse non renseignee"),
        phone: safeText(row.phone, "-"),
        email: safeText(row.email, "-"),
        status: safeText(row.status, "prospect"),
        panelCount: 0,
        battery: "-"
      }));
    }

    const root = document.createElement("section");
    root.className = "crm-workspace";

    const header = document.createElement("header");
    header.className = "crm-header";
    const subtitle = document.createElement("p");
    subtitle.textContent = "Centre de gestion clients, facturation, fournisseurs, poseurs, banque et assistant IA.";
    header.appendChild(subtitle);
    root.appendChild(header);

    const grid = document.createElement("div");
    grid.className = "crm-module-grid";

    CRM_MODULES.forEach((moduleItem) => {
      let counter = dashboardState.loading ? "Chargement..." : "Aucune donnee disponible";
      let badge = null;
      if (moduleItem.id === "clients") {
        counter = `${Number(dashboardState.stats.clientsTotal || 0)} client(s)`;
      } else if (moduleItem.id === "digital-twin-validation") {
        counter = `Restants: ${Number(validationCenterSummary.ecartsRestantsAValider || 0)} | Bloquants: ${Number(validationCenterSummary.bloquants || 0)} | Conformite: ${Number(validationCenterSummary.pourcentageConformite || 0)}%`;
      } else if (moduleItem.id === "reconciliation") {
        const centerDash = wattuneedCenter?.dashboard || {};
        counter = `A verifier: ${Number(centerDash.toReview || 0)} | Non reconnus: ${Number(centerDash.unrecognized || 0)} | Taux: ${Number(centerDash.recognitionRate || 0)}%`;
      } else if (moduleItem.id === "billing") {
        const billingOverview = dashboardState.stats.billingOverview || null;
        const billingCounts = getFacturationDisplayData(billingOverview).counts;
        if (billingCounts) {
          counter = `Factures: ${Number(billingCounts.invoices || 0)} | Paiements: ${Number(billingCounts.payments || 0)} | A verifier: ${Number(billingCounts.toReview || 0)}`;
        } else {
          const verify = Number(dashboardState.stats.documentsToVerify || 0);
          counter = verify > 0 ? `A verifier: ${verify}` : "Aucune donnee disponible";
        }
      } else if (moduleItem.id === "quotes") {
        const billingOverview = dashboardState.stats.billingOverview || null;
        const billingCounts = getSafeBillingData(billingOverview).counts;
        counter = `Tableau devis: ${Number(billingCounts.quotes || 0)}`;
      } else if (moduleItem.id === "invoices") {
        const billingOverview = dashboardState.stats.billingOverview || null;
        const billingCounts = getSafeBillingData(billingOverview).counts;
        counter = `Tableau factures: ${Number(billingCounts.invoices || 0)}`;
      } else if (moduleItem.id === "bank") {
        counter = dataset.bankAccounts.length > 0 ? "Compte connecte" : "Aucun compte bancaire connecte";
      } else if (moduleItem.id === "settings") {
        counter = `Email: ${statusLabel(emailStatus.status)} | Excel: ${statusLabel(excelStatus.status)}`;
        const tone = emailStatus.status === "CONNECTED" && excelStatus.status === "CONNECTED"
          ? "ok"
          : emailStatus.status === "EXPIRED"
            ? "warn"
            : "neutral";
        badge = createStatusBadge(
          emailStatus.status === "CONNECTED" || excelStatus.status === "CONNECTED" ? "Connectivite partielle" : "Integrations deconnectees",
          tone
        );
      } else if (moduleItem.id === "suppliers") {
        counter = `${Number(dashboardState.stats.suppliersOrders || 0)} commande(s) fournisseur(s)`;
      } else if (moduleItem.id === "assistant") {
        const ready = Number(dashboardState.stats.clientsTotal || 0) > 0 || Number(dashboardState.stats.signedQuotes || 0) > 0;
        counter = ready ? "Donnees disponibles" : "En attente de donnees";
      }

      if (dashboardState.error && moduleItem.id !== "settings") {
        counter = "Erreur de chargement";
        badge = createStatusBadge("Erreur", "error");
      }

      const card = createModuleCard(moduleItem, counter, (moduleId) => {
        activeModule = moduleId;
        render();
      }, badge);
      grid.appendChild(card);
    });

    root.appendChild(grid);

    const content = document.createElement("div");
    content.className = "crm-module-content";
    if (activeModule === "clients") {
      const clientsPageV1 = createCrmClientsPageV1({
        container: content,
        crmApi,
        openStudyQuote,
        openProjectByStorageKey,
        readLocalDataset: () => dataset
      });
      clientsPageV1.mount();
    } else if (activeModule === "digital-twin-validation") {
      renderDigitalTwinValidationCenterV1(
        content,
        {
          loading: validationCenterLoading,
          exportLoading: validationCenterExportLoading,
          error: validationCenterError,
          message: validationCenterMessage,
          summary: validationCenterSummary,
          rows: validationCenterRows,
          availableFilters: validationCenterAvailableFilters,
          query: validationCenterQuery,
          selectedRowIds: validationCenterSelectedRowIds,
          expandedRowIds: validationCenterExpandedRowIds,
          rowForms: validationCenterRowForms,
          batchForm: validationCenterBatchForm,
          historyRows: validationCenterHistoryRows
        },
        {
          reload() {
            loadValidationCenterRows();
            loadValidationCenterHistory({ preserveFeedback: true });
          },
          setQueryField(key, value) {
            validationCenterQuery = { ...validationCenterQuery, [key]: value };
            loadValidationCenterRows();
          },
          toggleSelect(rowId, checked) {
            const id = String(rowId || "");
            if (!id) {
              return;
            }
            if (checked) {
              if (!validationCenterSelectedRowIds.includes(id)) {
                validationCenterSelectedRowIds = [...validationCenterSelectedRowIds, id];
              }
            } else {
              validationCenterSelectedRowIds = validationCenterSelectedRowIds.filter((item) => item !== id);
            }
            render();
          },
          toggleExpanded(rowId) {
            const id = String(rowId || "");
            if (!id) {
              return;
            }
            if (validationCenterExpandedRowIds.includes(id)) {
              validationCenterExpandedRowIds = validationCenterExpandedRowIds.filter((item) => item !== id);
            } else {
              validationCenterExpandedRowIds = [...validationCenterExpandedRowIds, id];
            }
            render();
          },
          setRowFormField(rowId, key, value) {
            const id = String(rowId || "");
            const current = validationCenterRowForms[id] || {};
            validationCenterRowForms[id] = { ...current, [key]: value };
          },
          submitRow(rowId) {
            submitValidationDecision(String(rowId || ""));
          },
          setBatchFormField(key, value) {
            validationCenterBatchForm = { ...validationCenterBatchForm, [key]: value };
          },
          submitBatch() {
            submitValidationBatch();
          },
          quickAction(row, action) {
            const rowId = safeText(row?.rowId, "");
            if (!rowId) {
              return;
            }
            const current = validationCenterRowForms[rowId] || {};
            validationCenterRowForms[rowId] = { ...current, action };
            setValidationCenterFeedback(`Action pre-remplie pour ${rowId}: ${action}.`);
            render();
          },
          exportReport(formatName) {
            exportValidationReport(formatName);
          }
        }
      );
    } else if (activeModule === "reconciliation") {
      renderWattuneedIntegrationV1(
        content,
        {
          loading: wattuneedLoading,
          status: wattuneedStatus,
          preview: wattuneedPreview,
          orders: wattuneedOrders,
          centerRows: Array.isArray(wattuneedCenter?.rows) ? wattuneedCenter.rows : [],
          centerDashboard: wattuneedCenter?.dashboard || {},
          journalRows: Array.isArray(wattuneedJournal?.rows) ? wattuneedJournal.rows : [],
          matchDetailsByRef: wattuneedMatchDetailsByRef,
          orderDetailsByRef: wattuneedOrderDetailsByRef,
          activeOrderDetailRef: wattuneedActiveOrderRef,
          message: wattuneedMessage,
          error: wattuneedError,
          limit: wattuneedLimit
        },
        {
          setLimit(value) {
            wattuneedLimit = Math.max(1, Math.min(50, Number(value || 50)));
            render();
          },
          getDecision(reference) {
            return wattuneedDecisions[reference] || null;
          },
          setDecision(reference, decision) {
            wattuneedDecisions[reference] = decision;
            setWattuneedFeedback(`Decision enregistree pour ${reference}. Cliquez sur \"Executer validations\" pour appliquer.`);
            render();
          },
          async openMatchDetails(reference) {
            const ref = safeText(reference, "");
            if (!ref) {
              return;
            }
            const payload = await runWattuneedAction(
              () => crmApi(`/api/integrations/wattuneed/match-details?supplierOrderReference=${encodeURIComponent(ref)}`),
              "Details de rapprochement charges."
            );
            if (payload) {
              wattuneedMatchDetailsByRef[ref] = payload;
              render();
            }
          },
          async openOrderDetail(reference) {
            const ref = safeText(reference, "");
            if (!ref) return;
            wattuneedActiveOrderRef = ref;
            if (!wattuneedOrderDetailsByRef[ref]) {
              const payload = await runWattuneedAction(
                () => crmApi(`/api/integrations/wattuneed/order-detail?supplierOrderReference=${encodeURIComponent(ref)}`),
                "Fiche commande fournisseur chargee."
              );
              if (payload) {
                wattuneedOrderDetailsByRef[ref] = payload;
              }
            }
            render();
          },
          closeOrderDetail() {
            wattuneedActiveOrderRef = "";
            render();
          },
          async refreshOrderDetail(reference) {
            const ref = safeText(reference, "");
            if (!ref) return;
            const payload = await runWattuneedAction(
              () => crmApi("/api/integrations/wattuneed/order-detail/refresh", {
                method: "POST",
                body: {
                  supplierOrderReference: ref,
                  actorUser: "crm-ui"
                },
                timeoutMs: 180000
              }),
              "Detail Wattuneed actualise."
            );
            if (payload) {
              wattuneedOrderDetailsByRef[ref] = payload;
              wattuneedActiveOrderRef = ref;
              render();
            }
          },
          async refreshCenter() {
            await runWattuneedAction(
              async () => {
                await loadWattuneedReconciliationCenter();
                await loadWattuneedJournal();
                return { ok: true };
              },
              "Centre de rapprochement rafraichi."
            );
          },
          async connect() {
            const payload = await runWattuneedAction(
              () => crmApi("/api/integrations/wattuneed/connect", { method: "POST", timeoutMs: 360000 }),
              "Connexion Wattuneed terminee."
            );
            if (payload) {
              wattuneedStatus = payload;
            }
          },
          async syncPreview() {
            const payload = await runWattuneedAction(
              () =>
                crmApi("/api/integrations/wattuneed/sync", {
                  method: "POST",
                  body: {
                    limit: wattuneedLimit,
                    dryRun: true
                  },
                  timeoutMs: 180000
                }),
              "Apercu de synchronisation genere."
            );
            if (payload) {
              wattuneedPreview = payload;
              wattuneedDecisions = {};
              wattuneedMatchDetailsByRef = {};
              await loadWattuneedReconciliationCenter();
              await loadWattuneedJournal();
              render();
            }
          },
          async importPreview() {
            if (!wattuneedPreview.runId) {
              return;
            }
            const decisions = Object.values(wattuneedDecisions);
            const payload = await runWattuneedAction(
              () =>
                crmApi("/api/integrations/wattuneed/import", {
                  method: "POST",
                  body: {
                    runId: wattuneedPreview.runId,
                    decisions
                  },
                  timeoutMs: 180000
                }),
              "Import Wattuneed termine."
            );
            if (payload) {
              setWattuneedFeedback(
                `Import termine: ${Number(payload.importedOrders || 0)} creee(s), ${Number(payload.updatedOrders || 0)} maj, ${Number(payload.createdClients || 0)} client(s) crees.`
              );
              await loadWattuneedReconciliationCenter();
              await loadWattuneedJournal();
            }
          },
          async disconnect() {
            const payload = await runWattuneedAction(
              () => crmApi("/api/integrations/wattuneed/disconnect", { method: "POST" }),
              "Session Wattuneed deconnectee."
            );
            if (payload) {
              wattuneedStatus = payload;
            }
          }
        }
      );
    } else if (activeModule === "billing") {
      renderBillingModule(content, dataset, dashboardState);
    } else if (activeModule === "quotes") {
      const clientsPageV1 = createCrmClientsPageV1({
        container: content,
        crmApi,
        openStudyQuote,
        openProjectByStorageKey,
        readLocalDataset: () => dataset,
        initialViewMode: "table",
        initialStatusQuickFilter: "signes"
      });
      clientsPageV1.mount();
    } else if (activeModule === "invoices") {
      renderInvoicesModule(content, dashboardState);
    } else if (activeModule === "suppliers") {
      renderWattuneedIntegrationV1(
        content,
        {
          loading: wattuneedLoading,
          status: wattuneedStatus,
          preview: wattuneedPreview,
          orders: wattuneedOrders,
          matchDetailsByRef: wattuneedMatchDetailsByRef,
          orderDetailsByRef: wattuneedOrderDetailsByRef,
          activeOrderDetailRef: wattuneedActiveOrderRef,
          message: wattuneedMessage,
          error: wattuneedError,
          limit: wattuneedLimit
        },
        {
          setLimit(value) {
            wattuneedLimit = Math.max(1, Math.min(50, Number(value || 50)));
            render();
          },
          getDecision(reference) {
            return wattuneedDecisions[reference] || null;
          },
          setDecision(reference, decision) {
            wattuneedDecisions[reference] = decision;
            setWattuneedFeedback(`Decision enregistree pour ${reference}. Cliquez sur \"Importer apres validation\" pour executer la creation de fiche.`);
            render();
          },
          async openMatchDetails(reference) {
            const ref = safeText(reference, "");
            if (!ref) {
              return;
            }
            const payload = await runWattuneedAction(
              () => crmApi(`/api/integrations/wattuneed/match-details?supplierOrderReference=${encodeURIComponent(ref)}`),
              "Details de rapprochement charges."
            );
            if (payload) {
              wattuneedMatchDetailsByRef[ref] = payload;
              render();
            }
          },
          async openOrderDetail(reference) {
            const ref = safeText(reference, "");
            if (!ref) return;
            wattuneedActiveOrderRef = ref;
            if (!wattuneedOrderDetailsByRef[ref]) {
              const payload = await runWattuneedAction(
                () => crmApi(`/api/integrations/wattuneed/order-detail?supplierOrderReference=${encodeURIComponent(ref)}`),
                "Fiche commande fournisseur chargee."
              );
              if (payload) {
                wattuneedOrderDetailsByRef[ref] = payload;
              }
            }
            render();
          },
          closeOrderDetail() {
            wattuneedActiveOrderRef = "";
            render();
          },
          async refreshOrderDetail(reference) {
            const ref = safeText(reference, "");
            if (!ref) return;
            const payload = await runWattuneedAction(
              () => crmApi("/api/integrations/wattuneed/order-detail/refresh", {
                method: "POST",
                body: {
                  supplierOrderReference: ref,
                  actorUser: "crm-ui"
                },
                timeoutMs: 180000
              }),
              "Detail Wattuneed actualise."
            );
            if (payload) {
              wattuneedOrderDetailsByRef[ref] = payload;
              wattuneedActiveOrderRef = ref;
              render();
            }
          },
          setGlobalDecision(action) {
            setWattuneedGlobalDecision(action);
          },
          resetPreview() {
            resetWattuneedPreview();
          },
          async connect() {
            const payload = await runWattuneedAction(
              () => crmApi("/api/integrations/wattuneed/connect", { method: "POST", timeoutMs: 360000 }),
              "Connexion Wattuneed terminee."
            );
            if (payload) {
              wattuneedStatus = payload;
            }
          },
          async syncPreview() {
            const payload = await runWattuneedAction(
              () =>
                crmApi("/api/integrations/wattuneed/sync", {
                  method: "POST",
                  body: {
                    limit: wattuneedLimit,
                    dryRun: true
                  },
                  timeoutMs: 180000
                }),
              "Apercu de synchronisation genere."
            );
            if (payload) {
              wattuneedPreview = payload;
              wattuneedDecisions = {};
              wattuneedMatchDetailsByRef = {};
              render();
            }
          },
          async importPreview() {
            if (!wattuneedPreview.runId) {
              return;
            }
            const decisions = Object.values(wattuneedDecisions);
            const payload = await runWattuneedAction(
              () =>
                crmApi("/api/integrations/wattuneed/import", {
                  method: "POST",
                  body: {
                    runId: wattuneedPreview.runId,
                    decisions
                  },
                  timeoutMs: 180000
                }),
              "Import Wattuneed termine."
            );
            if (payload) {
              setWattuneedFeedback(
                `Import termine: ${Number(payload.importedOrders || 0)} creee(s), ${Number(payload.updatedOrders || 0)} maj, ${Number(payload.createdClients || 0)} fiche(s) client creee(s).`
              );
            }
          },
          async disconnect() {
            const payload = await runWattuneedAction(
              () => crmApi("/api/integrations/wattuneed/disconnect", { method: "POST" }),
              "Session Wattuneed deconnectee."
            );
            if (payload) {
              wattuneedStatus = payload;
            }
          }
        }
      );
    } else if (activeModule === "installers") {
      renderSimplePlaceholderModule(content, "Poseurs", "Gestion des equipes de pose et planning chantier.");
    } else if (activeModule === "bank") {
      renderSimplePlaceholderModule(content, "Banque", "Aucun compte bancaire connecte. Configurez un connecteur bancaire compatible DSP2.");
    } else if (activeModule === "assistant") {
      renderAssistantModule(content, dataset, {
        openStudyQuote() {
          openStudyQuote();
        }
      });
    } else if (activeModule === "settings") {
      renderEmailSettingsModule(content, {
        ...emailStatus,
        loading: emailLoading,
        message: emailFeedback,
        error: emailError
      }, {
        ...excelStatus,
        loading: excelLoading,
        message: excelFeedback,
        error: excelError,
        top: excelTop,
        files: excelFiles,
        sources: excelSources,
        sourceForms: excelSourceForms,
        previews: excelPreviews,
        history: excelHistory
        ,maintenanceLoading,
        maintenanceMessage,
        maintenanceError,
        maintenanceReport,
        maintenanceHistory,
        dataGovernanceLoading,
        dataGovernanceMessage,
        dataGovernanceError,
        dataGovernanceInventory,
        dataGovernanceBackup,
        dataGovernanceDryRun,
        dataGovernanceExecute,
        quoteDiagnostic,
        governanceTargets,
      }, {
        connect() {
          connectEmail();
        },
        sync() {
          runEmailAction("sync", () => crmApi("/api/crm/email/sync", { method: "POST" }));
        },
        refreshToken() {
          runEmailAction("refresh", () => crmApi("/api/crm/email/refresh", { method: "POST" }));
        },
        showGmailLogs() {
          const docs = Array.isArray(gmailInsights.recent_documents) ? gmailInsights.recent_documents.slice(0, 10) : [];
          if (!docs.length) {
            setEmailFeedback("Aucun journal Gmail recent disponible.");
            render();
            return;
          }
          const lines = docs
            .map((doc) => `${safeText(doc.filename, "document")} | ${doc.matched ? "lie" : "a verifier"} | ${formatDateTimeFr(doc.imported_at)}`)
            .join(" | ");
          setEmailFeedback(`Journaux Gmail: ${lines}`);
          render();
        },
        disconnect() {
          runEmailAction("disconnect", () => crmApi("/api/crm/email/disconnect", { method: "POST" }));
        },
        excelConnect() {
          connectExcel();
        },
        excelSyncBoth() {
          runExcelAction("sync-both", () =>
            crmApi("/api/crm/excel/sources/sync-both", {
              method: "POST",
              body: {
                top: excelTop,
                hasHeader: true,
                allowConflictOverwrite: false
              },
              timeoutMs: 180000
            })
          );
        },
        excelDisconnect() {
          runExcelAction("disconnect", () => crmApi("/api/crm/excel/disconnect", { method: "POST" }));
        },
        openSourceConfig(sourceKey) {
          openSourceConfig(sourceKey);
        },
        pickSourceFile(sourceKey, itemId) {
          const file = excelFiles.find((entry) => entry.itemId === itemId) || null;
          const current = excelSourceForms[sourceKey] || {};
          excelSourceForms[sourceKey] = {
            ...current,
            itemId: safeText(itemId, ""),
            driveId: safeText(file?.driveId, ""),
            workbookName: safeText(file?.name, ""),
            tableName: "",
            worksheetName: "",
            tables: [],
            worksheets: [],
            headers: []
          };
          loadSourceMetadata(sourceKey).then(() => render());
          render();
        },
        pickSourceWorksheet(sourceKey, worksheetName) {
          const current = excelSourceForms[sourceKey] || {};
          excelSourceForms[sourceKey] = { ...current, worksheetName: safeText(worksheetName, "") };
          render();
        },
        pickSourceTable(sourceKey, tableName) {
          const current = excelSourceForms[sourceKey] || {};
          const table = (current.tables || []).find((entry) => entry.name === tableName) || null;
          excelSourceForms[sourceKey] = {
            ...current,
            tableName: safeText(tableName, ""),
            worksheetName: safeText(table?.worksheetName, current.worksheetName || ""),
            headers: Array.isArray(table?.headers) ? table.headers : []
          };
          render();
        },
        setSourceMappingText(sourceKey, mappingText) {
          const current = excelSourceForms[sourceKey] || {};
          excelSourceForms[sourceKey] = { ...current, columnMappingText: String(mappingText || "{}").trim() || "{}" };
        },
        async saveSource(sourceKey) {
          try {
            excelLoading = true;
            setExcelFeedback("");
            render();
            const form = excelSourceForms[sourceKey] || {};
            const mapping = parseMappingText(form.columnMappingText || "{}");
            await crmApi(`/api/crm/excel/sources/${sourceKey}`, {
              method: "PUT",
              body: {
                label: sourceKey === "SOURCE_1" ? "SOURCE EXCEL 1" : "SOURCE EXCEL 2",
                driveId: form.driveId || null,
                itemId: form.itemId || null,
                workbookName: form.workbookName || null,
                worksheetName: form.worksheetName || null,
                tableName: form.tableName || null,
                enabled: true,
                columnMapping: mapping
              }
            });
            setExcelFeedback(`${sourceKey}: configuration enregistree.`);
            await loadExcelStatus({ preserveFeedback: true });
          } catch (error) {
            setExcelFeedback(error instanceof Error ? error.message : "Erreur enregistrement source.", true);
          } finally {
            excelLoading = false;
            render();
          }
        },
        previewSource(sourceKey) {
          previewSource(sourceKey);
        },
        syncSource(sourceKey) {
          syncSource(sourceKey);
        },
        runClassificationRepair(dryRun) {
          runClassificationRepair(dryRun);
        },
        setGovernanceTarget(key, value) {
          governanceTargets = {
            ...governanceTargets,
            [key]: value,
          };
          render();
        },
        runQuoteDiagnostic() {
          executeQuotePersistenceDiagnostic();
        },
        runDataInventory() {
          executeDataInventory();
        },
        runDataBackup() {
          executeDataBackup();
        },
        runPurgeDryRun() {
          executePurgeDryRun();
        },
        runPurgeExecute() {
          executePurgeExecute();
        },
        runDeleteQuote(dryRun) {
          executeBusinessDeleteQuote(dryRun);
        },
        runRestoreQuote() {
          executeBusinessRestoreQuote();
        },
        runDeleteDp(dryRun) {
          executeBusinessDeleteDp(dryRun);
        },
        runDeleteProject(dryRun) {
          executeBusinessDeleteProject(dryRun);
        },
        runRestoreProject() {
          executeBusinessRestoreProject();
        },
        runDeleteClient(dryRun) {
          executeBusinessDeleteClient(dryRun);
        },
        runRestoreClient() {
          executeBusinessRestoreClient();
        }
      });
    }

    root.appendChild(content);

    if (activeModule !== "dashboard") {
      const backBar = document.createElement("div");
      backBar.className = "crm-bottom-actions";
      const backDashboard = document.createElement("button");
      backDashboard.type = "button";
      backDashboard.className = "secondary-action";
      backDashboard.textContent = "Retour au tableau de bord CRM";
      backDashboard.addEventListener("click", () => {
        activeModule = "dashboard";
        render();
      });
      backBar.appendChild(backDashboard);
      root.appendChild(backBar);
    }

    pageRoot.appendChild(root);
  }

  return {
    mount() {
      render();
      loadEmailStatus();
      loadGmailInsights();
      loadExcelStatus();
      loadValidationCenterRows();
      loadValidationCenterHistory();
      loadDashboardStats();
      loadWattuneedStatus();
      loadWattuneedOrders();
      loadWattuneedReconciliationCenter();
      loadWattuneedJournal();
      loadMaintenanceHistory();
    },
    refresh() {
      render();
      loadEmailStatus();
      loadGmailInsights();
      loadExcelStatus();
      loadValidationCenterRows();
      loadValidationCenterHistory();
      loadDashboardStats();
      loadWattuneedStatus();
      loadWattuneedOrders();
      loadWattuneedReconciliationCenter();
      loadWattuneedJournal();
      loadMaintenanceHistory();
    },
    openModule(moduleId) {
      if (CRM_MODULES.some((item) => item.id === moduleId)) {
        activeModule = moduleId;
      }
      render();
    }
  };
}
