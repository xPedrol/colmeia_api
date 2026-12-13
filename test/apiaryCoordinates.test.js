import assert from "node:assert/strict";
import test from "node:test";
import Fastify from "fastify";
import routes from "../src/routes.js";
import { normalizeApiaryCoordinates } from "../src/utils/apiaryCoordinates.js";

test("normaliza coordenadas válidas e seus limites", () => {
  assert.deepEqual(normalizeApiaryCoordinates({ latitude: -23.5, longitude: -46.6 }), {
    provided: true,
    latitude: -23.5,
    longitude: -46.6,
  });
  assert.deepEqual(normalizeApiaryCoordinates({ latitude: -90, longitude: -180 }), {
    provided: true,
    latitude: -90,
    longitude: -180,
  });
  assert.deepEqual(normalizeApiaryCoordinates({ latitude: 90, longitude: 180 }), {
    provided: true,
    latitude: 90,
    longitude: 180,
  });
});

test("diferencia coordenadas omitidas de um par nulo explícito", () => {
  assert.deepEqual(normalizeApiaryCoordinates({}), {
    provided: false,
    latitude: null,
    longitude: null,
  });
  assert.deepEqual(normalizeApiaryCoordinates({ latitude: null, longitude: null }), {
    provided: true,
    latitude: null,
    longitude: null,
  });
});

test("rejeita pares parciais", () => {
  for (const input of [
    { latitude: -23 },
    { longitude: -46 },
    { latitude: null, longitude: -46 },
    { latitude: -23, longitude: null },
  ]) {
    assert.match(normalizeApiaryCoordinates(input).error, /informadas juntas/);
  }
});

test("rejeita tipos inválidos, NaN e infinitos", () => {
  for (const input of [
    { latitude: "-23", longitude: -46 },
    { latitude: -23, longitude: "-46" },
    { latitude: Number.NaN, longitude: -46 },
    { latitude: -23, longitude: Number.POSITIVE_INFINITY },
  ]) {
    assert.match(normalizeApiaryCoordinates(input).error, /números válidos/);
  }
});

test("rejeita coordenadas fora dos intervalos geográficos", () => {
  assert.match(
    normalizeApiaryCoordinates({ latitude: 90.1, longitude: 0 }).error,
    /Latitude/,
  );
  assert.match(
    normalizeApiaryCoordinates({ latitude: 0, longitude: -180.1 }).error,
    /Longitude/,
  );
});

const config = {
  SMTP_HOST: "localhost",
  SMTP_PORT: 2525,
  SMTP_USER: "test@example.com",
  SMTP_PASS: "test",
  SMTP_FROM: "test@example.com",
  GOOGLE_CLIENT_ID: "",
  APP_URL: "",
  SUPABASE_URL: "",
  SUPABASE_ANON_KEY: "",
  JWT_REFRESH_SECRET: "test",
  JWT_ACCESS_EXPIRES_IN: "15m",
  JWT_REFRESH_EXPIRES_IN: "30d",
};

async function buildApp() {
  const calls = [];
  const app = Fastify({ logger: false });
  app.decorate("config", config);
  app.decorate("pg", {
    async query(sql, params) {
      calls.push({ sql, params });
      return { rows: [{ id: "apiary-1", latitude: params[10], longitude: params[11] }] };
    },
  });
  app.decorateRequest("user", null);
  app.addHook("preHandler", async (request) => {
    request.user = { id: "user-1" };
  });
  app.register(routes);
  await app.ready();
  return { app, calls };
}

const payload = {
  name: "Apiário Serra",
  location: "Serra da Mantiqueira",
  swarm: 10,
  honey_super: 4,
  predominant_bloom: "Eucalipto",
  beeType: { value: "africanized", species: "apis_mellifera" },
  image_link: null,
  apiaryStrength: 70,
  floweringStrength: 80,
};

test("POST persiste latitude e longitude nos parâmetros SQL", async (t) => {
  const { app, calls } = await buildApp();
  t.after(() => app.close());

  const response = await app.inject({
    method: "POST",
    url: "/apiaries",
    payload: { ...payload, latitude: -22.456789, longitude: -45.123456 },
  });

  assert.equal(response.statusCode, 201);
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /latitude/);
  assert.equal(calls[0].params[9], -22.456789);
  assert.equal(calls[0].params[10], -45.123456);
  assert.equal(calls[0].params[11], "user-1");
});

test("POST inválido retorna 400 sem executar SQL", async (t) => {
  const { app, calls } = await buildApp();
  t.after(() => app.close());

  const response = await app.inject({
    method: "POST",
    url: "/apiaries",
    payload: { ...payload, latitude: -22.4 },
  });

  assert.equal(response.statusCode, 400);
  assert.match(response.json().error, /informadas juntas/);
  assert.equal(calls.length, 0);
});

test("PUT com coordenadas atualiza o par e mantém filtro de usuário", async (t) => {
  const { app, calls } = await buildApp();
  t.after(() => app.close());

  const response = await app.inject({
    method: "PUT",
    url: "/apiaries/apiary-1",
    payload: { ...payload, latitude: -20, longitude: -44 },
  });

  assert.equal(response.statusCode, 200);
  assert.equal(calls[0].params[9], true);
  assert.equal(calls[0].params[10], -20);
  assert.equal(calls[0].params[11], -44);
  assert.equal(calls[0].params[12], "apiary-1");
  assert.equal(calls[0].params[13], "user-1");
  assert.match(calls[0].sql, /CASE WHEN \$10::boolean/);
});

test("PUT legado omitindo o par preserva as coordenadas existentes", async (t) => {
  const { app, calls } = await buildApp();
  t.after(() => app.close());

  const response = await app.inject({
    method: "PUT",
    url: "/apiaries/apiary-1",
    payload,
  });

  assert.equal(response.statusCode, 200);
  assert.equal(calls[0].params[9], false);
  assert.equal(calls[0].params[10], null);
  assert.equal(calls[0].params[11], null);
  assert.match(calls[0].sql, /ELSE latitude END/);
  assert.match(calls[0].sql, /ELSE longitude END/);
});

test("PUT aceita remoção explícita com par nulo", async (t) => {
  const { app, calls } = await buildApp();
  t.after(() => app.close());

  const response = await app.inject({
    method: "PUT",
    url: "/apiaries/apiary-1",
    payload: { ...payload, latitude: null, longitude: null },
  });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(calls[0].params.slice(9, 12), [true, null, null]);
});

test("PUT inválido retorna 400 sem executar SQL", async (t) => {
  const { app, calls } = await buildApp();
  t.after(() => app.close());

  const response = await app.inject({
    method: "PUT",
    url: "/apiaries/apiary-1",
    payload: { ...payload, latitude: "-20", longitude: -44 },
  });

  assert.equal(response.statusCode, 400);
  assert.equal(calls.length, 0);
});
