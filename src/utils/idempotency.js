const KEY_PATTERN = /^[A-Za-z0-9-]{8,64}$/;

/** Chave enviada pelo app para que reenvios (ex.: fila offline) não dupliquem registros. */
export function readIdempotencyKey(request) {
  const key = request.headers?.["idempotency-key"];
  return typeof key === "string" && KEY_PATTERN.test(key) ? key : null;
}

/**
 * INSERT que respeita a chave de idempotência: se (user_id, client_id) já existe,
 * devolve o registro gravado antes em vez de criar outro.
 * `table` e `columns` vêm sempre do código, nunca da requisição.
 */
export async function insertOnce(db, { table, columns, values, userId, clientId }) {
  const allColumns = [...columns, "user_id", "client_id"];
  const placeholders = allColumns.map((_, index) => `$${index + 1}`);
  const { rows } = await db.query(
    `INSERT INTO ${table} (${allColumns.join(", ")})
     VALUES (${placeholders.join(", ")})
     ON CONFLICT (user_id, client_id) WHERE client_id IS NOT NULL DO NOTHING
     RETURNING *`,
    [...values, userId, clientId],
  );
  if (rows[0]) return { row: rows[0], created: true };

  const existing = await db.query(
    `SELECT * FROM ${table} WHERE user_id = $1 AND client_id = $2`,
    [userId, clientId],
  );
  return { row: existing.rows[0], created: false };
}
