import assert from "node:assert/strict";
import test from "node:test";
import {
  isAccessToken,
  isRefreshToken,
  issueAuthTokens,
  verifyRefreshToken,
} from "../src/utils/authTokens.js";

function createFastifyMock() {
  const calls = [];
  const fastify = {
    config: {
      JWT_SECRET: "access-secret",
      JWT_REFRESH_SECRET: "refresh-secret",
      JWT_ACCESS_EXPIRES_IN: "10m",
      JWT_REFRESH_EXPIRES_IN: "20d",
    },
    jwt: {
      sign(payload, options) {
        calls.push({ operation: "sign", payload, options });
        return `${payload.tokenType}-token`;
      },
      verify(token, options) {
        calls.push({ operation: "verify", token, options });
        return token === "valid-refresh"
          ? { id: "user-id", email: "user@example.com", tokenType: "refresh" }
          : { id: "user-id", email: "user@example.com", tokenType: "access" };
      },
    },
  };

  return { fastify, calls };
}

test("issueAuthTokens creates access and refresh tokens with separate purposes", () => {
  const { fastify, calls } = createFastifyMock();

  const tokens = issueAuthTokens(fastify, {
    id: "user-id",
    email: "user@example.com",
  });

  assert.deepEqual(tokens, {
    token: "access-token",
    refreshToken: "refresh-token",
  });
  assert.deepEqual(calls, [
    {
      operation: "sign",
      payload: {
        id: "user-id",
        email: "user@example.com",
        tokenType: "access",
      },
      options: { expiresIn: "10m" },
    },
    {
      operation: "sign",
      payload: {
        id: "user-id",
        email: "user@example.com",
        tokenType: "refresh",
      },
      options: { expiresIn: "20d", key: "refresh-secret" },
    },
  ]);
});

test("verifyRefreshToken accepts only refresh tokens", () => {
  const { fastify } = createFastifyMock();

  assert.deepEqual(verifyRefreshToken(fastify, "valid-refresh"), {
    id: "user-id",
    email: "user@example.com",
    tokenType: "refresh",
  });
  assert.throws(
    () => verifyRefreshToken(fastify, "access-token"),
    /refresh inválido/,
  );
});

test("token purpose helpers identify each credential type", () => {
  assert.equal(isAccessToken({ tokenType: "access" }), true);
  assert.equal(isAccessToken({ tokenType: "refresh" }), false);
  assert.equal(isAccessToken(undefined), false);
  assert.equal(isRefreshToken({ tokenType: "refresh" }), true);
  assert.equal(isRefreshToken({ tokenType: "access" }), false);
  assert.equal(isRefreshToken(undefined), false);
});
