import { getDefaultAnnexDocumentRegistry } from "./AnnexDocumentRegistry.js";

export function getAnnexesPdfPageData(reportData = {}, overrides = {}) {
  const baseRegistry = getDefaultAnnexDocumentRegistry();
  const customRegistry = Array.isArray(overrides.registry) ? overrides.registry : [];
  return {
    annexes: reportData.terms?.annexes || [],
    registry: customRegistry.length > 0 ? customRegistry : baseRegistry
  };
}
