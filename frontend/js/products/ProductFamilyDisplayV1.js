export const PRODUCT_FAMILY_GROUPS_V1 = Object.freeze([
  { value: "panel", label: "Panneau solaire" },
  { value: "inverter", label: "Onduleur" },
  { value: "battery", label: "BATTERIE" },
  { value: "structure", label: "Structure de pose" },
  { value: "coffret", label: "Coffret protection" },
  { value: "other", label: "Autre" }
]);

const PRODUCT_FAMILY_VALUES_V1 = new Set(PRODUCT_FAMILY_GROUPS_V1.map((entry) => entry.value));

function normalizeFamilyTokenV1(value) {
  return String(value || "")
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/gi, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
}

export function getProductFamiliesForDisplayV1() {
  return PRODUCT_FAMILY_GROUPS_V1.map((entry) => [entry.value, entry.label]);
}

export function getStructuredProductFamilyV1(product = {}) {
  const productFamily = normalizeFamilyTokenV1(product?.productFamily);
  if (PRODUCT_FAMILY_VALUES_V1.has(productFamily)) {
    return productFamily;
  }

  const family = normalizeFamilyTokenV1(product?.family);
  const quoteSection = normalizeFamilyTokenV1(product?.quoteSection);
  const subcategory = normalizeFamilyTokenV1(product?.subcategory || product?.subCategory);
  const category = normalizeFamilyTokenV1(product?.category);

  if (family === "batterie" || family === "battery" || quoteSection === "battery") {
    return "battery";
  }
  if (subcategory === "batteries" || subcategory.endsWith("_batterie") || category === "batterie" || category === "battery") {
    return "battery";
  }
  if (category.includes("panneau") || category.includes("photovoltaique")) {
    return "panel";
  }
  if (category.includes("onduleur") || category.includes("inverter")) {
    return "inverter";
  }
  if (category.includes("structure")) {
    return "structure";
  }
  if (category.includes("coffret")) {
    return "coffret";
  }
  return "other";
}

export function filterProductsByDisplayFamilyV1(products = [], family = "") {
  const normalizedFamily = normalizeFamilyTokenV1(family);
  const sourceProducts = Array.isArray(products) ? products : [];
  if (!PRODUCT_FAMILY_VALUES_V1.has(normalizedFamily)) {
    return sourceProducts;
  }
  return sourceProducts.filter((product) => getStructuredProductFamilyV1(product) === normalizedFamily);
}

export function groupProductsForFamilyDisplayV1(products = []) {
  const grouped = Object.fromEntries(PRODUCT_FAMILY_GROUPS_V1.map((entry) => [entry.value, []]));
  const sourceProducts = Array.isArray(products) ? products : [];
  sourceProducts.forEach((product) => {
    const family = getStructuredProductFamilyV1(product);
    if (grouped[family]) {
      grouped[family].push(product);
    } else {
      grouped.other.push(product);
    }
  });
  return grouped;
}

export function getFamilyCountersForDisplayV1(products = []) {
  return (Array.isArray(products) ? products : []).reduce((acc, product) => {
    const family = getStructuredProductFamilyV1(product);
    acc[family] = (acc[family] || 0) + 1;
    return acc;
  }, {});
}
