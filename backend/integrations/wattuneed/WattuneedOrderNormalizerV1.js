export function normalizedWattuneedOrderV1() {
  return {
    supplier: "wattuneed",
    supplierOrderId: "",
    supplierOrderReference: "",
    orderDate: "",
    status: "",
    currency: "EUR",
    totals: {
      subtotalExclTax: null,
      taxAmount: null,
      totalInclTax: null
    },
    recipient: {
      company: "",
      firstName: "",
      lastName: "",
      fullName: "",
      email: "",
      phone: "",
      addressLine1: "",
      addressLine2: "",
      postalCode: "",
      city: "",
      country: "",
      normalizedAddress: ""
    },
    items: [],
    shipment: {
      carrier: "",
      trackingNumber: "",
      shippedAt: "",
      deliveredAt: ""
    },
    documents: [],
    importedAt: "",
    rawFingerprint: ""
  };
}
