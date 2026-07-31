import {
  askDigitalTwinWhyV1,
  fetchDigitalTwinV1,
  fetchEquipmentDetailsV1,
  patchDigitalTwinOverridesV1
} from "./SingleLineTwinApiV1.js";

function createElement(tag, className, text) {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text != null) {
    node.textContent = String(text);
  }
  return node;
}

function formatLink(label, payload) {
  if (!payload || typeof payload !== "object") {
    return `${label}: -`;
  }
  return `${label}: ${JSON.stringify(payload)}`;
}

export function createSingleLineTwinViewerV1(options = {}) {
  const projectId = String(options.projectId || "").trim();
  if (!projectId) {
    throw new Error("ProjectId manquant pour ouvrir le digital twin.");
  }

  const root = createElement("div", "sld2-overlay");
  const panel = createElement("section", "sld2-panel");
  const header = createElement("header", "sld2-header");
  header.appendChild(createElement("h2", "", "Digital Twin Electrique V1"));

  const actions = createElement("div", "sld2-actions");
  const rebuildButton = createElement("button", "secondary-action", "Reconstruire");
  const closeButton = createElement("button", "secondary-action", "Fermer");
  actions.appendChild(rebuildButton);
  actions.appendChild(closeButton);
  header.appendChild(actions);

  const body = createElement("div", "sld2-body");
  const canvas = createElement("section", "sld2-canvas");
  const sidebar = createElement("aside", "sld2-sidebar");
  const status = createElement("p", "sld2-status", "Chargement...");
  const list = createElement("ul", "sld2-equipment-list");
  const details = createElement("div", "sld2-details", "Sélectionnez un équipement.");

  const aiSection = createElement("div", "sld2-ai");
  const aiInput = document.createElement("input");
  aiInput.type = "text";
  aiInput.placeholder = "Pourquoi cette protection ?";
  const aiButton = createElement("button", "secondary-action", "Demander IA");
  const aiAnswer = createElement("div", "sld2-ai-answer", "");
  aiSection.appendChild(aiInput);
  aiSection.appendChild(aiButton);
  aiSection.appendChild(aiAnswer);

  const overrideButton = createElement("button", "secondary-action", "Sauver override manuel");

  sidebar.appendChild(status);
  sidebar.appendChild(list);
  sidebar.appendChild(details);
  sidebar.appendChild(aiSection);
  sidebar.appendChild(overrideButton);

  body.appendChild(canvas);
  body.appendChild(sidebar);
  panel.appendChild(header);
  panel.appendChild(body);
  root.appendChild(panel);

  let activeTwin = null;
  let selectedEquipmentId = null;

  function mountSvg(svgMarkup) {
    canvas.innerHTML = svgMarkup || "<p>Aucun schéma généré.</p>";
    const nodes = canvas.querySelectorAll("[data-equipment-id]");
    nodes.forEach((node) => {
      node.addEventListener("click", () => {
        const equipmentId = node.getAttribute("data-equipment-id");
        if (equipmentId) {
          void showEquipment(equipmentId);
        }
      });
    });
  }

  function renderList() {
    list.innerHTML = "";
    const nodes = activeTwin?.graph?.nodes || [];
    nodes.forEach((node) => {
      const item = createElement("li", "");
      const button = createElement("button", "secondary-action", `${node.category} - ${node.model || node.reference || node.sku || node.uuid.slice(0, 8)}`);
      button.addEventListener("click", () => {
        void showEquipment(node.uuid);
      });
      item.appendChild(button);
      list.appendChild(item);
    });
  }

  async function showEquipment(equipmentId) {
    selectedEquipmentId = equipmentId;
    const payload = await fetchEquipmentDetailsV1(projectId, equipmentId);
    const equipment = payload?.equipment || {};
    const links = payload?.links || {};
    details.innerHTML = "";
    details.appendChild(createElement("h3", "", `${equipment.category || "equipement"} - ${equipment.model || equipment.reference || "-"}`));
    details.appendChild(createElement("p", "", `SKU: ${equipment.sku || "-"}`));
    details.appendChild(createElement("p", "", `Marque: ${equipment.brand || "-"}`));
    details.appendChild(createElement("p", "", formatLink("Devis", links.quote)));
    details.appendChild(createElement("p", "", formatLink("Wattuneed", links.wattuneed)));
    details.appendChild(createElement("p", "", formatLink("Dossier poseur", links.installer)));
  }

  async function reload(rebuild) {
    status.textContent = rebuild ? "Reconstruction..." : "Chargement...";
    activeTwin = await fetchDigitalTwinV1(projectId, { rebuild });
    status.textContent = `Version twin: ${activeTwin.digitalTwinVersion} | Valid: ${activeTwin.validation?.valid ? "Oui" : "Non"}`;
    mountSvg(activeTwin.svg);
    renderList();
  }

  rebuildButton.addEventListener("click", () => {
    void reload(true);
  });

  aiButton.addEventListener("click", async () => {
    if (!selectedEquipmentId) {
      aiAnswer.textContent = "Sélectionnez un équipement avant la question IA.";
      return;
    }
    const question = String(aiInput.value || "Pourquoi cet équipement ?").trim();
    const reply = await askDigitalTwinWhyV1(projectId, selectedEquipmentId, question);
    aiAnswer.textContent = `${reply.answer}\n${(reply.reasoning || []).join(" | ")}`;
  });

  overrideButton.addEventListener("click", async () => {
    if (!selectedEquipmentId) {
      return;
    }
    await patchDigitalTwinOverridesV1(projectId, {
      [selectedEquipmentId]: {
        reviewed: true,
        at: new Date().toISOString()
      }
    });
    status.textContent = `${status.textContent} | Override enregistré`;
  });

  closeButton.addEventListener("click", () => {
    root.remove();
  });

  return {
    async open() {
      document.body.appendChild(root);
      await reload(false);
    }
  };
}
