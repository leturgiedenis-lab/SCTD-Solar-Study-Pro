export const ProductionChartRenderer = {
  id: "production-chart-renderer",
  ensureLegend(chart = {}) {
    return {
      ...chart,
      legend: chart.legend || "Production vs consommation",
      xAxis: chart.xAxis || "Mois",
      yAxis: chart.yAxis || "kWh"
    };
  }
};
