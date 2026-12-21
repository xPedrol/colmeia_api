import assert from "node:assert/strict";
import test from "node:test";
import jwt from "@fastify/jwt";
import Fastify from "fastify";
import middlewares from "../src/middlewares.js";
import routes from "../src/routes.js";
import { issueAuthTokens } from "../src/utils/authTokens.js";
import { comparePassword } from "../src/utils/bcrypt.js";

const OWNER = "11111111-1111-1111-1111-111111111111";
const OTHER = "22222222-2222-2222-2222-222222222222";

const config = {
  JWT_SECRET: "access-secret",
  JWT_REFRESH_SECRET: "refresh-secret",
  SMTP_HOST: "localhost",
  SMTP_PORT: 2525,
  SMTP_USER: "test@example.com",
  SMTP_PASS: "test",
  SMTP_FROM: "test@example.com",
};

const account = (id, name) => ({
  id,
  name,
  email: `${name}@example.com`,
  password: `hash-${name}`,
  created_at: "2026-01-01T00:00:00.000Z",
  google_auth: false,
  reset_code_hash: "reset-hash",
  reset_code_expires_at: null,
  reset_code_attempts: 0,
});

// Runs the few statements these routes use against an in-memory users table.
function fakeDb() {
  const users = new Map([
    [OWNER, account(OWNER, "ana")],
    [OTHER, account(OTHER, "bia")],
  ]);
  return {
    users,
    async query(sql, params) {
      if (sql.startsWith("SELECT * FROM users WHERE id")) {
        return { rows: [users.get(params[0])].filter(Boolean) };
      }
      if (sql.startsWith("SELECT * FROM users WHERE email")) {
        return { rows: [...users.values()].filter((u) => u.email === params[0]) };
      }
      if (sql.startsWith("UPDATE users SET name")) {
        const [name, email, password, id] = params;
        if (!users.has(id)) return { rows: [] };
        Object.assign(users.get(id), { name, email, password });
        return { rows: [users.get(id)] };
      }
      if (sql.startsWith("DELETE FROM users WHERE id")) {
        return { rowCount: users.delete(params[0]) ? 1 : 0, rows: [] };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
}

async function setup(t) {
  const db = fakeDb();
  const app = Fastify({ logger: false });
  app.decorate("config", config);
  app.decorate("pg", db);
  app.register(jwt, { secret: config.JWT_SECRET });
  app.register(middlewares);
  app.register(routes);
  await app.ready();
  t.after(() => app.close());

  const { token } = issueAuthTokens(app, db.users.get(OWNER));
  const call = (method, id, payload) =>
    app.inject({
      method,
      url: `/users/${id}`,
      headers: { authorization: `Bearer ${token}` },
      ...(payload === undefined ? {} : { payload }),
    });
  return { db, call };
}

const PUBLIC_FIELDS = ["created_at", "email", "google_auth", "id", "name"];

test("GET /users/:id hides another user's account", async (t) => {
  const { call } = await setup(t);
  const response = await call("GET", OTHER);
  assert.equal(response.statusCode, 404);
  assert.doesNotMatch(response.body, /bia/);
});

test("GET /users/:id returns the own account without secrets", async (t) => {
  const { call } = await setup(t);
  const response = await call("GET", OWNER);
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().name, "ana");
  assert.deepEqual(Object.keys(response.json()).sort(), PUBLIC_FIELDS);
});

test("PUT /users/:id does not change another user's account", async (t) => {
  const { db, call } = await setup(t);
  const response = await call("PUT", OTHER, {
    name: "x",
    email: "x@example.com",
    password: "nova-senha",
  });
  assert.equal(response.statusCode, 404);
  assert.deepEqual(db.users.get(OTHER), account(OTHER, "bia"));
});

test("PUT /users/:id stores the password hashed and does not return secrets", async (t) => {
  const { db, call } = await setup(t);
  const response = await call("PUT", OWNER, {
    name: "Ana Maria",
    email: "ana2@example.com",
    password: "nova-senha",
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(Object.keys(response.json()).sort(), PUBLIC_FIELDS);
  const saved = db.users.get(OWNER);
  assert.equal(saved.name, "Ana Maria");
  assert.equal(saved.email, "ana2@example.com");
  assert.equal(await comparePassword("nova-senha", saved.password), true);
});

test("PUT /users/:id keeps the fields that were not sent", async (t) => {
  const { db, call } = await setup(t);
  const response = await call("PUT", OWNER, { name: "Ana Maria" });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(db.users.get(OWNER), {
    ...account(OWNER, "ana"),
    name: "Ana Maria",
  });
});

test("PUT /users/:id rejects empty or non-text fields", async (t) => {
  const { db, call } = await setup(t);
  for (const payload of [
    { password: "" },
    { password: 123456 },
    { email: " " },
    { name: null },
  ]) {
    const response = await call("PUT", OWNER, payload);
    assert.equal(response.statusCode, 400, JSON.stringify(payload));
  }
  assert.deepEqual(db.users.get(OWNER), account(OWNER, "ana"));
});

test("PUT /users/:id rejects an email that belongs to another account", async (t) => {
  const { db, call } = await setup(t);
  const response = await call("PUT", OWNER, { email: "bia@example.com" });
  assert.equal(response.statusCode, 409);
  assert.equal(db.users.get(OWNER).email, "ana@example.com");
});

test("DELETE /users/:id does not delete another user's account", async (t) => {
  const { db, call } = await setup(t);
  const response = await call("DELETE", OTHER);
  assert.equal(response.statusCode, 404);
  assert.equal(db.users.has(OTHER), true);
});

test("DELETE /users/:id deletes the own account, then answers 404", async (t) => {
  const { db, call } = await setup(t);
  assert.equal((await call("DELETE", OWNER)).statusCode, 204);
  assert.equal(db.users.has(OWNER), false);
  assert.equal((await call("DELETE", OWNER)).statusCode, 404);
});
