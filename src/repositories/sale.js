import { insertOnce } from "../utils/idempotency.js";

const SALE_COLUMNS = [
  "amount",
  "value",
  "date",
  "product",
  "customer_name",
  "payment_method",
  "payment_status",
];

export default class SaleRepository {
  _db;
  constructor(db) {
    this._db = db;
  }

  async getAll(userId, year = new Date().getFullYear(), status = null) {
    const params = [userId, year];
    let statusFilter = "";
    if (status) {
      params.push(status);
      statusFilter = "AND payment_status = $3";
    }
    const { rows } = await this._db.query(
      `SELECT *
       FROM sales
       WHERE user_id = $1
         AND EXTRACT(YEAR FROM date) = $2
         ${statusFilter}
       ORDER BY date DESC`,
      params,
    );
    return rows;
  }

  async getById(id, userId, year = new Date().getFullYear()) {
    const { rows } = await this._db.query(
      `SELECT *
       FROM sales
       WHERE id = $1
         AND user_id = $2
         AND EXTRACT(YEAR FROM date) = $3`,
      [id, userId, year],
    );
    return rows[0] ?? null;
  }

  async create(sale, userId, clientId = null) {
    return insertOnce(this._db, {
      table: "sales",
      columns: SALE_COLUMNS,
      values: SALE_COLUMNS.map((column) => sale[column]),
      userId,
      clientId,
    });
  }

  async update(id, userId, sale) {
    const assignments = SALE_COLUMNS.map(
      (column, index) => `${column} = $${index + 1}`,
    );
    const next = SALE_COLUMNS.length + 1;
    const { rows } = await this._db.query(
      `UPDATE sales
       SET ${assignments.join(", ")}
       WHERE id = $${next} AND user_id = $${next + 1} RETURNING *`,
      [...SALE_COLUMNS.map((column) => sale[column]), id, userId],
    );
    return rows[0] ?? null;
  }

  async updateStatus(id, userId, paymentStatus) {
    const { rows } = await this._db.query(
      `UPDATE sales
       SET payment_status = $1
       WHERE id = $2 AND user_id = $3 RETURNING *`,
      [paymentStatus, id, userId],
    );
    return rows[0] ?? null;
  }

  async delete(id, userId) {
    const { rowCount } = await this._db.query(
      "DELETE FROM sales WHERE id = $1 AND user_id = $2",
      [id, userId],
    );
    return rowCount > 0;
  }
}
