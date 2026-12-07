import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateOrderTotals,
  calculateLineItemTotals,
  resolveItemUnitPrice,
  resolveEffectiveProductUnitPrice,
  parsePositiveIntQty,
} from "./orderPricing.js";

const UNIT_PRICE = 1100.85;
const GST_PERCENT = 18;
const SHIPPING_COST = 80;

const EXPECTED_BY_QTY = [
  { qty: 1, subtotal: 1100.85, tax: 198.15, totalWithShipping: 1379.0 },
  { qty: 2, subtotal: 2201.7, tax: 396.31, totalWithShipping: 2678.01 },
  { qty: 3, subtotal: 3302.55, tax: 594.46, totalWithShipping: 3977.01 },
  { qty: 10, subtotal: 11008.5, tax: 1981.53, totalWithShipping: 13070.03 },
];

for (const { qty, subtotal, tax, totalWithShipping } of EXPECTED_BY_QTY) {
  test(`qty ${qty}: Cart, Checkout, OrderReceipt Slip, and Backend Order totals are identical`, () => {
    // 1. Cart item stores unit price only
    const cartItem = {
      productId: "6a357c63dd333e237f7824c6",
      name: "12V 6Ah Battery",
      unitPrice: UNIT_PRICE,
      price: UNIT_PRICE,
      qty,
      gstPercent: GST_PERCENT,
    };

    // Cart page (no shipping added on cart view)
    const cartTotals = calculateOrderTotals([cartItem], 0);
    assert.equal(cartTotals.subtotal, subtotal);
    assert.equal(cartTotals.tax, tax);
    assert.equal(cartTotals.total, Number((subtotal + tax).toFixed(2)));

    // Checkout page (adds shipping ₹80)
    const checkoutTotals = calculateOrderTotals([cartItem], SHIPPING_COST);
    assert.equal(checkoutTotals.subtotal, subtotal);
    assert.equal(checkoutTotals.tax, tax);
    assert.equal(checkoutTotals.shippingCost, SHIPPING_COST);
    assert.equal(checkoutTotals.total, totalWithShipping);

    // OrderReceipt Slip (line item + order summary)
    const slipLine = calculateLineItemTotals(cartItem);
    const slipTotals = calculateOrderTotals([cartItem], checkoutTotals.shippingCost);
    assert.equal(slipLine.unitPrice, UNIT_PRICE);
    assert.equal(slipLine.lineSubtotal, subtotal);
    assert.equal(slipTotals.total, checkoutTotals.total);

    // Backend Order API recalculation from DB product price + qty (ignoring tampered frontend total)
    const dbProduct = { price: UNIT_PRICE, gstPercent: GST_PERCENT };
    const backendOrderTotals = calculateOrderTotals(
      [{ unitPrice: dbProduct.price, qty, gstPercent: dbProduct.gstPercent }],
      SHIPPING_COST
    );
    assert.equal(backendOrderTotals.subtotal, checkoutTotals.subtotal);
    assert.equal(backendOrderTotals.tax, checkoutTotals.tax);
    assert.equal(backendOrderTotals.total, checkoutTotals.total);
    assert.equal(
      Number((cartTotals.total + SHIPPING_COST).toFixed(2)),
      checkoutTotals.total
    );
  });
}

test("legacy cart item with stale line-total in price still resolves unitPrice", () => {
  const legacyItem = {
    unitPrice: UNIT_PRICE,
    price: 3302.55,
    qty: 3,
    gstPercent: GST_PERCENT,
  };
  assert.equal(resolveItemUnitPrice(legacyItem), UNIT_PRICE);
  const totals = calculateOrderTotals([legacyItem], SHIPPING_COST);
  assert.equal(totals.subtotal, 3302.55);
  assert.equal(totals.tax, 594.46);
  assert.equal(totals.total, 3977.01);
});

