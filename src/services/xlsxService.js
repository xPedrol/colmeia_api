import ExcelJS from "exceljs";

const CURRENCY = '"R$" #,##0.00';
const DECIMAL = "#,##0.00";
const DATE = "dd/mm/yyyy";

const PRODUCT_LABELS = {
  mel: "Mel",
  propolis: "Própolis",
  cera: "Cera",
  polen: "Pólen",
  enxame: "Enxame",
  outro: "Outro",
};
const PAYMENT_METHOD_LABELS = {
  dinheiro: "Dinheiro",
  pix: "Pix",
  cartao: "Cartão",
  transferencia: "Transferência",
  outro: "Outro",
};
const PAYMENT_STATUS_LABELS = { recebido: "Recebido", pendente: "A receber" };

const toNumber = (value) => Number(value ?? 0);
const toDate = (value) => (value ? new Date(value) : null);

function addSheet(workbook, name, columns, rows) {
  const sheet = workbook.addWorksheet(name, {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  sheet.columns = columns.map(({ header, key, width, numFmt }) => ({
    header,
    key,
    width: width ?? 16,
    style: numFmt ? { numFmt } : undefined,
  }));
  sheet.getRow(1).font = { bold: true };
  sheet.addRows(rows);
  return sheet;
}

export function buildUserWorkbook({ apiaries, visits, expenses, sales }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Favo";
  const apiaryNames = new Map(apiaries.map((apiary) => [apiary.id, apiary.name]));

  addSheet(
    workbook,
    "Apiários",
    [
      { header: "Nome", key: "name", width: 24 },
      { header: "Local", key: "location", width: 24 },
      { header: "Enxames iniciais", key: "swarm" },
      { header: "Melgueiras iniciais", key: "honey_super" },
      { header: "Visitas no ano", key: "total_visits" },
      { header: "Última visita", key: "last_visit_date", numFmt: DATE },
    ],
    apiaries.map((apiary) => ({
      name: apiary.name,
      location: apiary.location,
      swarm: toNumber(apiary.swarm),
      honey_super: toNumber(apiary.honey_super),
      total_visits: toNumber(apiary.total_visits),
      last_visit_date: toDate(apiary.last_visit_date),
    })),
  );

  addSheet(
    workbook,
    "Visitas",
    [
      { header: "Data", key: "date", numFmt: DATE },
      { header: "Apiário", key: "apiary", width: 24 },
      { header: "Ninhos colocados", key: "new_swarm" },
      { header: "Ninhos retirados", key: "removed_swarm" },
      { header: "Melgueiras colocadas", key: "new_honey_super" },
      { header: "Melgueiras retiradas", key: "removed_honey_super" },
      { header: "Nota", key: "note", width: 40 },
    ],
    visits.map((visit) => ({
      date: toDate(visit.date),
      apiary: apiaryNames.get(visit.apiary_id) ?? "",
      new_swarm: toNumber(visit.new_swarm),
      removed_swarm: toNumber(visit.removed_swarm),
      new_honey_super: toNumber(visit.new_honey_super),
      removed_honey_super: toNumber(visit.removed_honey_super),
      note: visit.note ?? "",
    })),
  );

  addSheet(
    workbook,
    "Gastos",
    [
      { header: "Data", key: "date", numFmt: DATE },
      { header: "Categoria", key: "category", width: 20 },
      { header: "Descrição", key: "description", width: 32 },
      { header: "Valor", key: "value", numFmt: CURRENCY },
    ],
    expenses.map((expense) => ({
      date: toDate(expense.date),
      category: expense.category_name ?? "",
      description: expense.description ?? "",
      value: toNumber(expense.value),
    })),
  );

  addSheet(
    workbook,
    "Vendas",
    [
      { header: "Data", key: "date", numFmt: DATE },
      { header: "Produto", key: "product" },
      { header: "Cliente", key: "customer", width: 24 },
      { header: "Quantidade", key: "amount", numFmt: DECIMAL },
      { header: "Preço unitário", key: "value", numFmt: CURRENCY },
      { header: "Total", key: "total", numFmt: CURRENCY },
      { header: "Pagamento", key: "method" },
      { header: "Status", key: "status" },
    ],
    sales.map((sale) => ({
      date: toDate(sale.date),
      product: PRODUCT_LABELS[sale.product ?? "mel"] ?? sale.product,
      customer: sale.customer_name ?? "",
      amount: toNumber(sale.amount),
      value: toNumber(sale.value),
      total: toNumber(sale.amount) * toNumber(sale.value),
      method: PAYMENT_METHOD_LABELS[sale.payment_method] ?? "",
      status: PAYMENT_STATUS_LABELS[sale.payment_status ?? "recebido"],
    })),
  );

  return workbook;
}
