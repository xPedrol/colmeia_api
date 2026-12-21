import fp from "fastify-plugin";
import { isAccessToken } from "./utils/authTokens.js";

async function middlewares(fastify) {
  fastify.addHook("preHandler", async (request, reply) => {
    if (request.routeOptions.url?.startsWith("/auth")) return;
    if (
      request.method === "GET" &&
      ["/apiaries/:id/image", "/visits/:id/image"].includes(
        request.routeOptions.url,
      )
    )
      return;
    try {
      await request.jwtVerify();
      if (!isAccessToken(request.user)) {
        throw new Error("Token de acesso inválido");
      }
    } catch {
      return reply.code(401).send({ error: "Token inválido ou ausente" });
    }
  });
}

export default fp(middlewares);