test("discounted product gives identical totals across Cart, Checkout, Razorpay order, and saved Order, ignoring tampered frontend amounts", () => {
  const now = new Date("2026-12-05T06:00:00Z");
  const dbProduct = {
    _id: "6a357c63dd333e237f7824c6",
    price: 1000,
    discountPercent: 10,
    discountStart: new Date("2026-12-01T00:00:00Z"),
    discountEnd: new Date("2026-12-10T23:59:59Z"),
    gstPercent: 18,
  };
  const qty = 3;

  // Cart addToCart resolves effective discounted unit price (900)
  const cartUnitPrice = resolveEffectiveProductUnitPrice(dbProduct, now);
  assert.equal(cartUnitPrice, 900);

  const cartItem = {
    productId: dbProduct._id,
    unitPrice: cartUnitPrice,
    price: cartUnitPrice,
    qty,
    gstPercent: dbProduct.gstPercent,
  };

  // Cart totals (no shipping)
  const cartTotals = calculateOrderTotals([cartItem], 0);
  // Checkout totals (with ₹80 shipping)
  const checkoutTotals = calculateOrderTotals([cartItem], SHIPPING_COST);

  // Server-side Razorpay order & POST /orders ignore tampered client values (e.g. amount: 1, price: 1, totalAmount: 1)
  const tamperedClientPayload = { amount: 1, price: 1, tax: 0, totalAmount: 1, qty };
  const serverUnitPrice = resolveEffectiveProductUnitPrice(dbProduct, now);
  const serverTotals = calculateOrderTotals(
    [{ unitPrice: serverUnitPrice, qty: tamperedClientPayload.qty, gstPercent: dbProduct.gstPercent }],
    SHIPPING_COST
  );
  const razorpayAmountPaise = Math.round(serverTotals.total * 100);

  assert.equal(cartTotals.subtotal, 2700);
  assert.equal(cartTotals.tax, 486);
  assert.equal(cartTotals.total, 3186);

  assert.equal(checkoutTotals.subtotal, 2700);
  assert.equal(checkoutTotals.tax, 486);
  assert.equal(checkoutTotals.total, 3266);

  assert.equal(serverTotals.subtotal, checkoutTotals.subtotal);
  assert.equal(serverTotals.tax, checkoutTotals.tax);
  assert.equal(serverTotals.total, checkoutTotals.total);
  assert.equal(razorpayAmountPaise, 326600);
});

test("expired discount falls back to base product.price", () => {
  const now = new Date("2026-12-05T06:00:00Z");
  const expiredProduct = {
    price: 1000,
    discountPercent: 20,
    discountStart: new Date("2026-11-01T00:00:00Z"),
    discountEnd: new Date("2026-11-15T23:59:59Z"),
    gstPercent: 18,
  };
  assert.equal(resolveEffectiveProductUnitPrice(expiredProduct, now), 1000);
});

test("parsePositiveIntQty rejects non-positive, fractional, and non-numeric quantities", () => {
  assert.equal(parsePositiveIntQty(0), null);
  assert.equal(parsePositiveIntQty(-1), null);
  assert.equal(parsePositiveIntQty(1.5), null);
  assert.equal(parsePositiveIntQty("abc"), null);
  assert.equal(parsePositiveIntQty(null), null);
  assert.equal(parsePositiveIntQty(3), 3);
  assert.equal(parsePositiveIntQty("3"), 3);
});

test("cheap Razorpay order amount does not match more expensive cart totals", () => {
  const cheapTotals = calculateOrderTotals(
    [{ price: 100, quantity: 1, gstPercent: 18 }],
    SHIPPING_COST
  );
  const expensiveTotals = calculateOrderTotals(
    [{ price: 1000, quantity: 2, gstPercent: 18 }],
    SHIPPING_COST
  );
  const cheapPaise = Math.round(cheapTotals.total * 100);
  const expensivePaise = Math.round(expensiveTotals.total * 100);
  assert.notEqual(cheapPaise, expensivePaise);
});
