import ApiaryRepository from "./repositories/apiary.js";
import ExpenseCategoryRepository from "./repositories/expenseCategory.js";
import ExpenseRepository from "./repositories/expense.js";
import SaleRepository from "./repositories/sale.js";
import UserRepository from "./repositories/user.js";
import VisitRepository from "./repositories/visit.js";
import ColmeiaRepository from "./repositories/colmeia.js";
import InspectionRepository from "./repositories/inspection.js";
import { comparePassword, hashPassword } from "./utils/bcrypt.js";
import DashboardRepository from "./repositories/dashboard.js";
import MailService from "./services/mail.js";
import { NewsScrapper } from "./services/newsScrapper.js";
import { generateUserSummaryPdf } from "./services/pdfService.js";
import { buildUserWorkbook } from "./services/xlsxService.js";
import {
  compressImage,
  deleteFromSupabase,
  getApiaryImageUrl,
  uploadToSupabase,
} from "./services/imageService.js";
import {
  compareResetCode,
  generateResetCode,
  getResetCodeExpiryDate,
  hashResetCode,
  isResetCodeExpired,
  MAX_RESET_CODE_ATTEMPTS,
} from "./utils/passwordResetCode.js";
import { OAuth2Client } from "google-auth-library";
import {
  issueAuthTokens,
  verifyRefreshToken,
} from "./utils/authTokens.js";
import { normalizeApiaryCoordinates } from "./utils/apiaryCoordinates.js";
import { readIdempotencyKey } from "./utils/idempotency.js";
import { normalizeSaleInput, PAYMENT_STATUSES } from "./utils/saleInput.js";
import { normalizeInspectionInput } from "./utils/inspectionInput.js";

const toPublicUser = ({ id, name, email, created_at, google_auth }) => ({
  id,
  name,
  email,
  created_at,
  google_auth,
});

