import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import Fastify from "fastify";
import routes from "../src/routes.js";

test("GET /export/user-data.xlsx devolve uma planilha do ano pedido", async () => {
  const queries = [];
  const app = Fastify({ logger: false });
  app.decorate("config", {});
  app.decorate("pg", {
    async query(sql, params) {
      queries.push({ sql, params });
      return { rows: [] };
    },
  });
  app.addHook("onRequest", async (request) => {
    request.user = { id: "u1" };
  });
  app.register(routes);
  await app.ready();

  const res = await app.inject({ method: "GET", url: "/export/user-data.xlsx?year=2025" });

  assert.equal(res.statusCode, 200);
  assert.match(res.headers["content-type"], /spreadsheetml\.sheet/);
  assert.match(res.headers["content-disposition"], /favo-2025\.xlsx/);
  assert.ok(queries.length >= 4);
  for (const { params } of queries) assert.deepEqual(params.slice(0, 2), ["u1", 2025]);

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(res.rawPayload);
  assert.equal(workbook.worksheets.length, 4);
});
