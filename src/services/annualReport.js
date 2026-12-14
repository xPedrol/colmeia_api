// Monta os números do relatório anual a partir das linhas cruas do banco.
// Sem acesso ao banco nem ao PDF, para poder ser testado isoladamente.

export const PRODUCTS = [
  { id: "mel", label: "Mel", unit: "kg" },
  { id: "propolis", label: "Própolis", unit: "kg" },
  { id: "cera", label: "Cera", unit: "kg" },
  { id: "polen", label: "Pólen", unit: "kg" },
  { id: "enxame", label: "Enxame", unit: "un" },
  { id: "outro", label: "Outro", unit: "un" },
];

const num = (value) => Number(value ?? 0) || 0;

function financeOf(summary) {
  const expenses = num(summary?.total_expenses);
  const revenue = num(summary?.total_value_sales);
  return {
    expenses,
    revenue,
    honeyKg: num(summary?.total_amount_sales),
    pending: num(summary?.total_pending_sales),
    profit: revenue - expenses,
  };
}

/** Variação percentual; null quando não há base de comparação. */
export function percentChange(current, previous) {
  if (!previous) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

export function summarizeSalesByProduct(sales) {
  const totals = new Map();
  for (const sale of sales ?? []) {
    const id = sale.product ?? "mel";
    const entry = totals.get(id) ?? { quantity: 0, value: 0, pending: 0 };
    const total = num(sale.amount) * num(sale.value);
    entry.quantity += num(sale.amount);
    entry.value += total;
    if (sale.payment_status === "pendente") entry.pending += total;
    totals.set(id, entry);
  }
  return PRODUCTS.filter((product) => totals.has(product.id)).map(
    (product) => ({ ...product, ...totals.get(product.id) }),
  );
}

export function summarizeApiaries(apiaries, colmeias) {
  const hivesByApiary = new Map();
  for (const colmeia of colmeias ?? []) {
    if (!colmeia.apiary_id) continue;
    const counts = hivesByApiary.get(colmeia.apiary_id) ?? {
      total: 0,
      strong: 0,
      medium: 0,
      weak: 0,
    };
    counts.total += 1;
    const strength = num(colmeia.strength);
    if (strength >= 100) counts.strong += 1;
    else if (strength >= 50) counts.medium += 1;
    else counts.weak += 1;
    hivesByApiary.set(colmeia.apiary_id, counts);
  }

  return (apiaries ?? [])
    .map((apiary) => ({
      name: apiary.name,
      visits: num(apiary.total_visits),
      removedHoneySupers: num(apiary.total_removed_honey_super),
      lastVisit: apiary.last_visit_date ?? null,
      hives: hivesByApiary.get(apiary.id) ?? {
        total: 0,
        strong: 0,
        medium: 0,
        weak: 0,
      },
    }))
    .sort(
      (a, b) =>
        b.removedHoneySupers - a.removedHoneySupers ||
        b.visits - a.visits ||
        String(a.name).localeCompare(String(b.name), "pt-BR"),
    );
}

export function buildAnnualReportData({
  salesSummary,
  previousSalesSummary,
  sales,
  apiaries,
  colmeias,
}) {
  const current = financeOf(salesSummary);
  const previous = financeOf(previousSalesSummary);
  const hasPrevious = previous.revenue !== 0 || previous.expenses !== 0;
  return {
    finance: current,
    previous: hasPrevious ? previous : null,
    changes: hasPrevious
      ? {
          revenue: percentChange(current.revenue, previous.revenue),
          expenses: percentChange(current.expenses, previous.expenses),
          honeyKg: percentChange(current.honeyKg, previous.honeyKg),
          profit: percentChange(current.profit, previous.profit),
        }
      : null,
    products: summarizeSalesByProduct(sales),
    apiaries: summarizeApiaries(apiaries, colmeias),
  };
}
