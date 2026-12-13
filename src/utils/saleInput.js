export const SALE_PRODUCTS = ["mel", "propolis", "cera", "polen", "enxame", "outro"];
export const PAYMENT_METHODS = ["dinheiro", "pix", "cartao", "transferencia", "outro"];
export const PAYMENT_STATUSES = ["recebido", "pendente"];

const CUSTOMER_NAME_MAX = 120;

const toPositiveNumber = (raw) => {
  const value = typeof raw === "string" ? Number(raw.replace(",", ".")) : Number(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
};

const pickOption = (raw, options, fallback) =>
  raw === undefined || raw === null || raw === "" ? fallback : options.includes(raw) ? raw : undefined;

export function normalizeSaleInput(body = {}) {
  const amount = toPositiveNumber(body.amount);
  if (amount === null) return { error: "Informe uma quantidade maior que zero." };

  const value = toPositiveNumber(body.value);
  if (value === null) return { error: "Informe um valor maior que zero." };

  if (typeof body.date !== "string" || Number.isNaN(Date.parse(body.date))) {
    return { error: "Informe uma data válida." };
  }

  const product = pickOption(body.product, SALE_PRODUCTS, "mel");
  if (product === undefined) return { error: "Produto inválido." };

  const payment_status = pickOption(body.payment_status, PAYMENT_STATUSES, "recebido");
  if (payment_status === undefined) return { error: "Status de pagamento inválido." };

  const payment_method = pickOption(body.payment_method, PAYMENT_METHODS, null);
  if (payment_method === undefined) return { error: "Forma de pagamento inválida." };

  const trimmedCustomer =
    typeof body.customer_name === "string" ? body.customer_name.trim() : "";

  return {
    amount,
    value,
    date: body.date,
    product,
    customer_name: trimmedCustomer ? trimmedCustomer.slice(0, CUSTOMER_NAME_MAX) : null,
    payment_method,
    payment_status,
  };
}
