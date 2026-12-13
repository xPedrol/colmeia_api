import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import { buildUserWorkbook } from "../src/services/xlsxService.js";

const data = {
  apiaries: [
    { id: "a1", name: "Serra", location: "Sítio", swarm: 4, honey_super: 2, total_visits: "3", last_visit_date: "2026-11-01" },
  ],
  visits: [
    { apiary_id: "a1", date: "2026-11-01T03:00:00Z", new_swarm: 1, removed_swarm: 0, new_honey_super: 2, removed_honey_super: 1, note: "Rainha vista" },
  ],
  expenses: [
    { date: "2026-10-02T03:00:00Z", category_name: "Gasolina", description: "Ida", value: "50.5" },
  ],
  sales: [
    { date: "2026-12-01T03:00:00Z", product: "mel", customer_name: "Zé", amount: "2", value: "30", payment_method: "pix", payment_status: "pendente" },
    { date: "2026-12-02T03:00:00Z", amount: "1", value: "40" },
  ],
};

const headers = (sheet) => sheet.getRow(1).values.slice(1);

test("cria as quatro abas na ordem esperada", () => {
  const workbook = buildUserWorkbook(data);
  assert.deepEqual(
    workbook.worksheets.map((sheet) => sheet.name),
    ["Apiários", "Visitas", "Gastos", "Vendas"],
  );
});

test("aba Vendas traz produto, cliente, status e total calculado", () => {
  const sheet = buildUserWorkbook(data).getWorksheet("Vendas");
  assert.deepEqual(headers(sheet), [
    "Data", "Produto", "Cliente", "Quantidade", "Preço unitário", "Total", "Pagamento", "Status",
  ]);
  const row = sheet.getRow(2);
  assert.equal(row.getCell(2).value, "Mel");
  assert.equal(row.getCell(3).value, "Zé");
  assert.equal(row.getCell(6).value, 60);
  assert.equal(row.getCell(7).value, "Pix");
  assert.equal(row.getCell(8).value, "A receber");
  assert.ok(row.getCell(1).value instanceof Date);
  assert.match(row.getCell(6).numFmt, /R\$/);
});

test("venda antiga sem campos novos usa Mel e Recebido", () => {
  const row = buildUserWorkbook(data).getWorksheet("Vendas").getRow(3);
  assert.equal(row.getCell(2).value, "Mel");
  assert.equal(row.getCell(8).value, "Recebido");
});

test("visita mostra o nome do apiário e gasto vira número", () => {
  const workbook = buildUserWorkbook(data);
  assert.equal(workbook.getWorksheet("Visitas").getRow(2).getCell(2).value, "Serra");
  assert.equal(workbook.getWorksheet("Gastos").getRow(2).getCell(4).value, 50.5);
});

test("listas vazias geram só o cabeçalho e o arquivo é legível", async () => {
  const workbook = buildUserWorkbook({ apiaries: [], visits: [], expenses: [], sales: [] });
  for (const sheet of workbook.worksheets) assert.equal(sheet.rowCount, 1);
  const buffer = await workbook.xlsx.writeBuffer();
  const reread = new ExcelJS.Workbook();
  await reread.xlsx.load(buffer);
  assert.equal(reread.worksheets.length, 4);
});
