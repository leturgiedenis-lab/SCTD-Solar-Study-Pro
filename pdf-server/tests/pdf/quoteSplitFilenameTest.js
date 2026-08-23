import assert from "node:assert/strict";
import { buildDownloadName } from "../../server/pdf/routes/pdfRoutes.js";

const data = {
  document: { reference: "SCTD-1234", generatedAt: "2026-08-20T08:00:00Z" },
  quote: { date: "2026-08-20" },
  client: { firstName: "Jean", lastName: "Dupont" }
};

assert.equal(buildDownloadName("quote-solar", data), "DEVIS-PV-SCTD_1234-20260820.pdf");
assert.equal(buildDownloadName("quote-battery", data), "DEVIS-BATTERIE-SCTD_1234-20260820.pdf");
console.log("quote split filenames ok");
