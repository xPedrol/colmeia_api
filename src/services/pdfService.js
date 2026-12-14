import PDFDocument from "pdfkit";
import fetch from "node-fetch";
import { buildAnnualReportData } from "./annualReport.js";

const C = {
  yellow: "#F2C94C",
  dark: "#1C1C17",
  brown: "#7C5800",
  mutedBrown: "#9A6B10",
  green: "#0a7a3f",
  greenBg: "#E8F5EE",
  red: "#a12a2a",
  redBg: "#FAEAEA",
  gray: "#888888",
  light: "#F7F5F0",
  border: "#DDD5BB",
  white: "#FFFFFF",
};

const MARGIN = 24;
const PAGE_W = 595.28;
const PAGE_H = 841.89;
const CONTENT_W = PAGE_W - MARGIN * 2;
const FOOTER_Y = PAGE_H - 38;
const CONTENT_BOTTOM = FOOTER_Y - 16;
const LABEL_COL = 295;
const VALUE_COL = CONTENT_W - LABEL_COL;
const ROW_H = 20;
const CHART_W = CONTENT_W;
const CHART_H = 220;

async function fetchImageBuffer(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  } catch {
    return null;
  }
}

const currency = (v) =>
  Number(v ?? 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
const integer = (v) => Number(v ?? 0).toLocaleString("pt-BR");
const decimal = (v) =>
  Number(v ?? 0).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
const percent = (v) =>
  v === null || v === undefined
    ? "—"
    : `${v > 0 ? "+" : ""}${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
const shortDate = (v) => (v ? new Date(v).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "—");

const MONTHS_PT = {
  Jan: "Jan",
  Feb: "Fev",
  Mar: "Mar",
  Apr: "Abr",
  May: "Mai",
  Jun: "Jun",
  Jul: "Jul",
  Aug: "Ago",
  Sep: "Set",
  Oct: "Out",
  Nov: "Nov",
  Dec: "Dez",
};

const LABEL_STYLE = {
  color: "#fff",
  backgroundColor: "rgba(0,0,0,0.6)",
  borderRadius: 3,
  padding: { top: 2, bottom: 2, left: 4, right: 4 },
};

function chartUrl(config) {
  return `https://quickchart.io/chart?c=${encodeURIComponent(
    JSON.stringify(config),
  )}&format=png&width=${Math.round(CHART_W)}&height=${CHART_H}`;
}

export async function generateUserSummaryPdf({
  userRepo,
  dashboardRepo,
  apiaryRepo,
  colmeiaRepo,
  expenseRepo,
  saleRepo,
  userId,
  year = new Date().getFullYear(),
}) {
  const doc = new PDFDocument({
    size: "A4",
    margin: MARGIN,
    bufferPages: true,
  });
  const buffers = [];
  doc.on("data", (b) => buffers.push(b));

  const [
    user,
    summary,
    expensesByCategory,
    monthlyVisits,
    salesSummary,
    previousSalesSummary,
    sales,
    apiaries,
    colmeias,
  ] = await Promise.all([
    userRepo.getUserById(userId),
    dashboardRepo.getSummary(userId, year),
    dashboardRepo.getExpensesByCategory(userId, year),
    dashboardRepo.getMonthlyVisits(userId, year),
    dashboardRepo.getSalesSummary(userId, year),
    dashboardRepo.getSalesSummary(userId, year - 1),
    saleRepo.getAll(userId, year),
    apiaryRepo.getAll(userId, year),
    colmeiaRepo.getAll(userId),
  ]);

  const report = buildAnnualReportData({
    salesSummary,
    previousSalesSummary,
    sales,
    apiaries,
    colmeias,
  });

  doc.info.Title = `Relatório Anual ${year} — ${user?.name ?? "Usuário"}`;
  doc.info.Author = "Favo";

  const {
    expenses: totalExpenses,
    honeyKg: totalAmountSales,
    revenue: totalValueSales,
    pending: totalPendingSales,
    profit: netProfit,
  } = report.finance;

  // ── Drawing helpers ───────────────────────────────────────────────────

  let rowIndex = 0;
  function resetRows() {
    rowIndex = 0;
  }

  // Two-column row; zebra stripe on even rows; value is always bold
  function drawRow(label, value, opts = {}) {
    const { color = C.dark, bg = null } = opts;
    const y = doc.y;
    const stripe = bg ?? (rowIndex % 2 === 0 ? C.light : null);
    if (stripe) doc.rect(MARGIN - 4, y - 1, CONTENT_W + 8, ROW_H).fill(stripe);
    rowIndex++;
    doc
      .font("Helvetica")
      .fontSize(10)
      .fillColor(C.dark)
      .text(label, MARGIN, y + 3, { width: LABEL_COL, lineBreak: false });
    doc
      .font("Helvetica-Bold")
      .fontSize(10)
      .fillColor(color)
      .text(value, MARGIN + LABEL_COL, y + 3, {
        width: VALUE_COL,
        align: "right",
        lineBreak: false,
      });
    doc.y = y + ROW_H;
  }

  // Solid header row for tables
  function tableHeader(left, right) {
    const y = doc.y;
    doc.rect(MARGIN - 4, y, CONTENT_W + 8, ROW_H + 4).fill(C.border);
    doc
      .font("Helvetica-Bold")
      .fontSize(10)
      .fillColor(C.brown)
      .text(left, MARGIN, y + 5, { width: LABEL_COL, lineBreak: false });
    doc.text(right, MARGIN + LABEL_COL, y + 5, {
      width: VALUE_COL,
      align: "right",
      lineBreak: false,
    });
    doc.y = y + ROW_H + 8;
    doc.font("Helvetica").fillColor(C.dark);
  }

  // Multi-column table; columns = [{ label, width, align }]
  function gridHeader(columns) {
    const y = doc.y;
    doc.rect(MARGIN - 4, y, CONTENT_W + 8, ROW_H + 4).fill(C.border);
    let x = MARGIN;
    doc.font("Helvetica-Bold").fontSize(9).fillColor(C.brown);
    for (const col of columns) {
      doc.text(col.label, x, y + 6, {
        width: col.width - 6,
        align: col.align ?? "left",
        lineBreak: false,
      });
      x += col.width;
    }
    doc.y = y + ROW_H + 8;
    doc.font("Helvetica").fillColor(C.dark);
  }

  function gridRow(columns, values) {
    const y = doc.y;
    if (rowIndex % 2 === 0)
      doc.rect(MARGIN - 4, y - 1, CONTENT_W + 8, ROW_H).fill(C.light);
    rowIndex++;
    let x = MARGIN;
    columns.forEach((col, i) => {
      doc
        .font(i === 0 ? "Helvetica-Bold" : "Helvetica")
        .fontSize(9)
        .fillColor(C.dark)
        .text(String(values[i]), x, y + 4, {
          width: col.width - 6,
          align: col.align ?? "left",
          lineBreak: false,
          ellipsis: true,
        });
      x += col.width;
    });
    doc.y = y + ROW_H;
  }

  // Section heading with yellow left-accent bar
  function sectionTitle(title) {
    doc.moveDown(0.8);
    const y = doc.y;
    doc.rect(MARGIN, y, 3, 16).fill(C.yellow);
    doc
      .font("Helvetica-Bold")
      .fontSize(12)
      .fillColor(C.dark)
      .text(title, MARGIN + 10, y + 2, {
        width: CONTENT_W - 10,
        lineBreak: false,
      });
    doc.y = y + 24;
  }

  // Horizontal rule
  function divider(gap = 0.5) {
    doc.moveDown(gap);
    doc
      .moveTo(MARGIN, doc.y)
      .lineTo(PAGE_W - MARGIN, doc.y)
      .strokeColor(C.border)
      .lineWidth(0.5)
      .stroke();
    doc.moveDown(gap);
  }

  // 2-column KPI grid with accent-bordered cards
  function kpiGrid(items) {
    const gap = 10;
    const cols = 2;
    const boxW = (CONTENT_W - gap * (cols - 1)) / cols;
    const boxH = 66;
    const startY = doc.y;

    items.forEach((item, i) => {
      const x = MARGIN + (i % cols) * (boxW + gap);
      const y = startY + Math.floor(i / cols) * (boxH + gap);
      doc.rect(x, y, boxW, boxH).fill(C.light);
      doc.rect(x, y, 4, boxH).fill(C.yellow);
      doc
        .fillColor(C.mutedBrown)
        .font("Helvetica")
        .fontSize(8)
        .text(item.label.toUpperCase(), x + 12, y + 12, {
          width: boxW - 20,
          lineBreak: false,
        });
      doc
        .fillColor(C.dark)
        .font("Helvetica-Bold")
        .fontSize(20)
        .text(item.value, x + 12, y + 30, {
          width: boxW - 20,
          lineBreak: false,
        });
    });

    const rows = Math.ceil(items.length / cols);
    doc.y = startY + rows * (boxH + gap) - gap + 12;
  }

  // Add new page only if needed; otherwise stay on current page
  function ensureSpace(needed) {
    if (doc.y + needed > CONTENT_BOTTOM) doc.addPage();
  }

  // Embed chart image; returns if no image
  function embedChart(imgBuffer) {
    if (!imgBuffer) return;
    ensureSpace(CHART_H + 20);
    doc.moveDown(0.6);
    doc.image(imgBuffer, MARGIN, doc.y, { width: CHART_W, height: CHART_H });
    doc.y += CHART_H + 8;
  }

  // Dark header strip for section pages
  function sectionPageHeader(title) {
    doc.save();
    doc.rect(0, 0, PAGE_W, 56).fill(C.dark);
    doc.rect(0, 0, 6, 56).fill(C.yellow);
    doc
      .fillColor(C.yellow)
      .font("Helvetica-Bold")
      .fontSize(15)
      .text(title, MARGIN, 19, { width: CONTENT_W });
    doc.restore();
    doc.y = 76;
  }

  // ── Page 1: Cover + Summary ───────────────────────────────────────────

  // Banner
  doc.save();
  doc.rect(0, 0, PAGE_W, 112).fill(C.dark);
  doc.rect(PAGE_W - 6, 0, 6, 112).fill(C.yellow);
  doc
    .fillColor(C.yellow)
    .font("Helvetica-Bold")
    .fontSize(26)
    .text("Favo", MARGIN, 24, { width: CONTENT_W - 10 });
  doc
    .fillColor(C.white)
    .font("Helvetica")
    .fontSize(11)
    .text(`Relatório Anual · ${year}`, MARGIN, 58, { width: CONTENT_W - 10 });
  doc
    .fillColor(C.yellow)
    .font("Helvetica-Bold")
    .fontSize(13)
    .text(user?.name ?? "Usuário", MARGIN, 80, { width: CONTENT_W - 10 });
  doc.restore();

  doc.y = 128;
  doc
    .font("Helvetica")
    .fontSize(9)
    .fillColor(C.gray)
    .text(
      `${user?.email ?? ""}   ·   Gerado em ${new Date().toLocaleString("pt-BR")}`,
      MARGIN,
      doc.y,
      { width: CONTENT_W },
    );

  divider();

  // KPI overview
  sectionTitle("Visão Geral");
  const totalSwarms =
    Number(summary?.initial_swarms ?? 0) +
    Number(summary?.total_new_swarm ?? 0) -
    Number(summary?.total_removed_swarm ?? 0);
  const totalHoneySupers =
    Number(summary?.initial_honey_supers ?? 0) +
    Number(summary?.total_new_honey_super ?? 0) -
    Number(summary?.total_removed_honey_super ?? 0);

  kpiGrid([
    {
      label: "TOTAL DE APIÁRIOS",
      value: integer(summary?.total_apiaries ?? 0),
    },
    {
      label: "TOTAL DE ENXAMES",
      value: integer(totalSwarms),
    },
    {
      label: "TOTAL DE MELGUEIRAS",
      value: integer(totalHoneySupers),
    },
    {
      label: "TOTAL DE VISITAS",
      value: integer(summary?.total_visits ?? 0),
    },
  ]);

  divider();

  // Financial summary
  sectionTitle("Financeiro");
  resetRows();
  drawRow("Total de despesas (ano)", currency(totalExpenses));
  drawRow("Mel vendido (kg)", integer(totalAmountSales));
  drawRow("Total de vendas — valor", currency(totalValueSales));
  if (totalPendingSales > 0) {
    drawRow("Vendas a receber", currency(totalPendingSales), {
      color: C.mutedBrown,
    });
  }

  // Net profit — coloured highlight row
  const profitColor = netProfit >= 0 ? C.green : C.red;
  const profitBg = netProfit >= 0 ? C.greenBg : C.redBg;
  const profitLabel =
    netProfit >= 0 ? "Lucro líquido (ano)" : "Prejuízo líquido (ano)";
  drawRow(profitLabel, currency(netProfit), {
    color: profitColor,
    bg: profitBg,
  });

  // Comparison with the previous year (only when it has data)
  if (report.previous && report.changes) {
    sectionTitle(`Comparação com ${year - 1}`);
    const columns = [
      { label: "Indicador", width: CONTENT_W * 0.4 },
      { label: String(year - 1), width: CONTENT_W * 0.2, align: "right" },
      { label: String(year), width: CONTENT_W * 0.2, align: "right" },
      { label: "Variação", width: CONTENT_W * 0.2, align: "right" },
    ];
    gridHeader(columns);
    resetRows();
    const rows = [
      ["Vendas", currency, "revenue"],
      ["Despesas", currency, "expenses"],
      ["Mel vendido (kg)", decimal, "honeyKg"],
      ["Resultado", currency, "profit"],
    ];
    for (const [label, format, key] of rows) {
      gridRow(columns, [
        label,
        format(report.previous[key]),
        format(report.finance[key]),
        percent(report.changes[key]),
      ]);
    }
  }

  // ── Pre-fetch charts (parallel, only when data exists) ────────────────
  const topCategories = (expensesByCategory ?? [])
    .filter((c) => Number(c.total_value ?? 0) > 0)
    .slice(0, 10);

  const [expensesImg, monthlyImg] = await Promise.all([
    topCategories.length > 0
      ? fetchImageBuffer(
          chartUrl({
            type: "pie",
            data: {
              labels: topCategories.map((c) => c.category_name),
              datasets: [
                { data: topCategories.map((c) => Number(c.total_value)) },
              ],
            },
            options: {
              plugins: {
                datalabels: LABEL_STYLE,
                legend: { labels: { color: "#222" } },
              },
            },
          }),
        )
      : Promise.resolve(null),
    (monthlyVisits?.length ?? 0) > 0
      ? fetchImageBuffer(
          chartUrl({
            type: "bar",
            data: {
              labels: monthlyVisits.map((m) => MONTHS_PT[m.month] ?? m.month),
              datasets: [
                {
                  label: "Visitas",
                  data: monthlyVisits.map((m) => Number(m.total_visits)),
                },
              ],
            },
            options: {
              plugins: {
                // Label inside the top of the bar so it never collides
                // with the legend when the bar reaches the chart ceiling
                datalabels: { ...LABEL_STYLE, anchor: "end", align: "bottom" },
                legend: { labels: { color: "#222" } },
              },
            },
          }),
        )
      : Promise.resolve(null),
  ]);

  // ── Page 2: Expenses by category ──────────────────────────────────────
  if (topCategories.length > 0 || expensesImg) {
    doc.addPage();
    sectionPageHeader("Despesas por categoria");

    if (topCategories.length > 0) {
      tableHeader("Categoria", "Valor");
      resetRows();
      for (const c of topCategories) {
        ensureSpace(ROW_H);
        drawRow(c.category_name, currency(Number(c.total_value ?? 0)));
      }
    }

    embedChart(expensesImg);
  }

  // ── Page 3: Monthly visits ────────────────────────────────────────────
  if ((monthlyVisits?.length ?? 0) > 0 || monthlyImg) {
    doc.addPage();
    sectionPageHeader("Visitas mensais");

    if ((monthlyVisits?.length ?? 0) > 0) {
      tableHeader("Mês", "Visitas");
      resetRows();
      for (const m of monthlyVisits) {
        ensureSpace(ROW_H);
        drawRow(MONTHS_PT[m.month] ?? m.month, integer(m.total_visits ?? 0));
      }
    }

    embedChart(monthlyImg);
  }

  // ── Sales by product ──────────────────────────────────────────────────
  if (report.products.length > 0) {
    doc.addPage();
    sectionPageHeader("Vendas por produto");
    const columns = [
      { label: "Produto", width: CONTENT_W * 0.3 },
      { label: "Quantidade", width: CONTENT_W * 0.22, align: "right" },
      { label: "Valor", width: CONTENT_W * 0.24, align: "right" },
      { label: "A receber", width: CONTENT_W * 0.24, align: "right" },
    ];
    gridHeader(columns);
    resetRows();
    for (const product of report.products) {
      ensureSpace(ROW_H);
      gridRow(columns, [
        product.label,
        `${decimal(product.quantity)} ${product.unit}`,
        currency(product.value),
        product.pending > 0 ? currency(product.pending) : "—",
      ]);
    }
  }

  // ── Apiaries ──────────────────────────────────────────────────────────
  if (report.apiaries.length > 0) {
    doc.addPage();
    sectionPageHeader("Desempenho por apiário");
    doc
      .font("Helvetica")
      .fontSize(9)
      .fillColor(C.gray)
      .text(
        `Visitas e melgueiras retiradas em ${year}. A força conta as colmeias pela inspeção mais recente.`,
        MARGIN,
        doc.y,
        { width: CONTENT_W },
      );
    doc.moveDown(0.8);
    const columns = [
      { label: "Apiário", width: CONTENT_W * 0.28 },
      { label: "Visitas", width: CONTENT_W * 0.11, align: "right" },
      { label: "Melg. retiradas", width: CONTENT_W * 0.17, align: "right" },
      { label: "Última visita", width: CONTENT_W * 0.16, align: "right" },
      { label: "Colmeias", width: CONTENT_W * 0.11, align: "right" },
      { label: "Forte/Média/Fraca", width: CONTENT_W * 0.17, align: "right" },
    ];
    gridHeader(columns);
    resetRows();
    for (const apiary of report.apiaries) {
      if (doc.y + ROW_H > CONTENT_BOTTOM) {
        doc.addPage();
        doc.y = MARGIN;
        gridHeader(columns);
        resetRows();
      }
      const { hives } = apiary;
      gridRow(columns, [
        apiary.name ?? "—",
        integer(apiary.visits),
        integer(apiary.removedHoneySupers),
        shortDate(apiary.lastVisit),
        integer(hives.total),
        hives.total > 0 ? `${hives.strong}/${hives.medium}/${hives.weak}` : "—",
      ]);
    }
  }

  // ── Footers (all pages) ───────────────────────────────────────────────
  const range = doc.bufferedPageRange();
  const total = range.count;

  for (let i = range.start; i < range.start + total; i++) {
    doc.switchToPage(i);
    // Writing below the bottom margin would make pdfkit add a blank page.
    const bottomMargin = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc
      .moveTo(MARGIN, FOOTER_Y - 8)
      .lineTo(PAGE_W - MARGIN, FOOTER_Y - 8)
      .strokeColor(C.border)
      .lineWidth(0.5)
      .stroke();
    doc
      .font("Helvetica")
      .fontSize(8)
      .fillColor(C.gray)
      .text(`Favo · Relatório Anual ${year}`, MARGIN, FOOTER_Y, {
        width: CONTENT_W / 2,
        lineBreak: false,
      });
    doc.text(`Página ${i + 1} de ${total}`, MARGIN + CONTENT_W / 2, FOOTER_Y, {
      width: CONTENT_W / 2,
      align: "right",
      lineBreak: false,
    });
    doc.page.margins.bottom = bottomMargin;
  }

  doc.end();
  await new Promise((res) => doc.on("end", res));
  return Buffer.concat(buffers);
}

export default { generateUserSummaryPdf };
