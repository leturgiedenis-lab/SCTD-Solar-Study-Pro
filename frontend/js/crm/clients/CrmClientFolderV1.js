import { formatCurrencyCrmV1 } from "./CrmClientExportV1.js";
import { renderCrmClientOrdersV1 } from "./CrmClientOrdersV1.js";
import { renderCrmClientDocumentsV1 } from "./CrmClientDocumentsV1.js";
import { renderCrmClientEquipmentV1 } from "./CrmClientEquipmentV1.js";
import { renderCrmClientInstallerDossierV2 } from "./CrmClientInstallerDossierV2.js";

const TABS = [
  "Vue d'ensemble",
  "Coordonnees",
  "Projets",
  "Devis",
  "Commandes fournisseur",
  "Materiel",
  "Facturation",
  "Documents",
  "Dossier poseur",
  "Notes et historique"
];

function clearElement(element) {
  while (element.firstChild) {
    element.removeChild(element.firstChild);
  }
}

export function renderCrmClientFolderV1(container, folder, actions) {
  const wrapper = document.createElement("section");
  wrapper.className = "crm-client-folder-v1";

  const header = document.createElement("header");
  header.className = "crm-client-folder-header-v1";
  header.innerHTML = `<h3>DOSSIER CLIENT</h3><p>${folder?.header?.fullName || "-"} | ${folder?.header?.company || "-"}</p><p>${folder?.header?.address || "-"}</p><p>Tel: ${folder?.header?.phone || "-"} | Email: ${folder?.header?.email || "-"}</p><p>Statut: ${folder?.header?.status || "-"} | Ref: ${folder?.clientReference || "-"} | Responsable: ${folder?.header?.responsible || "-"}</p>`;
  wrapper.appendChild(header);

  const tabs = document.createElement("div");
  tabs.className = "crm-client-folder-tabs-v1";
  const content = document.createElement("div");
  content.className = "crm-client-folder-content-v1";
  let activeTab = "Vue d'ensemble";

  const renderTab = () => {
    clearElement(content);

    if (activeTab === "Vue d'ensemble") {
      const cards = document.createElement("div");
      cards.className = "crm-client-overview-cards-v1";
      [
        ["Montant devis TTC", formatCurrencyCrmV1(folder?.overview?.quotationTtc || 0)],
        ["TVA totale", formatCurrencyCrmV1(folder?.overview?.quotationVat || 0)],
        ["Montant fournisseur Wattuneed", formatCurrencyCrmV1(folder?.overview?.supplierTtc || 0)],
        ["Marge estimee HT", formatCurrencyCrmV1(folder?.overview?.marginHt || 0)],
        ["Nombre de commandes", Number(folder?.overview?.orderCount || 0)],
        ["Nombre de documents", Number(folder?.overview?.documentCount || 0)],
        ["Statut du projet", folder?.overview?.projectStatus || "-"],
        ["Prochaine action", folder?.overview?.nextAction || "-"]
      ].forEach(([label, value]) => {
        const card = document.createElement("article");
        card.className = "crm-client-overview-card-v1";
        card.innerHTML = `<h4>${label}</h4><p>${value}</p>`;
        cards.appendChild(card);
      });
      content.appendChild(cards);

      const anomalies = document.createElement("div");
      anomalies.className = "crm-client-anomalies-v1";
      anomalies.innerHTML = "<h4>Anomalies de coherence</h4>";
      const list = document.createElement("ul");
      (folder?.anomalies || []).forEach((item) => {
        const li = document.createElement("li");
        li.textContent = item;
        list.appendChild(li);
      });
      if (!list.children.length) {
        const li = document.createElement("li");
        li.textContent = "Aucune anomalie detectee.";
        list.appendChild(li);
      }
      anomalies.appendChild(list);
      content.appendChild(anomalies);
    }

    if (activeTab === "Commandes fournisseur") {
      renderCrmClientOrdersV1(content, folder?.supplierOrders || []);
    }

    if (activeTab === "Materiel") {
      renderCrmClientEquipmentV1(content, folder?.equipment || [], {
        fullName: folder?.header?.fullName || "",
        clientReference: folder?.clientReference || ""
      });
    }

    if (activeTab === "Documents") {
      renderCrmClientDocumentsV1(content, folder?.documents || []);
    }

    if (activeTab === "Dossier poseur") {
      const installerState = actions.getInstallerState ? actions.getInstallerState() : { dossier: null, history: [], message: "", error: false };
      renderCrmClientInstallerDossierV2(content, folder, installerState, {
        generate() {
          actions.generateInstallerDossier?.();
        },
        exportDossier(format) {
          actions.exportInstallerDossier?.(format);
        },
        updateChecklist(checklist) {
          actions.updateInstallerChecklist?.(checklist);
        },
        queueOffline() {
          actions.queueInstallerOffline?.();
        },
        syncOffline() {
          actions.syncInstallerOffline?.();
        }
      });
    }

    if (activeTab === "Notes et historique") {
      const section = document.createElement("section");
      section.className = "crm-client-folder-panel-v1";
      section.innerHTML = "<h4>Historique</h4>";
      const ul = document.createElement("ul");
      (folder?.history || []).forEach((line) => {
        const li = document.createElement("li");
        li.textContent = `${line.date || "-"} | ${line.label || "-"}`;
        ul.appendChild(li);
      });
      section.appendChild(ul);
      content.appendChild(section);
    }

    if (!["Vue d'ensemble", "Commandes fournisseur", "Materiel", "Documents", "Notes et historique", "Dossier poseur"].includes(activeTab)) {
      const p = document.createElement("p");
      p.className = "crm-empty-state";
      p.textContent = "Section disponible dans la prochaine iteration.";
      content.appendChild(p);
    }
  };

  TABS.forEach((tabName) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = tabName === activeTab ? "primary-action" : "secondary-action";
    button.textContent = tabName;
    button.addEventListener("click", () => {
      activeTab = tabName;
      renderTab();
      Array.from(tabs.querySelectorAll("button")).forEach((btn) => {
        btn.className = btn.textContent === activeTab ? "primary-action" : "secondary-action";
      });
    });
    tabs.appendChild(button);
  });

  wrapper.appendChild(tabs);
  wrapper.appendChild(content);

  const backBtn = document.createElement("button");
  backBtn.type = "button";
  backBtn.className = "secondary-action";
  backBtn.textContent = "Retour tableau clients";
  backBtn.addEventListener("click", () => actions.closeFolder());
  wrapper.appendChild(backBtn);

  renderTab();
  container.appendChild(wrapper);
}
