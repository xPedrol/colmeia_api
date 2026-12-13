import assert from "node:assert/strict";
import test from "node:test";
import Fastify from "fastify";
import routes from "../src/routes.js";

const config = {
  SMTP_HOST: "localhost",
  SMTP_PORT: 2525,
  SMTP_USER: "t@example.com",
  SMTP_PASS: "t",
  SMTP_FROM: "t@example.com",
};

async function buildApp(handler) {
  const queries = [];
  const app = Fastify({ logger: false });
  app.decorate("config", config);
  app.decorate("pg", {
    async query(sql, params) {
      queries.push({ sql, params });
      return handler(sql, params) ?? { rows: [], rowCount: 0 };
    },
  });
  app.addHook("onRequest", async (request) => {
    request.user = { id: "11111111-1111-1111-1111-111111111111" };
  });
  app.register(routes);
  await app.ready();
  return { app, queries };
}

const valid = { amount: "2", value: "30", date: "2026-12-01T12:00:00.000Z" };

test("POST /sales rejeita payload inválido com 400 sem consultar o banco", async () => {
  const { app, queries } = await buildApp(() => null);
  const res = await app.inject({ method: "POST", url: "/sales", payload: { ...valid, product: "vinho" } });
  assert.equal(res.statusCode, 400);
  assert.match(res.json().error, /Produto/);
  assert.equal(queries.length, 0);
});

test("POST /sales grava os campos novos com padrões", async () => {
  const { app, queries } = await buildApp((sql, params) => ({ rows: [{ id: "s1", params }] }));
  const res = await app.inject({ method: "POST", url: "/sales", payload: valid });
  assert.equal(res.statusCode, 201);
  const insert = queries.find((q) => q.sql.includes("INSERT INTO sales"));
  assert.match(insert.sql, /product/);
  assert.ok(insert.params.includes("mel"));
  assert.ok(insert.params.includes("recebido"));
});

test("PUT /sales/:id valida o payload", async () => {
  const { app } = await buildApp(() => null);
  const res = await app.inject({ method: "PUT", url: "/sales/s1", payload: { ...valid, amount: "0" } });
  assert.equal(res.statusCode, 400);
});

test("PUT /sales/:id exige produto e status para não resetar a venda", async () => {
  const { app, queries } = await buildApp(() => null);
  const res = await app.inject({ method: "PUT", url: "/sales/s1", payload: valid });
  assert.equal(res.statusCode, 400);
  assert.match(res.json().error, /produto e o status/);
  assert.equal(queries.length, 0);
});

test("PUT /sales/:id completo atualiza", async () => {
  const { app } = await buildApp(() => ({ rows: [{ id: "s1" }] }));
  const res = await app.inject({
    method: "PUT",
    url: "/sales/s1",
    payload: { ...valid, product: "cera", payment_status: "pendente" },
  });
  assert.equal(res.statusCode, 200);
});

test("PATCH /sales/:id/status muda só o status", async () => {
  const { app, queries } = await buildApp(() => ({ rows: [{ id: "s1", payment_status: "recebido" }] }));
  const res = await app.inject({ method: "PATCH", url: "/sales/s1/status", payload: { payment_status: "recebido" } });
  assert.equal(res.statusCode, 200);
  assert.match(queries[0].sql, /SET payment_status = \$1/);

  const bad = await app.inject({ method: "PATCH", url: "/sales/s1/status", payload: { payment_status: "x" } });
  assert.equal(bad.statusCode, 400);
});

test("GET /sales?status=pendente filtra por status", async () => {
  const { app, queries } = await buildApp(() => ({ rows: [] }));
  await app.inject({ method: "GET", url: "/sales?year=2026&status=pendente" });
  assert.match(queries[0].sql, /payment_status = \$3/);
  assert.equal(queries[0].params[2], "pendente");
});

test("resumo de vendas soma quantidade × preço e o total pendente", async () => {
  const { app, queries } = await buildApp(() => ({ rows: [{}] }));
  await app.inject({ method: "GET", url: "/dashboard/sales-summary?year=2026" });
  assert.match(queries[0].sql, /SUM\(s\.amount \* s\.value\)/);
  assert.match(queries[0].sql, /total_pending_sales/);
});
