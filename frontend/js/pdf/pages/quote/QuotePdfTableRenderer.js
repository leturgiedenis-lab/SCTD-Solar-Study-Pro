export const QuotePdfTableRenderer = {
  id: "quote-table-renderer",
  hasValidRows(quotation = {}) {
    return Array.isArray(quotation.items) && quotation.items.length > 0;
  }
};
