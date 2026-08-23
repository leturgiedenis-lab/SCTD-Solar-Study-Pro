import { getSctdPdfModuleRegistry, normalizeSctdPdfModuleRegistry } from "./SctdPdfModuleRegistry.js?cb=20260820-storage-quote-v1";

const DEFAULT_TITLE = "Étude photovoltaïque personnalisée";

function normalizeOrderedModules(modules = []) {
  const seen = new Set();
  const unique = [];
  (Array.isArray(modules) ? modules : []).forEach((moduleId) => {
    const id = String(moduleId || "").trim();
    if (!id || seen.has(id)) {
      return;
    }
    seen.add(id);
    unique.push(id);
  });

  if (unique.includes("cover")) {
    return ["cover", ...unique.filter((id) => id !== "cover")];
  }
  return unique;
}

export function getDefaultSctdPdfManifest() {
  const pages = getSctdPdfModuleRegistry().filter((item) => item.enabled !== false);
  return {
    documentTitle: DEFAULT_TITLE,
    modules: normalizeOrderedModules(pages.map((item) => item.id))
  };
}

export function buildSctdPdfManifestFromRegistry(registry = [], title = DEFAULT_TITLE) {
  const modules = normalizeSctdPdfModuleRegistry(registry)
    .filter((item) => item.enabled !== false)
    .map((item) => item.id);
  return {
    documentTitle: title,
    modules: normalizeOrderedModules(modules)
  };
}