import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPdfQuotationDataV1 } from '../PdfReportDataV1.js';

test('buildPdfQuotationDataV1 keeps notice lines such as ATTENTION and IMPORTANT', () => {
  const quote = {
    reference: 'DEV-001',
    date: '2026-08-12',
    validityDate: '2026-09-11',
    totals: { totalHt: 0, totalVat: 0, totalTtc: 0, netPayableTtc: 0 },
    items: [
      { designation: 'Panneaux', quantity: 2, unit: 'u', unitPriceHt: 100, vatRate: 5.5, notice: false },
      { designation: 'ATTENTION — augmentation matières premières', quantity: 0, unit: 'u', unitPriceHt: 0, vatRate: 5.5, notice: true },
      { designation: 'IMPORTANT — installation évolutive vers le stockage', quantity: 0, unit: 'u', unitPriceHt: 0, vatRate: 5.5, notice: true }
    ]
  };

  const result = buildPdfQuotationDataV1({ quote });

  assert.equal(result.items.length, 3);
  assert.equal(result.items[1].designation, 'ATTENTION — augmentation matières premières');
  assert.equal(result.items[2].designation, 'IMPORTANT — installation évolutive vers le stockage');
});
