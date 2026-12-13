import assert from "node:assert/strict";
import test from "node:test";
import Fastify from "fastify";
import routes from "../src/routes.js";
import { normalizeInspectionInput } from "../src/utils/inspectionInput.js";

const config = {
  SMTP_HOST: "localhost",
  SMTP_PORT: 2525,
  SMTP_USER: "t@example.com",
  SMTP_PASS: "t",
  SMTP_FROM: "t@example.com",
};

const USER_ID = "11111111-1111-1111-1111-111111111111";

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
    request.user = { id: USER_ID };
  });
  app.register(routes);
  await app.ready();
  return { app, queries };
}

const valid = { date: "2026-12-10T12:00:00.000Z", strength: 50 };

const colmeiaFound = (sql) =>
  sql.includes("FROM colmeias c") ? { rows: [{ id: "c1" }] } : null;

test("normalizeInspectionInput aplica padrões e remove problemas repetidos", () => {
  const input = normalizeInspectionInput({
    ...valid,
    issues: ["varroa", "varroa", "traca"],
    note: "  rainha nova  ",
  });
  assert.deepEqual(input, {
    date: valid.date,
    strength: 50,
    queen_seen: null,
    eggs_seen: null,
    brood: null,
    food_stores: null,
    temperament: null,
    issues: ["varroa", "traca"],
    note: "rainha nova",
  });
});

test("normalizeInspectionInput rejeita valores fora das listas", () => {
  assert.match(normalizeInspectionInput({ ...valid, strength: 30 }).error, /Força/);
  assert.match(normalizeInspectionInput({ ...valid, brood: "muita" }).error, /cria/);
  assert.match(normalizeInspectionInput({ ...valid, issues: ["gripe"] }).error, /sanitário/);
  assert.match(normalizeInspectionInput({ ...valid, queen_seen: "sim" }).error, /rainha/);
  assert.match(normalizeInspectionInput({ strength: 0 }).error, /data/);
});

test("POST /colmeias/:id/inspections valida antes de consultar o banco", async () => {
  const { app, queries } = await buildApp(() => null);
  const res = await app.inject({
    method: "POST",
    url: "/colmeias/c1/inspections",
    payload: { ...valid, temperament: "brava" },
  });
  assert.equal(res.statusCode, 400);
  assert.equal(queries.length, 0);
});

test("POST /colmeias/:id/inspections devolve 404 para colmeia de outro usuário", async () => {
  const { app, queries } = await buildApp(() => null);
  const res = await app.inject({
    method: "POST",
    url: "/colmeias/c1/inspections",
    payload: valid,
  });
  assert.equal(res.statusCode, 404);
  assert.ok(!queries.some((q) => q.sql.includes("INSERT INTO hive_inspections")));
});

test("POST /colmeias/:id/inspections grava e atualiza a força da colmeia", async () => {
  const { app, queries } = await buildApp((sql) => {
    if (sql.includes("INSERT INTO hive_inspections")) {
      return { rows: [{ id: "i1", colmeia_id: "c1" }] };
    }
    return colmeiaFound(sql);
  });
  const res = await app.inject({
    method: "POST",
    url: "/colmeias/c1/inspections",
    headers: { "Idempotency-Key": "abcdef12-3456" },
    payload: { ...valid, issues: ["varroa"] },
  });
  assert.equal(res.statusCode, 201);
  const insert = queries.find((q) => q.sql.includes("INSERT INTO hive_inspections"));
  assert.ok(insert.params.includes("c1"));
  assert.ok(insert.params.includes("abcdef12-3456"));
  assert.ok(queries.some((q) => q.sql.includes("UPDATE colmeias")));
});

test("POST repetido com a mesma chave devolve 200 sem mexer na força", async () => {
  const { app, queries } = await buildApp((sql) => {
    if (sql.includes("INSERT INTO hive_inspections")) return { rows: [] };
    if (sql.includes("WHERE user_id = $1 AND client_id = $2")) {
      return { rows: [{ id: "i1" }] };
    }
    return colmeiaFound(sql);
  });
  const res = await app.inject({
    method: "POST",
    url: "/colmeias/c1/inspections",
    headers: { "Idempotency-Key": "abcdef12-3456" },
    payload: valid,
  });
  assert.equal(res.statusCode, 200);
  assert.ok(!queries.some((q) => q.sql.includes("UPDATE colmeias")));
});

test("DELETE /inspections/:id recalcula a força a partir da inspeção restante", async () => {
  const { app, queries } = await buildApp((sql) =>
    sql.includes("DELETE FROM hive_inspections")
      ? { rows: [{ colmeia_id: "c1" }], rowCount: 1 }
      : null,
  );
  const res = await app.inject({ method: "DELETE", url: "/inspections/i1" });
  assert.equal(res.statusCode, 204);
  const sync = queries.find((q) => q.sql.includes("UPDATE colmeias"));
  assert.deepEqual(sync.params, ["c1", USER_ID]);
});

test("PUT /inspections/:id devolve 404 quando não encontra", async () => {
  const { app } = await buildApp(() => null);
  const res = await app.inject({ method: "PUT", url: "/inspections/i9", payload: valid });
  assert.equal(res.statusCode, 404);
});
