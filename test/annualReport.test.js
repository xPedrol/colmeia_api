import assert from "node:assert/strict";
import test from "node:test";
import Fastify from "fastify";
import routes from "../src/routes.js";
import {
  buildAnnualReportData,
  percentChange,
  summarizeApiaries,
  summarizeSalesByProduct,
} from "../src/services/annualReport.js";

test("percentChange compara com o ano anterior e ignora base zero", () => {
  assert.equal(percentChange(150, 100), 50);
  assert.equal(percentChange(50, 100), -50);
  assert.equal(percentChange(-50, -100), 50);
  assert.equal(percentChange(10, 0), null);
});

test("vendas são agrupadas por produto, na ordem do catálogo", () => {
  const products = summarizeSalesByProduct([
    { product: "cera", amount: "2", value: "40", payment_status: "recebido" },
    { product: "mel", amount: "10", value: "30", payment_status: "pendente" },
    { amount: "5", value: "30" },
  ]);
  assert.deepEqual(
    products.map(({ id, quantity, value, pending }) => ({ id, quantity, value, pending })),
    [
      { id: "mel", quantity: 15, value: 450, pending: 300 },
      { id: "cera", quantity: 2, value: 80, pending: 0 },
    ],
  );
});

test("apiários trazem força das colmeias e vêm ordenados pela produção", () => {
  const apiaries = summarizeApiaries(
    [
      { id: "a1", name: "Serra", total_visits: "2", total_removed_honey_super: "1" },
      { id: "a2", name: "Rio", total_visits: "5", total_removed_honey_super: "6", last_visit_date: "2026-10-01" },
    ],
    [
      { apiary_id: "a1", strength: 100 },
      { apiary_id: "a1", strength: 50 },
      { apiary_id: "a1", strength: 0 },
      { apiary_id: null, strength: 100 },
    ],
  );
  assert.deepEqual(apiaries.map((a) => a.name), ["Rio", "Serra"]);
  assert.deepEqual(apiaries[1].hives, { total: 3, strong: 1, medium: 1, weak: 1 });
  assert.deepEqual(apiaries[0].hives, { total: 0, strong: 0, medium: 0, weak: 0 });
});

test("sem dados do ano anterior não há comparação", () => {
  const report = buildAnnualReportData({
    salesSummary: { total_expenses: "100", total_value_sales: "300", total_amount_sales: "10" },
    previousSalesSummary: { total_expenses: 0, total_value_sales: 0 },
  });
  assert.equal(report.finance.profit, 200);
  assert.equal(report.previous, null);
  assert.equal(report.changes, null);
});

test("com dados do ano anterior calcula as variações", () => {
  const report = buildAnnualReportData({
    salesSummary: { total_expenses: "100", total_value_sales: "300", total_amount_sales: "10" },
    previousSalesSummary: { total_expenses: "200", total_value_sales: "200", total_amount_sales: "5" },
  });
  assert.equal(report.changes.revenue, 50);
  assert.equal(report.changes.expenses, -50);
  assert.equal(report.changes.honeyKg, 100);
  assert.equal(report.changes.profit, null);
});

test("GET /export/user-summary gera o PDF com as novas seções", async () => {
  const queries = [];
  const app = Fastify({ logger: false });
  app.decorate("config", {});
  app.decorate("pg", {
    async query(sql, params) {
      queries.push({ sql, params });
      if (/FROM sales\s+WHERE/i.test(sql) && /SELECT \*/i.test(sql)) {
        return { rows: [{ product: "mel", amount: "3", value: "40", payment_status: "pendente" }] };
      }
      if (/FROM apiaries ap/i.test(sql)) {
        return { rows: [{ id: "a1", name: "Serra", total_visits: "4", total_removed_honey_super: "2" }] };
      }
      if (/total_pending_sales/.test(sql)) {
        return {
          rows: [
            params[1] === 2026
              ? { total_expenses: "50", total_value_sales: "120", total_amount_sales: "3", total_pending_sales: "120" }
              : { total_expenses: "40", total_value_sales: "100", total_amount_sales: "2", total_pending_sales: "0" },
          ],
        };
      }
      return { rows: [] };
    },
  });
  app.addHook("onRequest", async (request) => {
    request.user = { id: "u1" };
  });
  app.register(routes);
  await app.ready();

  const res = await app.inject({
    method: "GET",
    url: "/export/user-summary?year=2026",
    headers: { accept: "application/pdf" },
  });

  assert.equal(res.statusCode, 200);
  assert.match(res.headers["content-disposition"], /favo-relatorio-2026\.pdf/);
  assert.equal(res.rawPayload.subarray(0, 4).toString(), "%PDF");
  const salesYears = queries
    .filter(({ sql }) => /total_pending_sales/.test(sql))
    .map(({ params }) => params[1])
    .sort();
  assert.deepEqual(salesYears, [2025, 2026]);
  // Capa, vendas por produto e apiários: três páginas, sem página em branco do rodapé.
  const pages = res.rawPayload.toString("latin1").match(/\/Type \/Page\b/g) ?? [];
  assert.equal(pages.length, 3);
});
