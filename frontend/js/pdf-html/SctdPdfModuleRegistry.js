export const SCTD_PDF_MODULE_REGISTRY = Object.freeze([
  { id: "cover", label: "Couverture SCTD", enabled: true, order: 5 },
  { id: "company", label: "Présentation société", enabled: true, order: 10 },
  { id: "summary", label: "Synthèse projet", enabled: true, order: 20 },
  { id: "layout", label: "Calepinage", enabled: true, order: 30 },
  { id: "production", label: "Production", enabled: true, order: 40 },
  { id: "consumption", label: "Consommation & autoconsommation", enabled: true, order: 42 },
  { id: "electricalDiagram", label: "Schéma unifilaire", enabled: true, order: 45 },
  { id: "equipment", label: "Matériels", enabled: true, order: 50 },
  { id: "finance", label: "Analyse financière", enabled: true, order: 60 },
  { id: "quote", label: "Devis complet", enabled: true, order: 70 },
  { id: "storageQuote", label: "Devis batterie", enabled: true, order: 72 },
  { id: "annexes", label: "Annexes", enabled: true, order: 80 }
]);

export function getSctdPdfModuleRegistry() {
  return SCTD_PDF_MODULE_REGISTRY.map((item) => ({ ...item }));
}

export function normalizeSctdPdfModuleRegistry(registry = []) {
  const defaults = new Map(getSctdPdfModuleRegistry().map((item) => [item.id, item]));
  const merged = [];
  (Array.isArray(registry) ? registry : []).forEach((customItem) => {
    const base = defaults.get(customItem.id);
    if (!base) {
      return;
    }
    defaults.delete(customItem.id);
    merged.push({ ...base, ...customItem, enabled: customItem.enabled !== false });
  });
  defaults.forEach((item) => merged.push(item));
  return merged.sort((left, right) => Number(left.order || 0) - Number(right.order || 0));
}