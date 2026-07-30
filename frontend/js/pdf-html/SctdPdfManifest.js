import { getSctdPdfModuleRegistry, normalizeSctdPdfModuleRegistry } from "./SctdPdfModuleRegistry.js";

const DEFAULT_TITLE = "Étude photovoltaïque personnalisée";

export function getDefaultSctdPdfManifest() {
  const pages = getSctdPdfModuleRegistry().filter((item) => item.enabled !== false);
  return {
    documentTitle: DEFAULT_TITLE,
    modules: pages.map((item) => item.id)
  };
}

export function buildSctdPdfManifestFromRegistry(registry = [], title = DEFAULT_TITLE) {
  return {
    documentTitle: title,
    modules: normalizeSctdPdfModuleRegistry(registry)
      .filter((item) => item.enabled !== false)
      .map((item) => item.id)
  };
}