import assert from "node:assert/strict";
import test from "node:test";
import jwt from "@fastify/jwt";
import multipart from "@fastify/multipart";
import Fastify from "fastify";
import sharp from "sharp";
import middlewares from "../src/middlewares.js";
import routes from "../src/routes.js";
import { issueAuthTokens } from "../src/utils/authTokens.js";

const USER = "11111111-1111-1111-1111-111111111111";
const MINE = "33333333-3333-3333-3333-333333333333";
const THEIRS = "44444444-4444-4444-4444-444444444444";

const config = {
  JWT_SECRET: "access-secret",
  JWT_REFRESH_SECRET: "refresh-secret",
  SMTP_HOST: "localhost",
  SMTP_PORT: 2525,
  SMTP_USER: "test@example.com",
  SMTP_PASS: "test",
  SMTP_FROM: "test@example.com",
  APP_URL: "https://api.test",
};

async function setup(t) {
  process.env.SUPABASE_URL = "https://project.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service";
  const storage = [];
  t.mock.method(globalThis, "fetch", async (url, options = {}) => {
    storage.push({ url, method: options.method ?? "GET" });
    return new Response("photo", { status: 200 });
  });

  const links = { apiaries: "file:///old.jpg", visits: "file:///old.jpg" };
  const app = Fastify({ logger: false });
  app.decorate("config", config);
  app.decorate("pg", {
    async query(sql, params) {
      const update = sql.match(/UPDATE (apiaries|visits) SET image_link/);
      if (update) {
        const [link, id, userId] = params;
        if (id !== MINE || userId !== USER) return { rows: [] };
        links[update[1]] = link;
        return { rows: [{ id }] };
      }
      const [id, userId] = params;
      // The visit is from an earlier year: a query filtered by year misses it.
      if (/FROM visits/.test(sql) && /YEAR/.test(sql)) return { rows: [] };
      return { rows: id === MINE && userId === USER ? [{ id }] : [] };
    },
  });
  app.register(jwt, { secret: config.JWT_SECRET });
  app.register(multipart);
  app.register(middlewares);
  app.register(routes);
  await app.ready();
  t.after(() => app.close());

  const { token } = issueAuthTokens(app, { id: USER, email: "a@example.com" });
  const photo = await sharp({
    create: { width: 4, height: 4, channels: 3, background: "red" },
  })
    .jpeg()
    .toBuffer();

  const call = async (method, url, { auth = true } = {}) => {
    const headers = auth ? { authorization: `Bearer ${token}` } : {};
    if (method !== "POST") return app.inject({ method, url, headers });
    const form = new FormData();
    form.append("file", new Blob([photo], { type: "image/jpeg" }), "p.jpg");
    const encoded = new Response(form);
    headers["content-type"] = encoded.headers.get("content-type");
    const payload = Buffer.from(await encoded.arrayBuffer());
    return app.inject({ method, url, headers, payload });
  };
  return { call, storage, links };
}

for (const [resource, file] of [
  ["apiaries", `${MINE}.jpg`],
  ["visits", `visits/${MINE}.jpg`],
]) {
  test(`${resource}: upload stores the photo and saves a new link`, async (t) => {
    const { call, storage, links } = await setup(t);
    const response = await call("POST", `/${resource}/${MINE}/image`);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(storage, [
      {
        method: "POST",
        url: `https://project.test/storage/v1/object/apiary-images/${file}`,
      },
    ]);
    // The version makes phones that cached the previous photo load the new one.
    assert.match(
      links[resource],
      new RegExp(`^https://api\\.test/${resource}/${MINE}/image\\?v=\\d+$`),
    );
    assert.equal(response.json().url, links[resource]);
  });

  test(`${resource}: another user's record is not reachable`, async (t) => {
    const { call, storage, links } = await setup(t);
    for (const method of ["POST", "DELETE"]) {
      const response = await call(method, `/${resource}/${THEIRS}/image`);
      assert.equal(response.statusCode, 404);
    }
    assert.deepEqual(storage, []);
    assert.equal(links[resource], "file:///old.jpg");
  });

  test(`${resource}: deletion removes the photo and the link`, async (t) => {
    const { call, storage, links } = await setup(t);
    const response = await call("DELETE", `/${resource}/${MINE}/image`);
    assert.equal(response.statusCode, 204);
    assert.equal(storage[0].method, "DELETE");
    assert.ok(storage[0].url.endsWith(`/apiary-images/${file}`));
    assert.equal(links[resource], null);
  });

  test(`${resource}: the photo opens without a token, in the asked version`, async (t) => {
    const { call, storage } = await setup(t);
    const response = await call("GET", `/${resource}/${MINE}/image?v=123`, {
      auth: false,
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers["content-type"], "image/jpeg");
    assert.ok(storage[0].url.endsWith(`/public/apiary-images/${file}?v=123`));
  });

  test(`${resource}: an id that is not a UUID never reaches storage`, async (t) => {
    const { call, storage } = await setup(t);
    const response = await call("GET", `/${resource}/..%2F..%2Fx/image`, {
      auth: false,
    });
    assert.equal(response.statusCode, 404);
    assert.deepEqual(storage, []);
  });
}
