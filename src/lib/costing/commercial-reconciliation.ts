import type { CostingSourceTable } from "./commercial-costing.repository";

export interface CommercialReconciliation {
  tables: CostingSourceTable[];
  corrections: string[];
}

const key = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
const number = (value: string) => {
  const normalized = value.replace(/[$,%\s,]/g, "").toLowerCase();
  const match = normalized.match(/^(-?\d+(?:\.\d+)?)([kmb])?$/);
  if (!match) return 0;
  const multiplier = match[2] === "k" ? 1_000 : match[2] === "m" ? 1_000_000 : match[2] === "b" ? 1_000_000_000 : 1;
  const parsed = Number(match[1]) * multiplier;
  return Number.isFinite(parsed) ? parsed : 0;
};
const rate = (value: number) => value > 1 ? value / 100 : value;

function headerIndex(table: CostingSourceTable, ...names: string[]): number {
  const wanted = new Set(names.map(key));
  return table.headers.findIndex((header) => wanted.has(key(header)));
}

export function reconcileCommercialTables(source: CostingSourceTable[]): CommercialReconciliation {
  const tables = source.map((table) => ({ ...table, headers: [...table.headers], rows: table.rows.map((row) => [...row]) }));
  const corrections: string[] = [];
  const rateTable = tables.find((table) => headerIndex(table, "India/day") >= 0 && headerIndex(table, "Singapore/day") >= 0);
  const effortTable = tables.find((table) => headerIndex(table, "India Days") >= 0 && headerIndex(table, "Base Cost") >= 0);
  if (!rateTable || !effortTable) return { tables, corrections };

  const rateRole = headerIndex(rateTable, "Role");
  const rateIndia = headerIndex(rateTable, "India/day");
  const rateSingapore = headerIndex(rateTable, "Singapore/day", "SG/day");
  const rateGermany = headerIndex(rateTable, "Germany/day", "DE/day");
  const rates = new Map(rateTable.rows.map((row) => [key(row[rateRole] || ""), [number(row[rateIndia] || "0"), number(row[rateSingapore] || "0"), number(row[rateGermany] || "0")]]));

  const role = headerIndex(effortTable, "Role");
  const indiaDays = headerIndex(effortTable, "India Days");
  const singaporeDays = headerIndex(effortTable, "SG Days", "Singapore Days");
  const germanyDays = headerIndex(effortTable, "DE Days", "Germany Days");
  const totalDays = headerIndex(effortTable, "Total Days");
  const blendedRate = headerIndex(effortTable, "Blended Rate");
  const baseCost = headerIndex(effortTable, "Base Cost");
  const costByRole = new Map<string, number>();

  for (const row of effortTable.rows) {
    const roleKey = key(row[role] || "");
    const roleRates = rates.get(roleKey);
    if (!roleRates) continue;
    const days = [number(row[indiaDays] || "0"), number(row[singaporeDays] || "0"), number(row[germanyDays] || "0")];
    const daysTotal = days.reduce((sum, value) => sum + value, 0);
    const calculatedCost = days.reduce((sum, value, index) => sum + value * roleRates[index], 0);
    const oldCost = number(row[baseCost] || "0");
    if (oldCost !== calculatedCost) corrections.push(`${row[role]} base cost corrected from ${oldCost} to ${calculatedCost}`);
    row[totalDays] = String(daysTotal);
    row[blendedRate] = daysTotal ? (calculatedCost / daysTotal).toFixed(2).replace(/\.00$/, "") : "0";
    row[baseCost] = String(calculatedCost);
    costByRole.set(roleKey, calculatedCost);
  }

  const workstream = tables.find((table) => headerIndex(table, "Workstream") >= 0 && headerIndex(table, "Gross Cost") >= 0);
  const assumptions = tables.find((table) => headerIndex(table, "Parameter") >= 0 && headerIndex(table, "Value") >= 0);
  const assumptionValues = new Map((assumptions?.rows || []).map((row) => [key(row[0] || ""), number(row[1] || "0")]));
  const contingency = assumptionValues.get("contingency") ?? assumptionValues.get("contingencypercent") ?? 0;
  const margin = assumptionValues.get("targetgrossmargin") ?? assumptionValues.get("targetgrossmarginpercent") ?? 0;
  let discountThreshold = assumptionValues.get("discountthreshold") ?? assumptionValues.get("volumediscountthreshold") ?? assumptionValues.get("pricingdiscountthreshold") ?? 0;
  let discountRate = rate(assumptionValues.get("discountrate") ?? assumptionValues.get("discountpercent") ?? assumptionValues.get("volumediscountpercent") ?? assumptionValues.get("discount") ?? 0);
  const roleGroups: Array<[RegExp, string[]]> = [
    [/discovery|architecture/i, ["programmanager", "solutionarchitect"]],
    [/core platform/i, ["seniordeveloper", "developer"]],
    [/ba|configuration/i, ["businessanalyst"]],
    [/qa|uat/i, ["qaengineer"]],
    [/devops|integration/i, ["devopsengineer", "dataengineer"]],
  ];
  if (workstream) {
    const nameIndex = headerIndex(workstream, "Workstream");
    const baseIndex = headerIndex(workstream, "Base Cost");
    const contingencyIndex = headerIndex(workstream, "Contingency");
    const grossIndex = headerIndex(workstream, "Gross Cost");
    for (const row of workstream.rows) {
      const group = roleGroups.find(([pattern]) => pattern.test(row[nameIndex] || ""));
      if (!group) continue;
      const base = group[1].reduce((sum, roleName) => sum + (costByRole.get(roleName) || 0), 0);
      const contingencyValue = base * contingency;
      row[baseIndex] = String(base);
      row[contingencyIndex] = String(contingencyValue);
      row[grossIndex] = String(base + contingencyValue);
    }
  }

  const baseTotal = [...costByRole.values()].reduce((sum, value) => sum + value, 0);
  const gross = baseTotal * (1 + contingency);
  const indicative = margin < 1 ? gross / (1 - margin) : gross;
  const discounts = tables.find((table) => headerIndex(table, "Condition") >= 0 && headerIndex(table, "Discount") >= 0);
  if (discounts) {
    const conditionIndex = headerIndex(discounts, "Condition");
    const discountIndex = headerIndex(discounts, "Discount");
    const applicableRules = discounts.rows
      .map((row) => ({
        condition: row[conditionIndex] || "",
        threshold: number((row[conditionIndex] || "").match(/(?:>=|over|above|at least)\s*[$]?\s*([\d,.]+\s*[kmb]?)/i)?.[1] || "0"),
        discount: rate(number(row[discountIndex] || "0")),
      }))
      .filter((rule) => /implementation/i.test(rule.condition) && rule.threshold > 0 && rule.discount > 0 && indicative >= rule.threshold)
      .sort((a, b) => b.threshold - a.threshold);
    if (applicableRules[0]) {
      discountThreshold = applicableRules[0].threshold;
      discountRate = applicableRules[0].discount;
    }
  }
  const summary = tables.find((table) => headerIndex(table, "Metric") >= 0 && headerIndex(table, "Value") >= 0);
  if (summary) {
    const metricIndex = headerIndex(summary, "Metric");
    const valueIndex = headerIndex(summary, "Value");
    for (const row of summary.rows) {
      if (/implementation gross/i.test(row[metricIndex] || "")) row[valueIndex] = String(gross);
      if (/indicative price/i.test(row[metricIndex] || "")) row[valueIndex] = String(Math.round(indicative));
    }
    if (discountThreshold > 0 && discountRate > 0 && discountRate < 1) {
      const discountApplicable = indicative >= discountThreshold;
      const discountAmount = discountApplicable ? indicative * discountRate : 0;
      const finalPrice = indicative - discountAmount;
      const setMetric = (label: string, value: string) => {
        const existing = summary.rows.find((row) => key(row[metricIndex] || "") === key(label));
        if (existing) existing[valueIndex] = value;
        else {
          const row = Array.from({ length: summary.headers.length }, () => "");
          row[metricIndex] = label;
          row[valueIndex] = value;
          summary.rows.push(row);
        }
      };
      setMetric("Discount applicability", discountApplicable ? "Applicable" : "Not applicable");
      setMetric("Discount rate", String(discountRate));
      setMetric("Discount amount", String(Math.round(discountAmount)));
      setMetric("Final offered price", String(Math.round(finalPrice)));
    }
  }
  return { tables, corrections };
}
