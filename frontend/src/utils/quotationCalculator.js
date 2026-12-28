/**
 * Shared integer-paise quotation calculation utility.
 * Used by both QuotationManagementPage and PDF/Print generation.
 */

export function formatSignedRoundOff(roundOffRupees) {
  const val = Number(roundOffRupees) || 0;
  if (Math.abs(val) < 0.005) return "0.00";
  const sign = val > 0 ? "+" : "-";
  return `${sign}${Math.abs(val).toFixed(2)}`;
}

export function roundNearestRupeeFromPaise(paise) {
  const p = Math.round(Number(paise) || 0);
  const sign = p < 0 ? -1 : 1;
  const absP = Math.abs(p);
  const rupees = Math.floor(absP / 100);
  const rem = absP % 100;
  return sign * (rem >= 50 ? rupees + 1 : rupees) * 100;
}

/**
 * Calculate quotation totals in integer paise.
 * @param {Array} items - Line items with qty/quantity, rate/unitPrice/price, gstPercent/gst
 * @param {Object} options - { isInterState, shippingCharges, overallDiscountType, overallDiscountValue }
 */
export function calculateQuotationTotals(items = [], options = {}) {
  const isInterState = Boolean(options.isInterState);
  const shippingPaise = Math.round((Number(options.shippingCharges) || 0) * 100);

  let subtotalPaise = 0;
  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;

  const calculatedItems = (Array.isArray(items) ? items : []).map((item) => {
    const qty = Number(item.quantity ?? item.qty ?? 1) || 0;
    const rate = Number(item.unitPrice ?? item.rate ?? item.price ?? 0) || 0;
    const gstPercent = Number(item.gstPercent ?? item.gst ?? 18) || 0;

    const taxablePaise = Math.round(qty * rate * 100);
    let itemCgstPaise = 0;
    let itemSgstPaise = 0;
    let itemIgstPaise = 0;

    if (isInterState) {
      itemIgstPaise = Math.round((taxablePaise * gstPercent) / 100);
    } else {
      itemCgstPaise = Math.round((taxablePaise * gstPercent) / 200);
      itemSgstPaise = itemCgstPaise;
    }

    const lineAmountPaise = taxablePaise + itemCgstPaise + itemSgstPaise + itemIgstPaise;

    subtotalPaise += taxablePaise;
    cgstPaise += itemCgstPaise;
    sgstPaise += itemSgstPaise;
    igstPaise += itemIgstPaise;

    return {
      ...item,
      taxableAmount: taxablePaise / 100,
      taxablePaise,
      cgstPaise: itemCgstPaise,
      sgstPaise: itemSgstPaise,
      igstPaise: itemIgstPaise,
      lineTotal: lineAmountPaise / 100,
      lineAmountPaise
    };
  });

  const totalTaxPaise = cgstPaise + sgstPaise + igstPaise;
  const totalPaise = subtotalPaise + totalTaxPaise + shippingPaise;
  const grandTotalPaise = roundNearestRupeeFromPaise(totalPaise);
  const roundOffPaise = grandTotalPaise - totalPaise;

  return {
    items: calculatedItems,
    grossSubtotal: subtotalPaise / 100,
    taxableSubtotal: subtotalPaise / 100,
    isInterState,
    cgstTotal: cgstPaise / 100,
    sgstTotal: sgstPaise / 100,
    igstTotal: igstPaise / 100,
    totalTax: totalTaxPaise / 100,
    shippingCharges: shippingPaise / 100,
    totalBeforeRoundOff: totalPaise / 100,
    roundOff: roundOffPaise / 100,
    roundOffFormatted: formatSignedRoundOff(roundOffPaise / 100),
    grandTotal: grandTotalPaise / 100
  };
}
