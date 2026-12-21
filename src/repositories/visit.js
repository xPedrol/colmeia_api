import { insertOnce } from "../utils/idempotency.js";

export default class VisitRepository {
  _db;
  constructor(db) {
    this._db = db;
  }

  async getAll(userId, year = new Date().getFullYear()) {
    const { rows } = await this._db.query(
      `SELECT *
       FROM visits
       WHERE user_id = $1
         AND EXTRACT(YEAR FROM date) = $2
       ORDER BY date DESC`,
      [userId, year],
    );
    return rows;
  }

  async getByApiary(apiaryId, userId, year = new Date().getFullYear()) {
    const { rows } = await this._db.query(
      `SELECT *
       FROM visits
       WHERE apiary_id = $1
         AND user_id = $2
         AND EXTRACT(YEAR FROM date) = $3
       ORDER BY date DESC`,
      [apiaryId, userId, year],
    );
    return rows;
  }

  async getById(id, userId, year = new Date().getFullYear()) {
    const { rows } = await this._db.query(
      `SELECT *
       FROM visits
       WHERE id = $1
         AND user_id = $2
         AND EXTRACT(YEAR FROM date) = $3`,
      [id, userId, year],
    );
    return rows[0] ?? null;
  }

  async create({
    apiary_id,
    date,
    new_swarm,
    new_honey_super,
    removed_swarm,
    removed_honey_super,
    note,
    image_link,
    user_id,
  }, clientId = null) {
    return insertOnce(this._db, {
      table: "visits",
      columns: [
        "apiary_id",
        "date",
        "new_swarm",
        "new_honey_super",
        "removed_swarm",
        "removed_honey_super",
        "note",
        "image_link",
      ],
      values: [
        apiary_id,
        date,
        new_swarm,
        new_honey_super,
        removed_swarm,
        removed_honey_super,
        note ?? null,
        image_link ?? null,
      ],
      userId: user_id,
      clientId,
    });
  }

  async update(
    id,
    userId,
    {
      apiary_id,
      date,
      new_swarm,
      new_honey_super,
      removed_swarm,
      removed_honey_super,
      note,
      image_link,
    },
  ) {
    const { rows } = await this._db.query(
      `UPDATE visits
       SET apiary_id = $1, date = $2, new_swarm = $3, new_honey_super = $4,
           removed_swarm = $5, removed_honey_super = $6, note = $7, image_link = $8
       WHERE id = $9 AND user_id = $10 RETURNING *`,
      [
        apiary_id,
        date,
        new_swarm,
        new_honey_super,
        removed_swarm,
        removed_honey_super,
        note ?? null,
        image_link ?? null,
        id,
        userId,
      ],
    );
    return rows[0] ?? null;
  }

  async delete(id, userId) {
    const { rowCount } = await this._db.query(
      "DELETE FROM visits WHERE id = $1 AND user_id = $2",
      [id, userId],
    );
    return rowCount > 0;
  }

  /** Only the id: whether this user owns the record, in any year. */
  async getOwn(id, userId) {
    const { rows } = await this._db.query(
      "SELECT id FROM visits WHERE id = $1 AND user_id = $2",
      [id, userId],
    );
    return rows[0] ?? null;
  }

  async updateImageLink(id, userId, imageLink) {
    const { rows } = await this._db.query(
      "UPDATE visits SET image_link = $1 WHERE id = $2 AND user_id = $3 RETURNING id",
      [imageLink, id, userId],
    );
    return rows[0] ?? null;
  }
}
