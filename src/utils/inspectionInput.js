export const STRENGTHS = [0, 50, 100];
export const BROOD_LEVELS = ["ausente", "irregular", "boa"];
export const FOOD_LEVELS = ["baixa", "media", "alta"];
export const TEMPERAMENTS = ["mansa", "nervosa", "agressiva"];
export const ISSUES = [
  "varroa",
  "traca",
  "formiga",
  "cria_ensacada",
  "loque",
  "besouro",
  "outro",
];

const NOTE_MAX = 2000;

const isBlank = (raw) => raw === undefined || raw === null || raw === "";

const pickOption = (raw, options) =>
  isBlank(raw) ? null : options.includes(raw) ? raw : undefined;

const pickBoolean = (raw) =>
  isBlank(raw) ? null : typeof raw === "boolean" ? raw : undefined;

/** Valida e normaliza o corpo de uma inspeção. Devolve `{ error }` quando inválido. */
export function normalizeInspectionInput(body = {}) {
  if (typeof body.date !== "string" || Number.isNaN(Date.parse(body.date))) {
    return { error: "Informe uma data válida." };
  }

  const strength = Number(body.strength);
  if (!STRENGTHS.includes(strength)) {
    return { error: "Força da colmeia inválida." };
  }

  const queen_seen = pickBoolean(body.queen_seen);
  if (queen_seen === undefined) return { error: "Valor inválido para rainha vista." };

  const eggs_seen = pickBoolean(body.eggs_seen);
  if (eggs_seen === undefined) return { error: "Valor inválido para postura." };

  const brood = pickOption(body.brood, BROOD_LEVELS);
  if (brood === undefined) return { error: "Situação da cria inválida." };

  const food_stores = pickOption(body.food_stores, FOOD_LEVELS);
  if (food_stores === undefined) return { error: "Nível de reservas inválido." };

  const temperament = pickOption(body.temperament, TEMPERAMENTS);
  if (temperament === undefined) return { error: "Temperamento inválido." };

  const rawIssues = isBlank(body.issues) ? [] : body.issues;
  if (!Array.isArray(rawIssues) || rawIssues.some((issue) => !ISSUES.includes(issue))) {
    return { error: "Problema sanitário inválido." };
  }

  const trimmedNote = typeof body.note === "string" ? body.note.trim() : "";

  return {
    date: body.date,
    strength,
    queen_seen,
    eggs_seen,
    brood,
    food_stores,
    temperament,
    issues: [...new Set(rawIssues)],
    note: trimmedNote ? trimmedNote.slice(0, NOTE_MAX) : null,
  };
}
