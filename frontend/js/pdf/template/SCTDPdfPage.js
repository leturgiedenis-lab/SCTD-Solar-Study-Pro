export function createSctdPdfPage(config = {}) {
  return {
    id: String(config.id || "page"),
    title: String(config.title || ""),
    orientation: config.orientation === "landscape" ? "landscape" : "portrait",
    minHeight: Number(config.minHeight || 0),
    forceNewPage: config.forceNewPage !== false,
    includeHeader: config.includeHeader !== false,
    includeFooter: config.includeFooter !== false,
    render: typeof config.render === "function" ? config.render : async () => {}
  };
}