export default async function routes(fastify) {
  const getYearFromBody = (request) => {
    const parsedYear = Number.parseInt(
      request?.body?.year || request?.query?.year,
      10,
    );
    if (Number.isInteger(parsedYear) && parsedYear > 0) {
      return parsedYear;
    }
    return new Date().getFullYear();
  };

  const mailService = new MailService({
    host: fastify.config.SMTP_HOST,
    port: fastify.config.SMTP_PORT,
    user: fastify.config.SMTP_USER,
    pass: fastify.config.SMTP_PASS,
    from: fastify.config.SMTP_FROM,
  });

  const userRepo = new UserRepository(fastify.pg, mailService);
  const apiaryRepo = new ApiaryRepository(fastify.pg);
  const colmeiaRepo = new ColmeiaRepository(fastify.pg);
  const inspectionRepo = new InspectionRepository(fastify.pg);
  const visitRepo = new VisitRepository(fastify.pg);
  const expenseCategoryRepo = new ExpenseCategoryRepository(fastify.pg);
  const expenseRepo = new ExpenseRepository(fastify.pg);
  const saleRepo = new SaleRepository(fastify.pg);
  const dashboardRepo = new DashboardRepository(fastify.pg);
  const newsScrapper = new NewsScrapper(
    "https://globorural.globo.com/ultimas-noticias/",
    "https://revistacultivar.com.br/noticias?categoria=apicultura",
    "https://ecoa.org.br/tag/apicultura/",
  );

  fastify.get("/", async (request, reply) => {
    return { message: "Colmeia API is running!" };
  });

  // ─── DASHBOARD ────────────────────────────────────────────────────────────
  fastify.get("/dashboard/apiary-yearly-stats", async (request, reply) => {
    const year = getYearFromBody(request);
    const stats = await dashboardRepo.getApiaryYearlyStats(
      request.user.id,
      year,
    );
    return reply.code(200).send(stats);
  });

  fastify.get("/dashboard/summary", async (request, reply) => {
    const year = getYearFromBody(request);
    const summary = await dashboardRepo.getSummary(request.user.id, year);
    return reply.code(201).send(summary);
  });

  fastify.get("/dashboard/monthly-summary", async (request, reply) => {
    const year = getYearFromBody(request);
    const summary = await dashboardRepo.getMonthlySummary(
      request.user.id,
      year,
    );
    return reply.code(201).send(summary);
  });

  fastify.get("/dashboard/expenses-by-category", async (request, reply) => {
    const year = getYearFromBody(request);
    const summary = await dashboardRepo.getExpensesByCategory(
      request.user.id,
      year,
    );
    return reply.code(200).send(summary);
  });

  fastify.get("/dashboard/monthly-visits", async (request, reply) => {
    const year = getYearFromBody(request);
    const summary = await dashboardRepo.getMonthlyVisits(request.user.id, year);
    return reply.code(201).send(summary);
  });

  fastify.get("/dashboard/sales-summary", async (request, reply) => {
    const year = getYearFromBody(request);
    const summary = await dashboardRepo.getSalesSummary(request.user.id, year);
    return reply.code(201).send(summary);
  });

  // ─── AUTH ──────────────────────────────────────────────────────────────────

  fastify.post("/auth/register", async (request, reply) => {
    const { name, email, password } = request.body;
    const existing = await userRepo.getUserByEmail(email);
    if (existing) return reply.code(409).send({ error: "Email já cadastrado" });
    const hashedPassword = await hashPassword(password);
    const user = await userRepo.createUser(name, email, hashedPassword);
    const tokens = issueAuthTokens(fastify, user);
    return reply.code(201).send({
      ...tokens,
      user: { id: user.id, name: user.name, email: user.email },
    });
  });

  fastify.post("/auth/login", async (request, reply) => {
    const { email, password } = request.body;
    const user = await userRepo.getUserByEmail(email);
    if (!user) return reply.code(403).send({ error: "Credenciais inválidas" });
    const isPasswordValid = await comparePassword(password, user.password);
    if (!isPasswordValid)
      return reply.code(403).send({ error: "Credenciais inválidas" });

    const tokens = issueAuthTokens(fastify, user);
    return reply.send({
      ...tokens,
      user: { id: user.id, name: user.name, email: user.email },
    });
  });

  fastify.post("/auth/google", async (request, reply) => {
    const { idToken } = request.body;
    if (!idToken)
      return reply.code(400).send({ error: "ID token obrigatório" });

    try {
      const client = new OAuth2Client();
      const ticket = await client.verifyIdToken({
        idToken,
        audience: fastify.config.GOOGLE_CLIENT_ID || undefined,
      });
      const payload = ticket.getPayload();
      if (!payload?.email)
        return reply.code(400).send({ error: "Token do Google inválido" });

      const { email, name } = payload;
      let user = await userRepo.getUserByEmail(email);
      if (!user) {
        user = await userRepo.createUserFromGoogle(name || email, email);
      } else if (!user.google_auth) {
        return reply.code(409).send({
          error: "Conta criada com e-mail e senha. Use seu login normal.",
        });
      }

      const tokens = issueAuthTokens(fastify, user);
      return reply.send({
        ...tokens,
        user: { id: user.id, name: user.name, email: user.email },
      });
    } catch (err) {
      fastify.log.error(err);
      return reply.code(400).send({ error: "Token do Google inválido" });
    }
  });

  fastify.post("/auth/refresh", async (request, reply) => {
    const { refreshToken } = request.body ?? {};

    try {
      if (!refreshToken) throw new Error("Refresh token ausente");

      const payload = verifyRefreshToken(fastify, refreshToken);
      const user = await userRepo.getUserById(payload.id);
      if (!user) throw new Error("Usuário do refresh token não existe");

      return reply.send(issueAuthTokens(fastify, user));
    } catch {
      return reply.code(401).send({ error: "Refresh token inválido" });
    }
  });

  fastify.post("/auth/request-password-reset", async (request, reply) => {
    const { email } = request.body;
    const user = await userRepo.getUserByEmail(email);
    if (!user)
      return reply
        .code(404)
        .send({ error: "Usuário com esse email não encontrado" });
    const code = generateResetCode();
    const codeHash = await hashResetCode(code);
    const expiresAt = getResetCodeExpiryDate();

    await userRepo.setPasswordResetCode(email, codeHash, expiresAt);

    await userRepo.sendResetPasswordEmail(email, code);
    return reply.send({ message: "Email de redefinição enviado" });
  });

  fastify.post("/auth/reset-password", async (request, reply) => {
    const { email, code, newPassword } = request.body;
    const user = await userRepo.getUserByEmail(email);
    if (!user)
      return reply
        .code(404)
        .send({ error: "Usuário com esse email não encontrado" });

    const resetCodeHash = user.reset_code_hash;
    const resetCodeExpiresAt = user.reset_code_expires_at;
    const resetCodeAttempts = user.reset_code_attempts ?? 0;

    if (!resetCodeHash || !resetCodeExpiresAt) {
      return reply.code(400).send({ error: "Código inválido ou expirado" });
    }

    if (resetCodeAttempts >= MAX_RESET_CODE_ATTEMPTS) {
      return reply.code(429).send({
        error: "Limite de tentativas excedido. Solicite um novo código.",
      });
    }

    if (isResetCodeExpired(resetCodeExpiresAt)) {
      await userRepo.clearPasswordResetCode(email);
      return reply.code(400).send({ error: "Código inválido ou expirado" });
    }

    const isCodeValid = await compareResetCode(code, resetCodeHash);
    if (!isCodeValid) {
      await userRepo.incrementResetCodeAttempts(email);
      return reply.code(400).send({ error: "Código inválido ou expirado" });
    }

    const hashedPassword = await hashPassword(newPassword);
    await userRepo.resetPassword(email, hashedPassword);
    await userRepo.clearPasswordResetCode(email);

    return reply.send({ message: "Senha redefinida com sucesso" });
  });

  // ─── USERS ─────────────────────────────────────────────────────────────────

  // Each user only reaches their own account; any other id looks nonexistent.
  const isOwnAccount = (request) => request.params.id === request.user.id;

  fastify.get("/users/:id", async (request, reply) => {
    const user = isOwnAccount(request)
      ? await userRepo.getUserById(request.user.id)
      : null;
    if (!user) return reply.code(404).send({ error: "Usuário não encontrado" });
    return toPublicUser(user);
  });

  fastify.put("/users/:id", async (request, reply) => {
    const current = isOwnAccount(request)
      ? await userRepo.getUserById(request.user.id)
      : null;
    if (!current)
      return reply.code(404).send({ error: "Usuário não encontrado" });

    const { name, email, password } = request.body ?? {};
    const isInvalid = [name, email, password].some(
      (field) =>
        field !== undefined && (typeof field !== "string" || !field.trim()),
    );
    if (isInvalid)
      return reply.code(400).send({ error: "Nome, email ou senha inválidos" });

    // The table has no unique index on email, so the check has to happen here.
    if (email !== undefined && email !== current.email) {
      const existing = await userRepo.getUserByEmail(email);
      if (existing)
        return reply.code(409).send({ error: "Email já cadastrado" });
    }

    const user = await userRepo.updateUser(
      current.id,
      name ?? current.name,
      email ?? current.email,
      password === undefined ? current.password : await hashPassword(password),
    );
    if (!user) return reply.code(404).send({ error: "Usuário não encontrado" });
    return toPublicUser(user);
  });

  fastify.delete("/users/:id", async (request, reply) => {
    const deleted =
      isOwnAccount(request) && (await userRepo.deleteUser(request.user.id));
    if (!deleted)
      return reply.code(404).send({ error: "Usuário não encontrado" });
    return reply.code(204).send();
  });

  // ─── APIARIES ──────────────────────────────────────────────────────────────

  fastify.get("/apiaries", async (request, reply) => {
    const year = getYearFromBody(request);
    return apiaryRepo.getAll(request.user.id, year);
  });

  fastify.get("/apiaries/review-status", async (request) => {
    return apiaryRepo.getReviewStatus(request.user.id);
  });

  fastify.get("/apiaries/:id", async (request, reply) => {
    const year = getYearFromBody(request);
    const apiary = await apiaryRepo.getById(
      request.params.id,
      request.user.id,
      year,
    );
    if (!apiary)
      return reply.code(404).send({ error: "Apiário não encontrado" });
    return apiary;
  });

  fastify.post("/apiaries", async (request, reply) => {
    const {
      name,
      location,
      swarm,
      honey_super,
      predominant_bloom,
      beeType,
      image_link,
      apiaryStrength,
      floweringStrength,
    } = request.body;

    const coordinates = normalizeApiaryCoordinates(request.body);
    if (coordinates.error) {
      return reply.code(400).send({ error: coordinates.error });
    }

    const apiary = await apiaryRepo.create({
      name,
      location,
      swarm,
      honey_super,
      predominant_bloom,
      beeType,
      image_link,
      apiaryStrength,
      floweringStrength,
      latitude: coordinates.latitude,
      longitude: coordinates.longitude,
      user_id: request.user.id,
    });
    return reply.code(201).send(apiary);
  });

  fastify.put("/apiaries/:id", async (request, reply) => {
    const {
      name,
      location,
      swarm,
      honey_super,
      predominant_bloom,
      beeType,
      image_link,
      apiaryStrength,
      floweringStrength,
    } = request.body;

    const coordinates = normalizeApiaryCoordinates(request.body);
    if (coordinates.error) {
      return reply.code(400).send({ error: coordinates.error });
    }

    const apiary = await apiaryRepo.update(request.params.id, request.user.id, {
      name,
      location,
      swarm,
      honey_super,
      predominant_bloom,
      beeType,
      image_link,
      apiaryStrength,
      floweringStrength,
      coordinatesProvided: coordinates.provided,
      latitude: coordinates.latitude,
      longitude: coordinates.longitude,
    });
    if (!apiary)
      return reply.code(404).send({ error: "Apiário não encontrado" });
    return apiary;
  });

  fastify.put("/apiaries/:id/strengths", async (request, reply) => {
    const { apiaryStrength, floweringStrength } = request.body;
    const apiary = await apiaryRepo.updateStrengths(
      request.params.id,
      request.user.id,
      { apiaryStrength, floweringStrength },
    );
    if (!apiary)
      return reply.code(404).send({ error: "Apiário não encontrado" });
    return apiary;
  });

  fastify.delete("/apiaries/:id", async (request, reply) => {
    const deleted = await apiaryRepo.delete(request.params.id, request.user.id);
    if (!deleted)
      return reply.code(404).send({ error: "Apiário não encontrado" });
    return reply.code(204).send();
  });

  // ─── COLMEIAS ───────────────────────────────────────────────────────────────

  fastify.get("/colmeias", async (request, reply) => {
    const { apiary_id } = request.query;
    if (apiary_id) return colmeiaRepo.getByApiary(apiary_id, request.user.id);
    return colmeiaRepo.getAll(request.user.id);
  });

  fastify.get("/colmeias/:id", async (request, reply) => {
    const colmeia = await colmeiaRepo.getById(
      request.params.id,
      request.user.id,
    );
    if (!colmeia)
      return reply.code(404).send({ error: "Colmeia não encontrada" });
    return colmeia;
  });

  fastify.post("/colmeias", async (request, reply) => {
    const {
      colmeia_type,
      type,
      name,
      apiary_id,
      acquisition_date,
      location,
      strength,
      description,
    } = request.body;
    const finalColmeiaType = colmeia_type ?? type;

    const colmeia = await colmeiaRepo.create({
      name,
      colmeia_type: finalColmeiaType,
      apiary_id,
      acquisition_date,
      location,
      strength,
      description,
      user_id: request.user.id,
    });
    return reply.code(201).send(colmeia);
  });

  fastify.put("/colmeias/:id", async (request, reply) => {
    const {
      colmeia_type,
      type,
      name,
      apiary_id,
      acquisition_date,
      location,
      strength,
      description,
    } = request.body;
    const finalColmeiaType = colmeia_type ?? type;
    const colmeia = await colmeiaRepo.update(
      request.params.id,
      request.user.id,
      {
        name,
        colmeia_type: finalColmeiaType,
        apiary_id,
        acquisition_date,
        location,
        strength,
        description,
      },
    );
    if (!colmeia)
      return reply.code(404).send({ error: "Colmeia não encontrada" });
    return colmeia;
  });

  fastify.delete("/colmeias/:id", async (request, reply) => {
    const deleted = await colmeiaRepo.delete(
      request.params.id,
      request.user.id,
    );
    if (!deleted)
      return reply.code(404).send({ error: "Colmeia não encontrada" });
    return reply.code(204).send();
  });

  // ─── INSPEÇÕES DE COLMEIA ─────────────────────────────────────────────────

  fastify.get("/colmeias/:id/inspections", async (request, reply) => {
    const colmeia = await colmeiaRepo.getById(request.params.id, request.user.id);
    if (!colmeia)
      return reply.code(404).send({ error: "Colmeia não encontrada" });
    return inspectionRepo.listByColmeia(colmeia.id, request.user.id);
  });

  fastify.post("/colmeias/:id/inspections", async (request, reply) => {
    const input = normalizeInspectionInput(request.body);
    if (input.error) return reply.code(400).send({ error: input.error });
    const colmeia = await colmeiaRepo.getById(request.params.id, request.user.id);
    if (!colmeia)
      return reply.code(404).send({ error: "Colmeia não encontrada" });
    const { row, created } = await inspectionRepo.create(
      colmeia.id,
      input,
      request.user.id,
      readIdempotencyKey(request),
    );
    return reply.code(created ? 201 : 200).send(row);
  });

  fastify.get("/inspections/:id", async (request, reply) => {
    const inspection = await inspectionRepo.getById(
      request.params.id,
      request.user.id,
    );
    if (!inspection)
      return reply.code(404).send({ error: "Inspeção não encontrada" });
    return inspection;
  });

  fastify.put("/inspections/:id", async (request, reply) => {
    const input = normalizeInspectionInput(request.body);
    if (input.error) return reply.code(400).send({ error: input.error });
    const inspection = await inspectionRepo.update(
      request.params.id,
      request.user.id,
      input,
    );
    if (!inspection)
      return reply.code(404).send({ error: "Inspeção não encontrada" });
    return inspection;
  });

  fastify.delete("/inspections/:id", async (request, reply) => {
    const deleted = await inspectionRepo.delete(
      request.params.id,
      request.user.id,
    );
    if (!deleted)
      return reply.code(404).send({ error: "Inspeção não encontrada" });
    return reply.code(204).send();
  });

  // ─── VISITS ────────────────────────────────────────────────────────────────

  fastify.get("/visits", async (request, reply) => {
    const year = getYearFromBody(request);
    const { apiary_id } = request.query;
    if (apiary_id)
      return visitRepo.getByApiary(apiary_id, request.user.id, year);
    return visitRepo.getAll(request.user.id, year);
  });

  fastify.get("/visits/:id", async (request, reply) => {
    const year = getYearFromBody(request);
    const visit = await visitRepo.getById(
      request.params.id,
      request.user.id,
      year,
    );
    if (!visit) return reply.code(404).send({ error: "Visita não encontrada" });
    return visit;
  });

  fastify.post("/visits", async (request, reply) => {
    const { row, created } = await visitRepo.create(
      { ...request.body, user_id: request.user.id },
      readIdempotencyKey(request),
    );
    return reply.code(created ? 201 : 200).send(row);
  });

  fastify.put("/visits/:id", async (request, reply) => {
    const visit = await visitRepo.update(
      request.params.id,
      request.user.id,
      request.body,
    );
    if (!visit) return reply.code(404).send({ error: "Visita não encontrada" });
    return visit;
  });

  fastify.delete("/visits/:id", async (request, reply) => {
    const deleted = await visitRepo.delete(request.params.id, request.user.id);
    if (!deleted)
      return reply.code(404).send({ error: "Visita não encontrada" });
    return reply.code(204).send();
  });

  // ─── PHOTOS ────────────────────────────────────────────────────────────────

  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  // The photo of an apiary or a visit: one file per record, replaced in place.
  // Reading needs no token (the app shows it by URL); writing checks the owner.
  const photoRoutes = (resource, repo, storagePrefix, notFound) => {
    const storageKey = (id) => `${storagePrefix}${id}`;
    const ownRecord = async (request) =>
      UUID.test(request.params.id)
        ? repo.getOwn(request.params.id, request.user.id)
        : null;

    fastify.get(`/${resource}/:id/image`, async (request, reply) => {
      if (!UUID.test(request.params.id))
        return reply.code(404).send({ error: "Imagem não encontrada" });
      const { v } = request.query;
      const version = typeof v === "string" ? `?v=${encodeURIComponent(v)}` : "";
      const response = await fetch(
        `${getApiaryImageUrl(storageKey(request.params.id))}${version}`,
      );
      if (!response.ok)
        return reply.code(404).send({ error: "Imagem não encontrada" });
      const buffer = await response.arrayBuffer();
      reply.header("Content-Type", "image/jpeg");
      // Each upload gets a new ?v=, so a cached version never goes stale.
      reply.header("Cache-Control", "public, max-age=86400");
      return reply.send(Buffer.from(buffer));
    });

    fastify.post(`/${resource}/:id/image`, async (request, reply) => {
      if (!(await ownRecord(request)))
        return reply.code(404).send({ error: notFound });

      const data = await request.file();
      if (!data) return reply.code(400).send({ error: "Nenhuma imagem enviada" });

      const compressed = await compressImage(await data.toBuffer());
      await uploadToSupabase(storageKey(request.params.id), compressed);

      const baseUrl =
        fastify.config.APP_URL || `${request.protocol}://${request.host}`;
      const url = `${baseUrl}/${resource}/${request.params.id}/image?v=${Date.now()}`;
      await repo.updateImageLink(request.params.id, request.user.id, url);
      return reply.code(200).send({ url });
    });

    fastify.delete(`/${resource}/:id/image`, async (request, reply) => {
      if (!(await ownRecord(request)))
        return reply.code(404).send({ error: notFound });

      await deleteFromSupabase(storageKey(request.params.id));
      await repo.updateImageLink(request.params.id, request.user.id, null);
      return reply.code(204).send();
    });
  };

  photoRoutes("apiaries", apiaryRepo, "", "Apiário não encontrado");
  photoRoutes("visits", visitRepo, "visits/", "Visita não encontrada");

  // ─── EXPENSE CATEGORIES ────────────────────────────────────────────────────

  fastify.get("/expense-categories", async (request, reply) => {
    return expenseCategoryRepo.getAll(request.user.id);
  });

  fastify.get("/expense-categories/:id", async (request, reply) => {
    const cat = await expenseCategoryRepo.getById(
      request.params.id,
      request.user.id,
    );
    if (!cat)
      return reply.code(404).send({ error: "Categoria não encontrada" });
    return cat;
  });

  fastify.post("/expense-categories", async (request, reply) => {
    const cat = await expenseCategoryRepo.create({
      ...request.body,
      user_id: request.user.id,
    });
    return reply.code(201).send(cat);
  });

  fastify.put("/expense-categories/:id", async (request, reply) => {
    const cat = await expenseCategoryRepo.update(
      request.params.id,
      request.user.id,
      request.body,
    );
    if (!cat)
      return reply.code(404).send({ error: "Categoria não encontrada" });
    return cat;
  });

  fastify.delete("/expense-categories/:id", async (request, reply) => {
    try {
      const deleted = await expenseCategoryRepo.delete(
        request.params.id,
        request.user.id,
      );
      if (!deleted)
        return reply.code(404).send({ error: "Categoria não encontrada" });
      return reply.code(204).send();
    } catch (err) {
      // 23503 = violação de chave estrangeira (categoria com gastos vinculados)
      if (err.code === "23503") {
        return reply
          .code(400)
          .send({ error: "Categoria possui gastos vinculados" });
      }
      throw err;
    }
  });

  // ─── EXPENSES ──────────────────────────────────────────────────────────────

  fastify.get("/expenses", async (request, reply) => {
    const year = getYearFromBody(request);
    return expenseRepo.getAll(request.user.id, year);
  });

  fastify.get("/expenses/:id", async (request, reply) => {
    const year = getYearFromBody(request);
    const expense = await expenseRepo.getById(
      request.params.id,
      request.user.id,
      year,
    );
    if (!expense)
      return reply.code(404).send({ error: "Gasto não encontrado" });
    return expense;
  });

  fastify.post("/expenses", async (request, reply) => {
    const { row, created } = await expenseRepo.create(
      { ...request.body, user_id: request.user.id },
      readIdempotencyKey(request),
    );
    return reply.code(created ? 201 : 200).send(row);
  });

  fastify.put("/expenses/:id", async (request, reply) => {
    const expense = await expenseRepo.update(
      request.params.id,
      request.user.id,
      request.body,
    );
    if (!expense)
      return reply.code(404).send({ error: "Gasto não encontrado" });
    return expense;
  });

  fastify.delete("/expenses/:id", async (request, reply) => {
    const deleted = await expenseRepo.delete(
      request.params.id,
      request.user.id,
    );
    if (!deleted)
      return reply.code(404).send({ error: "Gasto não encontrado" });
    return reply.code(204).send();
  });

  // ─── SALES ───────────────────────────────────────────────────────────────

  fastify.get("/sales", async (request, reply) => {
    const year = getYearFromBody(request);
    const { status } = request.query ?? {};
    if (status !== undefined && !PAYMENT_STATUSES.includes(status)) {
      return reply.code(400).send({ error: "Status de pagamento inválido." });
    }
    return saleRepo.getAll(request.user.id, year, status ?? null);
  });

  fastify.get("/sales/:id", async (request, reply) => {
    const year = getYearFromBody(request);
    const sale = await saleRepo.getById(
      request.params.id,
      request.user.id,
      year,
    );
    if (!sale) return reply.code(404).send({ error: "Venda não encontrada" });
    return sale;
  });

  fastify.post("/sales", async (request, reply) => {
    const input = normalizeSaleInput(request.body);
    if (input.error) return reply.code(400).send({ error: input.error });
    const { row, created } = await saleRepo.create(
      input,
      request.user.id,
      readIdempotencyKey(request),
    );
    return reply.code(created ? 201 : 200).send(row);
  });

  fastify.put("/sales/:id", async (request, reply) => {
    // Sem esses campos, os padrões do cadastro voltariam uma venda pendente para "recebido".
    if (!request.body?.product || !request.body?.payment_status) {
      return reply
        .code(400)
        .send({ error: "Informe o produto e o status de pagamento da venda." });
    }
    const input = normalizeSaleInput(request.body);
    if (input.error) return reply.code(400).send({ error: input.error });
    const sale = await saleRepo.update(
      request.params.id,
      request.user.id,
      input,
    );
    if (!sale) return reply.code(404).send({ error: "Venda não encontrada" });
    return sale;
  });

  fastify.patch("/sales/:id/status", async (request, reply) => {
    const { payment_status } = request.body ?? {};
    if (!PAYMENT_STATUSES.includes(payment_status)) {
      return reply.code(400).send({ error: "Status de pagamento inválido." });
    }
    const sale = await saleRepo.updateStatus(
      request.params.id,
      request.user.id,
      payment_status,
    );
    if (!sale) return reply.code(404).send({ error: "Venda não encontrada" });
    return sale;
  });

  fastify.delete("/sales/:id", async (request, reply) => {
    const deleted = await saleRepo.delete(request.params.id, request.user.id);
    if (!deleted)
      return reply.code(404).send({ error: "Venda não encontrada" });
    return reply.code(204).send();
  });

  // ─── NEWS ──────────────────────────────────────────────────────────────────

  fastify.get("/news", async (request, reply) => {
    const news = await newsScrapper.getNews();
    return reply.send(news);
  });

  fastify.get("/export/user-summary", async (request, reply) => {
    try {
      const buffer = await generateUserSummaryPdf({
        userRepo,
        dashboardRepo,
        apiaryRepo,
        colmeiaRepo,
        expenseRepo,
        saleRepo,
        userId: request.user.id,
        year: getYearFromBody(request),
      });
      // If client accepts PDF, return binary PDF; otherwise return base64 JSON
      const accept = request.headers["accept"] || "";
      if (accept.includes("application/pdf")) {
        reply.header("Content-Type", "application/pdf");
        reply.header(
          "Content-Disposition",
          `attachment; filename="favo-relatorio-${getYearFromBody(request)}.pdf"`,
        );
        return reply.send(buffer);
      }

      const base64 = buffer.toString("base64");
      return reply.send({ base64 });
    } catch (err) {
      request.log.error(err);
      return reply.code(500).send({ error: "Erro ao gerar PDF" });
    }
  });

  fastify.get("/export/user-data.xlsx", async (request, reply) => {
    const userId = request.user.id;
    const year = getYearFromBody(request);
    const [apiaries, visits, expenses, sales] = await Promise.all([
      apiaryRepo.getAll(userId, year),
      visitRepo.getAll(userId, year),
      expenseRepo.getAll(userId, year),
      saleRepo.getAll(userId, year),
    ]);
    const workbook = buildUserWorkbook({ apiaries, visits, expenses, sales });
    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    reply.header(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    reply.header("Content-Disposition", `attachment; filename="favo-${year}.xlsx"`);
    return reply.send(buffer);
  });

  // NOTE: /export/user-summary/download removed. Clients should call
  // /export/user-summary with Authorization header to receive PDF/base64.
}
