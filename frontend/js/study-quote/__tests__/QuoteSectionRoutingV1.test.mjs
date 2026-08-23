import test from "node:test";
import assert from "node:assert/strict";

import {
  appendBatteryQuoteLineV1,
  buildIndependentBatteryQuoteV1,
  buildIndependentQuoteSetV1,
  buildMainPhotovoltaicQuoteV1,
  getBatteryQuoteNumber,
  getQuoteLineSectionV1,
  isBatteryQuoteLineV1,
  QUOTE_SECTION_V1
} from "../QuoteSectionRoutingV1.js";

const pvLine = {
  lineId: "pv-1",
  designation: "Panneau photovoltaïque",
  quantity: 10,
  unitPriceHt: 100,
  vatRate: 5.5,
  quoteSection: "MAIN"
};

const batteryLine = {
  lineId: "bat-1",
  designation: "DeLong LVM15",
  quantity: 1,
  unitPriceHt: 5200,
  vatRate: 20,
  productFamily: "battery",
  catalogProductMeta: {
    family: "BATTERIE",
    quoteSection: "BATTERY",
    independentOption: true
  }
};

test("Produit BATTERIE -> jamais dans devis photovoltaïque", () => {
  const mainQuote = buildMainPhotovoltaicQuoteV1({ reference: "DEV-1", items: [pvLine, batteryLine] });

  assert.deepEqual(mainQuote.items.map((item) => item.lineId), ["pv-1"]);
  assert.equal(mainQuote.items.some((item) => isBatteryQuoteLineV1(item)), false);
});

test("Produit BATTERIE -> devis stockage", () => {
  const batteryQuote = buildIndependentBatteryQuoteV1({ reference: "DEV-1", items: [pvLine, batteryLine] });

  assert.ok(batteryQuote);
  assert.equal(batteryQuote.reference, "DEV-1-B");
  assert.equal(batteryQuote.quoteNumber, "DEV-1-B");
  assert.equal(batteryQuote.title, "DEVIS N°2 — OPTION INDÉPENDANTE DE STOCKAGE D'ÉNERGIE");
  assert.deepEqual(batteryQuote.items.map((item) => item.lineId), ["bat-1"]);
});

test("getBatteryQuoteNumber -> suffixe -B idempotent", () => {
  assert.equal(getBatteryQuoteNumber("SCTD-2618"), "SCTD-2618-B");
  assert.equal(getBatteryQuoteNumber("SCTD-2618-B"), "SCTD-2618-B");
  assert.equal(getBatteryQuoteNumber(""), "");
  assert.equal(getBatteryQuoteNumber(null), "");
});

test("TVA batterie -> 20 %", () => {
  const batteryQuote = buildIndependentBatteryQuoteV1({ reference: "DEV-1", items: [batteryLine] });

  assert.equal(getQuoteLineSectionV1(batteryQuote.items[0]), QUOTE_SECTION_V1.BATTERY);
  assert.equal(batteryQuote.items[0].vatRate, 20);
  assert.equal(batteryQuote.totals.totalVat, 1040);
});

test("Aucune batterie sélectionnée -> aucun devis stockage", () => {
  const quoteSet = buildIndependentQuoteSetV1({ reference: "DEV-1", items: [pvLine] });

  assert.equal(quoteSet.hasBatteryQuote, false);
  assert.equal(quoteSet.batteryQuote, null);
});

test("Batterie sélectionnée -> deux devis indépendants", () => {
  const quoteSet = buildIndependentQuoteSetV1({ reference: "DEV-1", items: [pvLine, batteryLine] });

  assert.equal(quoteSet.hasBatteryQuote, true);
  assert.notEqual(quoteSet.mainQuote.reference, quoteSet.batteryQuote.reference);
  assert.notDeepEqual(quoteSet.mainQuote.items, quoteSet.batteryQuote.items);
  assert.equal(quoteSet.mainQuote.totals.totalTtc, 1055);
  assert.equal(quoteSet.batteryQuote.totals.totalTtc, 6240);
});

test("Ajout coffret BATTERY -> visible dans devis 2 uniquement", () => {
  const quote = appendBatteryQuoteLineV1({ reference: "DEV-1", items: [pvLine] }, {
    lineId: "bat-box-1",
    designation: "Coffret batterie",
    quantity: 1,
    unitPriceHt: 200,
    vatRate: 5.5
  });
  const quoteSet = buildIndependentQuoteSetV1(quote);

  assert.deepEqual(quoteSet.mainQuote.items.map((item) => item.lineId), ["pv-1"]);
  assert.deepEqual(quoteSet.batteryQuote.items.map((item) => item.lineId), ["bat-box-1"]);
  assert.equal(quoteSet.batteryQuote.items[0].vatRate, 20);
});

test("Ajout pose BATTERY -> visible dans devis 2 uniquement", () => {
  const quote = appendBatteryQuoteLineV1({ reference: "DEV-1", items: [pvLine] }, {
    lineId: "bat-pose-1",
    designation: "Forfait pose batterie",
    quantity: 1,
    unitPriceHt: 300
  });
  const quoteSet = buildIndependentQuoteSetV1(quote);

  assert.equal(quoteSet.mainQuote.items.some((item) => item.lineId === "bat-pose-1"), false);
  assert.equal(quoteSet.batteryQuote.items.some((item) => item.lineId === "bat-pose-1"), true);
});

test("Ajout ligne libre -> TVA 20 %", () => {
  const quote = appendBatteryQuoteLineV1({ reference: "DEV-1", items: [] }, {
    lineId: "bat-free-1",
    lineType: "free_item",
    designation: "Ligne libre stockage",
    quantity: 1,
    unitPriceHt: 100,
    vatRate: 0
  });
  const quoteSet = buildIndependentQuoteSetV1(quote);

  assert.equal(quoteSet.batteryQuote.items[0].vatRate, 20);
  assert.equal(quoteSet.totals.batteryVAT, 20);
});

test("Suppression ligne batterie -> devis 1 inchangé", () => {
  const quote = { reference: "DEV-1", items: [pvLine, batteryLine] };
  const withoutBattery = { ...quote, items: quote.items.filter((item) => item.lineId !== "bat-1") };
  const quoteSet = buildIndependentQuoteSetV1(withoutBattery);

  assert.deepEqual(quoteSet.mainQuote.items.map((item) => item.lineId), ["pv-1"]);
  assert.equal(quoteSet.batteryQuote, null);
});

test("Modification quantité batterie -> devis 1 inchangé", () => {
  const quote = { reference: "DEV-1", items: [pvLine, { ...batteryLine, quantity: 3 }] };
  const quoteSet = buildIndependentQuoteSetV1(quote);

  assert.equal(quoteSet.mainQuote.totals.totalTtc, 1055);
  assert.equal(quoteSet.batteryQuote.items[0].quantity, 3);
});
