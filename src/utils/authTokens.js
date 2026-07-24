const DEFAULT_ACCESS_TOKEN_EXPIRES_IN = "15m";
const DEFAULT_REFRESH_TOKEN_EXPIRES_IN = "30d";

function getRefreshSecret(fastify) {
  return fastify.config.JWT_REFRESH_SECRET || fastify.config.JWT_SECRET;
}

export function issueAuthTokens(fastify, user) {
  const payload = { id: user.id, email: user.email };

  return {
    token: fastify.jwt.sign(
      { ...payload, tokenType: "access" },
      {
        expiresIn:
          fastify.config.JWT_ACCESS_EXPIRES_IN ||
          DEFAULT_ACCESS_TOKEN_EXPIRES_IN,
      },
    ),
    refreshToken: fastify.jwt.sign(
      { ...payload, tokenType: "refresh" },
      {
        expiresIn:
          fastify.config.JWT_REFRESH_EXPIRES_IN ||
          DEFAULT_REFRESH_TOKEN_EXPIRES_IN,
        key: getRefreshSecret(fastify),
      },
    ),
  };
}

export function verifyRefreshToken(fastify, token) {
  const payload = fastify.jwt.verify(token, {
    key: getRefreshSecret(fastify),
  });

  if (!payload || payload.tokenType !== "refresh") {
    throw new Error("Token de refresh inválido");
  }

  return payload;
}

export function isAccessToken(payload) {
  return payload?.tokenType === "access";
}

export function isRefreshToken(payload) {
  return payload?.tokenType === "refresh";
}
