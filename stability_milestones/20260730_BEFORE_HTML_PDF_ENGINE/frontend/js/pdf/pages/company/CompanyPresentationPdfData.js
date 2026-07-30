export function getCompanyPresentationPageData(reportData = {}) {
  return {
    branding: reportData.branding || {},
    company: {
      name: reportData.branding?.companyName || "SCTD INDUSTRIES",
      address: reportData.branding?.address || "",
      phone: reportData.branding?.phone || "",
      email: reportData.branding?.email || "",
      website: reportData.branding?.website || "",
      siren: "453864829",
      vatNumber: "FR67453864829",
      insurance: ["Assurance decennale", "Assurance responsabilite civile"],
      interventionArea: "Information a completer",
      experience: "Information a completer",
      specialties: "Photovoltaique residentiel et tertiaire",
      commitments: "Qualite, securite et suivi client"
    }
  };
}
