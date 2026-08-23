import test from "node:test";
import assert from "node:assert/strict";

import {
  filterProductsByDisplayFamilyV1,
  getFamilyCountersForDisplayV1,
  getProductFamiliesForDisplayV1,
  groupProductsForFamilyDisplayV1
} from "../ProductFamilyDisplayV1.js";

const solarProduct = {
  productId: "solar-panel-1",
  productFamily: "panel",
  family: "PHOTOVOLTAIQUE",
  category: "Panneaux photovoltaïques",
  designation: "Panneau solaire"
};

const batteryProducts = [
  {
    productId: "delong-lvm15",
    productFamily: "battery",
    family: "BATTERIE",
    subcategory: "BATTERIES",
    quoteSection: "BATTERY",
    designation: "DeLong LVM15"
  },
  {
    productId: "coffret-150a-protection-batterie-cable-de-puissance-cable-communication",
    productFamily: "battery",
    family: "BATTERIE",
    subcategory: "COFFRETS_BATTERIE",
    quoteSection: "BATTERY",
    designation: "Coffret 150A protection batterie + cable de puissance + cable communication"
  }
];

const catalog = [solarProduct, ...batteryProducts];

test("famille BATTERIE présente -> visible dans l'interface", () => {
  const families = getProductFamiliesForDisplayV1();

  assert.ok(families.some(([value, label]) => value === "battery" && label === "BATTERIE"));
});

test("2 produits family=BATTERIE -> 2 produits rendus", () => {
  const grouped = groupProductsForFamilyDisplayV1(catalog);
  const counters = getFamilyCountersForDisplayV1(catalog);

  assert.equal(counters.battery, 2);
  assert.deepEqual(grouped.battery.map((product) => product.productId), batteryProducts.map((product) => product.productId));
});

test("sélection BATTERIE -> aucun produit SOLAR affiché", () => {
  const selected = filterProductsByDisplayFamilyV1(catalog, "battery");

  assert.equal(selected.length, 2);
  assert.equal(selected.some((product) => product.productId === solarProduct.productId), false);
});

test("sélection autre famille -> produits BATTERIE non affichés", () => {
  const selected = filterProductsByDisplayFamilyV1(catalog, "panel");

  assert.deepEqual(selected.map((product) => product.productId), [solarProduct.productId]);
  assert.equal(selected.some((product) => product.family === "BATTERIE"), false);
});

test("rechargement catalogue -> famille BATTERIE toujours visible", () => {
  const firstLoad = JSON.parse(JSON.stringify(catalog));
  const secondLoad = JSON.parse(JSON.stringify(firstLoad));

  assert.equal(filterProductsByDisplayFamilyV1(firstLoad, "battery").length, 2);
  assert.equal(filterProductsByDisplayFamilyV1(secondLoad, "battery").length, 2);
  assert.equal(groupProductsForFamilyDisplayV1(secondLoad).battery.length, 2);
});
