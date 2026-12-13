import assert from "node:assert/strict";
import test from "node:test";
import Fastify from "fastify";
import routes from "../src/routes.js";

test("GET /apiaries/review-status devolve a última visita sem filtro de ano", async () => {
  const queries = [];
  const app = Fastify({ logger: false });
  app.decorate("config", {});
  app.decorate("pg", {
    async query(sql, params) {
      queries.push({ sql, params });
      return { rows: [{ id: "a", name: "Serra", last_visit_date: "2025-12-20" }] };
    },
  });
  app.addHook("onRequest", async (request) => {
    request.user = { id: "u1" };
  });
  app.register(routes);
  await app.ready();

  const res = await app.inject({ method: "GET", url: "/apiaries/review-status" });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), [{ id: "a", name: "Serra", last_visit_date: "2025-12-20" }]);
  assert.deepEqual(queries[0].params, ["u1"]);
  assert.doesNotMatch(queries[0].sql, /EXTRACT\(YEAR/);
});
