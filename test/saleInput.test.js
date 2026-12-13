import assert from "node:assert/strict";
import test from "node:test";
import { normalizeSaleInput } from "../src/utils/saleInput.js";

const base = { amount: "10", value: "8", date: "2026-12-01T12:00:00.000Z" };

test("payload antigo recebe padrões de mel e recebido", () => {
  assert.deepEqual(normalizeSaleInput(base), {
    amount: 10,
    value: 8,
    date: base.date,
    product: "mel",
    customer_name: null,
    payment_method: null,
    payment_status: "recebido",
  });
});

test("aceita campos novos válidos", () => {
  const sale = normalizeSaleInput({
    ...base,
    product: "propolis",
    customer_name: "  Dona Maria ",
    payment_method: "pix",
    payment_status: "pendente",
  });
  assert.equal(sale.product, "propolis");
  assert.equal(sale.customer_name, "Dona Maria");
  assert.equal(sale.payment_method, "pix");
  assert.equal(sale.payment_status, "pendente");
});

test("cliente vazio vira null e nome longo é cortado em 120", () => {
  assert.equal(normalizeSaleInput({ ...base, customer_name: "   " }).customer_name, null);
  assert.equal(
    normalizeSaleInput({ ...base, customer_name: "a".repeat(200) }).customer_name.length,
    120,
  );
});

test("rejeita produto, status e forma de pagamento desconhecidos", () => {
  assert.match(normalizeSaleInput({ ...base, product: "vinho" }).error, /Produto inválido/);
  assert.match(normalizeSaleInput({ ...base, payment_status: "talvez" }).error, /Status/);
  assert.match(normalizeSaleInput({ ...base, payment_method: "cheque" }).error, /pagamento/);
});

test("rejeita quantidade, valor e data inválidos", () => {
  assert.match(normalizeSaleInput({ ...base, amount: "0" }).error, /quantidade/i);
  assert.match(normalizeSaleInput({ ...base, value: "-1" }).error, /valor/i);
  assert.match(normalizeSaleInput({ ...base, value: "abc" }).error, /valor/i);
  assert.match(normalizeSaleInput({ ...base, date: "" }).error, /data/i);
});
