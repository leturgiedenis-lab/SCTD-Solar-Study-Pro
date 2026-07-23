"use strict";

async function checkApi() {
  const statusLabel = document.querySelector("#api-status");
  const statusDot = document.querySelector(".status-dot");

  try {
    const response = await fetch("/api/health");
    if (!response.ok) throw new Error("API unavailable");
    statusLabel.textContent = "API opérationnelle";
    statusDot.classList.add("online");
  } catch {
    statusLabel.textContent = "API indisponible";
  }
}

checkApi();