import assert from "node:assert/strict";
import test from "node:test";
import jwt from "@fastify/jwt";
import Fastify from "fastify";
import middlewares from "../src/middlewares.js";
import routes from "../src/routes.js";
import { issueAuthTokens } from "../src/utils/authTokens.js";

const config = {
  JWT_SECRET: "access-secret",
  JWT_REFRESH_SECRET: "refresh-secret",
  JWT_ACCESS_EXPIRES_IN: "10m",
  JWT_REFRESH_EXPIRES_IN: "20d",
  SMTP_HOST: "localhost",
  SMTP_PORT: 2525,
  SMTP_USER: "test@example.com",
  SMTP_PASS: "test",
  SMTP_FROM: "test@example.com",
  GOOGLE_CLIENT_ID: "",
};

async function buildProtectedApp() {
  const app = Fastify({ logger: false });
  app.register(jwt, { secret: config.JWT_SECRET });
  app.register(middlewares);
  app.get("/protected", async () => ({ ok: true }));
  app.get("/auth/public", async () => ({ ok: true }));
  await app.ready();
  return app;
}

async function buildAuthApp() {
  const user = {
    id: "user-id",
    name: "Test User",
    email: "user@example.com",
  };
  const app = Fastify({ logger: false });

  app.decorate("config", config);
  app.decorate("pg", {
    async query(sql) {
      if (sql.includes("FROM users WHERE id = $1")) {
        return { rows: [user] };
      }
      if (sql.includes("FROM users WHERE email = $1")) {
        return { rows: [] };
      }
      throw new Error(`Unexpected query in auth test: ${sql}`);
    },
  });
  app.register(jwt, { secret: config.JWT_SECRET });
  app.register(routes);
  await app.ready();

  return { app, user };
}

test("protected routes accept only access tokens", async (t) => {
  const app = await buildProtectedApp();
  t.after(() => app.close());

  const accessToken = app.jwt.sign({
    id: "user-id",
    tokenType: "access",
  });
  const refreshToken = app.jwt.sign({
    id: "user-id",
    tokenType: "refresh",
  });

  const accepted = await app.inject({
    method: "GET",
    url: "/protected",
    headers: { authorization: `Bearer ${accessToken}` },
  });
  const missing = await app.inject({ method: "GET", url: "/protected" });
  const refreshRejected = await app.inject({
    method: "GET",
    url: "/protected",
    headers: { authorization: `Bearer ${refreshToken}` },
  });
  const publicAuth = await app.inject({
    method: "GET",
    url: "/auth/public",
  });

  assert.equal(accepted.statusCode, 200);
  assert.equal(missing.statusCode, 401);
  assert.equal(refreshRejected.statusCode, 401);
  assert.equal(publicAuth.statusCode, 200);
});

test("refresh endpoint returns a new access and refresh pair", async (t) => {
  const { app, user } = await buildAuthApp();
  t.after(() => app.close());

  const currentTokens = issueAuthTokens(app, user);
  const response = await app.inject({
    method: "POST",
    url: "/auth/refresh",
    payload: { refreshToken: currentTokens.refreshToken },
  });

  assert.equal(response.statusCode, 200);
  const nextTokens = response.json();
  assert.equal(
    app.jwt.verify(nextTokens.token).tokenType,
    "access",
  );
  assert.equal(
    app.jwt.verify(nextTokens.refreshToken, {
      key: config.JWT_REFRESH_SECRET,
    }).tokenType,
    "refresh",
  );
});

test("refresh endpoint rejects missing, invalid, and access tokens with 401", async (t) => {
  const { app, user } = await buildAuthApp();
  t.after(() => app.close());

  const { token } = issueAuthTokens(app, user);
  const responses = await Promise.all([
    app.inject({ method: "POST", url: "/auth/refresh", payload: {} }),
    app.inject({
      method: "POST",
      url: "/auth/refresh",
      payload: { refreshToken: "invalid" },
    }),
    app.inject({
      method: "POST",
      url: "/auth/refresh",
      payload: { refreshToken: token },
    }),
  ]);

  assert.deepEqual(
    responses.map((response) => response.statusCode),
    [401, 401, 401],
  );
});

test("invalid login credentials use 403 instead of token-dedicated 401", async (t) => {
  const { app } = await buildAuthApp();
  t.after(() => app.close());

  const response = await app.inject({
    method: "POST",
    url: "/auth/login",
    payload: { email: "missing@example.com", password: "secret" },
  });

  assert.equal(response.statusCode, 403);
});
