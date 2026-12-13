import { insertOnce } from "../utils/idempotency.js";

const INSPECTION_COLUMNS = [
  "colmeia_id",
  "date",
  "strength",
  "queen_seen",
  "eggs_seen",
  "brood",
  "food_stores",
  "temperament",
  "issues",
  "note",
];

const EDITABLE_COLUMNS = INSPECTION_COLUMNS.filter(
  (column) => column !== "colmeia_id",
);

export default class InspectionRepository {
  _db;

  constructor(db) {
    this._db = db;
  }

  async listByColmeia(colmeiaId, userId) {
    const { rows } = await this._db.query(
      `SELECT *
       FROM hive_inspections
       WHERE colmeia_id = $1 AND user_id = $2
       ORDER BY date DESC, created_at DESC`,
      [colmeiaId, userId],
    );
    return rows;
  }

  async getById(id, userId) {
    const { rows } = await this._db.query(
      "SELECT * FROM hive_inspections WHERE id = $1 AND user_id = $2",
      [id, userId],
    );
    return rows[0] ?? null;
  }

  async create(colmeiaId, inspection, userId, clientId = null) {
    const row = { ...inspection, colmeia_id: colmeiaId };
    const result = await insertOnce(this._db, {
      table: "hive_inspections",
      columns: INSPECTION_COLUMNS,
      values: INSPECTION_COLUMNS.map((column) => row[column]),
      userId,
      clientId,
    });
    if (result.created) await this.syncColmeiaStrength(colmeiaId, userId);
    return result;
  }

  async update(id, userId, inspection) {
    const assignments = EDITABLE_COLUMNS.map(
      (column, index) => `${column} = $${index + 1}`,
    );
    const next = EDITABLE_COLUMNS.length + 1;
    const { rows } = await this._db.query(
      `UPDATE hive_inspections
       SET ${assignments.join(", ")}
       WHERE id = $${next} AND user_id = $${next + 1}
       RETURNING *`,
      [...EDITABLE_COLUMNS.map((column) => inspection[column]), id, userId],
    );
    const updated = rows[0] ?? null;
    if (updated) await this.syncColmeiaStrength(updated.colmeia_id, userId);
    return updated;
  }

  async delete(id, userId) {
    const { rows } = await this._db.query(
      `DELETE FROM hive_inspections
       WHERE id = $1 AND user_id = $2
       RETURNING colmeia_id`,
      [id, userId],
    );
    if (!rows[0]) return false;
    await this.syncColmeiaStrength(rows[0].colmeia_id, userId);
    return true;
  }

  /** A força exibida na colmeia acompanha a inspeção mais recente. */
  async syncColmeiaStrength(colmeiaId, userId) {
    await this._db.query(
      `UPDATE colmeias
       SET strength = latest.strength
       FROM (
         SELECT strength
         FROM hive_inspections
         WHERE colmeia_id = $1 AND user_id = $2
         ORDER BY date DESC, created_at DESC
         LIMIT 1
       ) AS latest
       WHERE colmeias.id = $1`,
      [colmeiaId, userId],
    );
  }
}
