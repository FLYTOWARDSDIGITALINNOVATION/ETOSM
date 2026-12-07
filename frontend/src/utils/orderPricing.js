export function roundCurrency(value) {
  const num = Number(value) || 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function resolveItemUnitPrice(item) {
  if (!item || typeof item !== "object") return 0;
  const raw =
    item.unitPrice !== undefined && item.unitPrice !== null && item.unitPrice !== ""
      ? item.unitPrice
      : item.price;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export function resolveEffectiveProductUnitPrice(product, now = new Date()) {
  if (!product || typeof product !== "object") return 0;
  const basePrice = resolveItemUnitPrice(product);
  const discountPct = Number(product.discountPercent) || 0;
  const isDiscountActive =
    discountPct > 0 &&
    product.discountStart &&
    product.discountEnd &&
    now >= new Date(product.discountStart) &&
    now <= new Date(product.discountEnd);
  return isDiscountActive
    ? roundCurrency(basePrice * (1 - discountPct / 100))
    : basePrice;
}

export function parsePositiveIntQty(rawQty) {
  if (rawQty === undefined || rawQty === null || rawQty === "") return null;
  const num = Number(rawQty);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 1) {
    return null;
  }
  return num;
}

export function resolveItemQuantity(item) {
  if (!item || typeof item !== "object") return 1;
  const raw = item.qty !== undefined && item.qty !== null ? item.qty : item.quantity;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
}

export function calculateLineItemTotals(item) {
  const unitPrice = resolveItemUnitPrice(item);
  const qty = resolveItemQuantity(item);
  const gstPercent =
    item?.gstPercent !== undefined && item?.gstPercent !== null && item?.gstPercent !== ""
      ? Number(item.gstPercent)
      : 18;
  const lineSubtotal = roundCurrency(unitPrice * qty);
  const lineTax = roundCurrency(lineSubtotal * (gstPercent / 100));
  return {
    unitPrice,
    qty,
    gstPercent,
    lineSubtotal,
    lineTax,
  };
}

/**
 * Single shared pricing calculation for Cart, Checkout, Order Slip, and Order API.
 */
export function calculateOrderTotals(items = [], shippingCost = 0) {
  const lines = (Array.isArray(items) ? items : []).map(calculateLineItemTotals);
  const subtotal = roundCurrency(lines.reduce((acc, line) => acc + line.lineSubtotal, 0));
  const tax = roundCurrency(lines.reduce((acc, line) => acc + line.lineTax, 0));
  const shipping = roundCurrency(Math.max(0, Number(shippingCost) || 0));
  const total = roundCurrency(subtotal + tax + shipping);
  return {
    subtotal,
    tax,
    shippingCost: shipping,
    total,
    lines,
  };
}
