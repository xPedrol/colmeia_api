import assert from "node:assert/strict";
import test from "node:test";
import Fastify from "fastify";
import routes from "../src/routes.js";

const KEY = "1734000000000-abc123";

async function buildApp(existingRow) {
  const queries = [];
  const app = Fastify({ logger: false });
  app.decorate("config", {});
  app.decorate("pg", {
    async query(sql, params) {
      queries.push({ sql, params });
      if (sql.includes("INSERT INTO")) {
        // Simula conflito: a chave já foi gravada antes.
        return existingRow ? { rows: [] } : { rows: [{ id: "novo" }] };
      }
      if (sql.includes("client_id = $2")) return { rows: [existingRow] };
      return { rows: [] };
    },
  });
  app.addHook("onRequest", async (request) => {
    request.user = { id: "u1" };
  });
  app.register(routes);
  await app.ready();
  return { app, queries };
}

const cases = [
  ["/sales", { amount: "1", value: "10", date: "2026-12-01T12:00:00.000Z" }],
  ["/expenses", { value: 5, date: "2026-12-01", description: "x", category_id: "c" }],
  ["/visits", { apiary_id: "a", date: "2026-12-01", new_swarm: 0, new_honey_super: 0, removed_swarm: 0, removed_honey_super: 0 }],
];

for (const [url, payload] of cases) {
  test(`POST ${url} grava a chave de idempotência e cria com 201`, async () => {
    const { app, queries } = await buildApp(null);
    const res = await app.inject({ method: "POST", url, payload, headers: { "idempotency-key": KEY } });
    assert.equal(res.statusCode, 201);
    const insert = queries.find((q) => q.sql.includes("INSERT INTO"));
    assert.match(insert.sql, /ON CONFLICT \(user_id, client_id\)/);
    assert.ok(insert.params.includes(KEY));
  });

  test(`POST ${url} repetido devolve o registro existente com 200`, async () => {
    const { app } = await buildApp({ id: "antigo" });
    const res = await app.inject({ method: "POST", url, payload, headers: { "idempotency-key": KEY } });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().id, "antigo");
  });
}

test("chave inválida é ignorada (grava client_id nulo)", async () => {
  const { app, queries } = await buildApp(null);
  await app.inject({
    method: "POST",
    url: "/sales",
    payload: cases[0][1],
    headers: { "idempotency-key": "x; DROP TABLE" },
  });
  const insert = queries.find((q) => q.sql.includes("INSERT INTO"));
  assert.equal(insert.params.at(-1), null);
});
