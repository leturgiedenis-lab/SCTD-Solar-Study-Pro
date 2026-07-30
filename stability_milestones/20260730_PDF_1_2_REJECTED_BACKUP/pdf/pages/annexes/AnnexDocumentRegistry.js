const DEFAULT_ANNEX_DOCUMENT_REGISTRY = Object.freeze([
  {
    id: "annex-panel-datasheet",
    label: "Fiche technique panneau",
    type: "pdf",
    source: "",
    enabled: false,
    order: 10,
    clientSpecific: false,
    projectSpecific: true
  },
  {
    id: "annex-inverter-datasheet",
    label: "Fiche technique onduleur",
    type: "pdf",
    source: "",
    enabled: false,
    order: 20,
    clientSpecific: false,
    projectSpecific: true
  },
  {
    id: "annex-battery-datasheet",
    label: "Fiche technique batterie",
    type: "pdf",
    source: "",
    enabled: false,
    order: 30,
    clientSpecific: false,
    projectSpecific: true
  },
  {
    id: "annex-cgv",
    label: "Conditions generales de vente",
    type: "generated",
    source: "",
    enabled: false,
    order: 40,
    clientSpecific: true,
    projectSpecific: true
  }
]);

export function getDefaultAnnexDocumentRegistry() {
  return DEFAULT_ANNEX_DOCUMENT_REGISTRY.map((item) => ({ ...item }));
}

export function sortAnnexRegistry(registry = []) {
  return [...registry].sort((a, b) => Number(a.order || 0) - Number(b.order || 0));
}
