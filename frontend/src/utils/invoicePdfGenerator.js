import API_BASE_URL from "../apiConfig";
import { jsPDF } from "jspdf";
import { fetchLiveStoreSettings, formatDocumentNumberFromSettings, resolveBankDetails } from "./storeSettings";
import { formatSignedRoundOff } from "./quotationCalculator";

// ============================================================================
// ETOSM OFFICIAL TAX INVOICE VECTOR PDF GENERATOR
// Formatted precisely according to official EToSM client invoice template (2-Page)
// Page 1: Tax Invoice with Header, Billed-To, Line Items, Bank, Totals & Signature
// Page 2: HSN Summary Table with Tax Breakdowns & Official Footer
// ============================================================================

// Number to Words Converter for Indian Currency (Rupees & Paise)
export function numberToWordsINR(num) {
  if (num === null || num === undefined || isNaN(num) || num === 0) {
    return "Zero Rupees Only";
  }

  const a = [
    "", "One ", "Two ", "Three ", "Four ", "Five ", "Six ", "Seven ", "Eight ", "Nine ",
    "Ten ", "Eleven ", "Twelve ", "Thirteen ", "Fourteen ", "Fifteen ", "Sixteen ",
    "Seventeen ", "Eighteen ", "Nineteen "
  ];
  const b = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

  function convertChunk(n) {
    if ((n = n.toString()).length > 9) return "Overflow";
    const n_array = ("000000000" + n).substr(-9).match(/^(\d{2})(\d{2})(\d{2})(\d{1})(\d{2})$/);
    if (!n_array) return "";
    let str = "";
    str += Number(n_array[1]) !== 0 ? (a[Number(n_array[1])] || b[n_array[1][0]] + " " + a[n_array[1][1]]) + "Crore " : "";
    str += Number(n_array[2]) !== 0 ? (a[Number(n_array[2])] || b[n_array[2][0]] + " " + a[n_array[2][1]]) + "Lakh " : "";
    str += Number(n_array[3]) !== 0 ? (a[Number(n_array[3])] || b[n_array[3][0]] + " " + a[n_array[3][1]]) + "Thousand " : "";
    str += Number(n_array[4]) !== 0 ? (a[Number(n_array[4])] || b[n_array[4][0]] + " " + a[n_array[4][1]]) + "Hundred " : "";
    str += Number(n_array[5]) !== 0 ? (str !== "" ? "and " : "") + (a[Number(n_array[5])] || b[n_array[5][0]] + " " + a[n_array[5][1]]) : "";
    return str.trim();
  }

  const parts = Number(num).toFixed(2).split(".");
  const rupees = parseInt(parts[0], 10);
  const paise = parseInt(parts[1], 10);

  let result = "";
  if (rupees > 0) {
    result += convertChunk(rupees) + " Rupees";
  }
  if (paise > 0) {
    if (result) result += " and ";
    result += convertChunk(paise) + " Paise";
  }

  return (result ? result : "Zero Rupees") + " Only";
}

// Clean and format concise item description (sanitizes HTML tags and clamps to concise length)
export function cleanConciseDescription(desc, maxLen = 120) {
  if (!desc) return "";
  let clean = String(desc).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  if (clean.length > maxLen) {
    clean = clean.slice(0, maxLen).trim() + "…";
  }
  return clean;
}

// Convert image URL to Data URL (base64) reliably in browser or Node
async function loadImageDataUrl(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch (err) {
    return null;
  }
}

// Draw official vector Rupee currency symbol (₹) with smooth curves for crisp rendering
function drawRupee(doc, x, y, fontSize = 8.5, color = [30, 41, 59], bold = false) {
  doc.saveGraphicsState();
  doc.setDrawColor(...color);

  // Helvetica cap-height ratio is ~0.72 of font size
  const ptToMm = 0.352778;
  const H = fontSize * ptToMm * 0.72;
  const scale = H / 18;
  const lw = bold ? Math.max(0.22, H * 0.115) : Math.max(0.16, H * 0.082);

  doc.setLineWidth(lw);
  doc.setLineCap(1);  // round cap
  doc.setLineJoin(1); // round join

  const topY = y - H;
  const sx = (v) => x + (v - 6) * scale;
  const sy = (v) => topY + (v - 3) * scale;

  // 1. Top bar: (6, 3) -> (18, 3)
  doc.line(sx(6), sy(3), sx(18), sy(3));

  // 2. Middle bar: (6, 8) -> (18, 8)
  doc.line(sx(6), sy(8), sx(18), sy(8));

  // 3. Semicircular loop: starts at (9, 3), curves out to CP(15.667, 3) and (15.667, 13), ends at (9, 13), then line to (6, 13)
  doc.moveTo(sx(9), sy(3));
  doc.curveTo(sx(9 + 6.667), sy(3), sx(9 + 6.667), sy(13), sx(9), sy(13));
  doc.lineTo(sx(6), sy(13));
  doc.stroke();

  // 4. Diagonal leg: (6, 13) -> (14.5, 21)
  doc.line(sx(6), sy(13), sx(14.5), sy(21));

  doc.restoreGraphicsState();
  return 12 * scale;
}

// Draw Amount with Vector Rupee symbol
function drawCurrencyAmount(doc, amount, rightX, y, fontSize = 8.5, color = [30, 41, 59], bold = false) {
  doc.setFont("Helvetica", bold ? "bold" : "normal");
  doc.setFontSize(fontSize);
  doc.setTextColor(...color);

  const numVal = Number(amount || 0);
  const isNegative = numVal < 0;
  const absVal = Math.abs(numVal);

  const formattedNum = absVal.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

  const ptToMm = 0.352778;
  const H = fontSize * ptToMm * 0.72;
  const scale = H / 18;
  const glyphWidth = 12 * scale;
  const spacing = Math.max(0.7, 2.2 * scale);

  const numWidth = doc.getTextWidth(formattedNum);
  const minusText = "- ";
  const minusWidth = isNegative ? doc.getTextWidth(minusText) : 0;
  const totalOffset = numWidth + glyphWidth + spacing + minusWidth;
  const startX = rightX - totalOffset;

  if (isNegative) {
    doc.text(minusText, startX, y);
  }
  const rupeeX = startX + minusWidth;
  drawRupee(doc, rupeeX, y, fontSize, color, bold);
  doc.text(formattedNum, rightX, y, { align: "right" });
}

/**
 * Generate official EToSM 2-page Tax Invoice PDF matching client template
 * @param {Object} invoiceData - Invoice record or form state
 * @param {Object} customAssets - Optional pre-loaded base64 assets
 * @returns {Promise<jsPDF>} - Ready-to-save jsPDF document
 */
let _cachedAllProducts = null;
let _cachedAllProductsAt = 0;

async function enrichItemsWithHsn(docData) {
  if (!docData || !Array.isArray(docData.items) || !docData.items.some((it) => !(it.hsnCode || it.hsn || it.hsnSac || "").trim())) {
    return docData;
  }
  try {
    let allProducts = _cachedAllProducts;
    if (!allProducts || Date.now() - _cachedAllProductsAt > 60000) {
      const baseUrl = typeof API_BASE_URL !== "undefined" ? API_BASE_URL : "/api";
      const token = typeof localStorage !== "undefined" ? (localStorage.getItem("token") || localStorage.getItem("adminToken")) : null;
      const [res, offRes] = await Promise.all([
        fetch(`${baseUrl}/products/all`).catch(() => null),
        token
          ? fetch(`${baseUrl}/admin/offline-products`, {
              headers: { Authorization: `Bearer ${token}` }
            }).catch(() => null)
          : Promise.resolve(null)
      ]);
      const products = res && res.ok ? await res.json() : [];
      const offlineProducts = offRes && offRes.ok ? await offRes.json() : [];
      allProducts = [
        ...(Array.isArray(products) ? products : []),
        ...(Array.isArray(offlineProducts) ? offlineProducts : [])
      ];
      _cachedAllProducts = allProducts;
      _cachedAllProductsAt = Date.now();
    }
    if (allProducts.length > 0) {
      return {
        ...docData,
        items: docData.items.map((it) => {
          if ((it.hsnCode || it.hsn || it.hsnSac || "").trim()) return it;
          const itemName = (it.name || it.description || it.title || "").trim().toLowerCase();
          const match = allProducts.find(
            (p) =>
              (it.productRef && p._id === it.productRef) ||
              (it.productId && p._id === it.productId) ||
              (it.sku && p.sku && p.sku === it.sku) ||
              (itemName && ((p.name || p.title || "").trim().toLowerCase() === itemName))
          );
          const hsnVal = match?.hsnCode || match?.hsn || "";
          return hsnVal ? { ...it, hsnCode: hsnVal, hsn: hsnVal } : it;
        })
      };
    }
  } catch (e) {
    console.warn("Could not enrich missing HSN codes in PDF:", e);
  }
  return docData;
}

export async function generateEtosmInvoicePdf(invoiceData, customAssets = {}, existingDoc = null) {
  invoiceData = await enrichItemsWithHsn(invoiceData);

  const doc = existingDoc || new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

  const primaryRed = [197, 27, 36]; // EToSM Crimson Red #c51b24
  const darkSlate = [15, 23, 42];  // Slate 900
  const bodyText = [51, 65, 85];   // Slate 700
  const mutedText = [100, 116, 139]; // Slate 500
  const borderLine = [209, 213, 219]; // Gray 300
  const lightBg = [243, 244, 246]; // Gray 100

  // Pre-load images & live store settings if not passed in customAssets
  let logoData = customAssets.logo || null;
  let signatureData = customAssets.signature || null;
  let liveSettings = customAssets.storeSettings || null;

  if (typeof window !== "undefined" || typeof fetch !== "undefined") {
    try {
      const [fLogo, fSig, fSettings] = await Promise.all([
        logoData ? Promise.resolve(logoData) : loadImageDataUrl("/invoice_logo.png").then(d => d || loadImageDataUrl("/logo1.png")),
        signatureData ? Promise.resolve(signatureData) : loadImageDataUrl("/invoice_signature.png"),
        liveSettings ? Promise.resolve(liveSettings) : fetchLiveStoreSettings()
      ]);
      logoData = fLogo || logoData;
      signatureData = fSig || signatureData;
      liveSettings = fSettings || liveSettings;
    } catch (e) {
      console.warn("Images/settings could not be loaded via fetch, will fallback gracefully:", e);
    }
  }
  const activeBankDetails = resolveBankDetails(invoiceData.bankDetails, liveSettings);

  // Common Header Drawer (Used on Page 1 and Page 2)
  const drawPageHeader = (pageNum, totalPages) => {
    // 0. Top Elegant Curved Background Wave (Official EToSM Header Design)
    doc.saveGraphicsState();
    doc.setFillColor(248, 233, 233); // Soft pastel blush #f8e9e9 from official PDF
    doc.moveTo(210, 42.5);
    doc.curveTo(196, 44, 168, 45, 118, 39);
    doc.curveTo(65, 33, 21, 35, 0, 37);
    doc.lineTo(0, 0);
    doc.lineTo(210, 0);
    doc.lineTo(210, 42.5);
    doc.fill();
    doc.restoreGraphicsState();

    // 1. Logo (Top Left)
    if (logoData) {
      try {
        doc.addImage(logoData, "PNG", 11, 10, 44, 12.1);
      } catch (e) {
        drawFallbackLogo(11, 10);
      }
    } else {
      drawFallbackLogo(11, 10);
    }

    // 2. Company Address (Top Right - Aligned to right 198mm)
    const rightX = 198;
    doc.setTextColor(...darkSlate);
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(9.5);
    doc.text("EToSM Technology", rightX, 9.5, { align: "right" });

    doc.setFont("Helvetica", "normal");
    doc.setFontSize(8.2);
    doc.setTextColor(...bodyText);
    doc.text("2/167B Merkukadu, Ramapuram", rightX, 13.8, { align: "right" });
    doc.text("Tiruchengodu, Namakkal, Tamil Nadu,", rightX, 18.0, { align: "right" });
    doc.text("India,637202", rightX, 22.2, { align: "right" });

    doc.text("Mobile:+91 8807080216", rightX, 27.2, { align: "right" });

    doc.setFont("Helvetica", "bold");
    doc.setTextColor(...darkSlate);
    doc.text("GSTIN: 33JUAPK4885G1ZD", rightX, 32.5, { align: "right" });
  };

  const drawFallbackLogo = (x, y) => {
    doc.setFillColor(...primaryRed);
    doc.rect(x, y, 9, 9, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(7);
    doc.text("✓", x + 2.5, y + 6.5);

    doc.setTextColor(...darkSlate);
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(14);
    doc.text("ETOSM", x + 12, y + 7);
    doc.setFontSize(6.5);
    doc.setFont("Helvetica", "normal");
    doc.text("TECHNOLOGY", x + 12, y + 10.5);
  };

  // Common Footer Drawer (Used on Page 1 and Page 2)
  const drawPageFooter = (pageNum, totalPages) => {
    // Subtle soft bottom wave shape from official PDF
    doc.saveGraphicsState();
    doc.setFillColor(244, 246, 248);
    doc.moveTo(89.81, 269.75);
    doc.curveTo(144.23, 276.88, 188.76, 273.88, 210, 271.54);
    doc.lineTo(210, 297);
    doc.lineTo(0, 297);
    doc.lineTo(0, 267.14);
    doc.curveTo(13.93, 265.07, 41.65, 263.44, 89.81, 269.75);
    doc.fill();
    doc.restoreGraphicsState();

    doc.setFont("Helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...bodyText);
    doc.text("info@etosmtechnology.in", 105, 285, { align: "center" });

    doc.setFontSize(8);
    doc.setTextColor(...mutedText);
    doc.text(`Page ${pageNum} / ${totalPages}`, 105, 290, { align: "center" });
  };

  // ==========================================================================
  // PAGE 1: TAX INVOICE
  // ==========================================================================
  drawPageHeader(1, 2);

  // 1. Customer Billed-To Block (Left Side) & Consignee Shipped-To Block (Right Side)
  const custX = 11;
  const shipX = 108;
  const blockStartY = 50;

  const customerName = invoiceData.customerName || invoiceData.customer?.name || "Customer / Organization";
  const customerCompany = (invoiceData.customerCompany || invoiceData.customer?.company || "").trim();
  const customerAddress = invoiceData.customerAddress || invoiceData.customer?.address || "";
  const customerGstin = invoiceData.customerGstin || invoiceData.customer?.gstin || "";
  const placeOfSupply = invoiceData.placeOfSupply || "Tamil Nadu";

  const hasSeparateShipping = Boolean(
    invoiceData.shippingSameAsBilling === false &&
    invoiceData.shippingAddress &&
    invoiceData.shippingAddress.trim() !== "" &&
    invoiceData.shippingAddress.trim() !== (customerAddress || "").trim()
  );

  const shippingName = invoiceData.shippingName || customerName;
  const shippingCompany = (invoiceData.shippingCompany || customerCompany || "").trim();
  const shippingAddress = invoiceData.shippingAddress || customerAddress;
  const shippingPhone = invoiceData.shippingPhone || invoiceData.customerPhone || "";

  // Line 1: Section Headers (Locked to exact same horizontal baseline)
  doc.setFont("Helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...primaryRed);
  doc.text("BILLED TO (BUYER):", custX, blockStartY);

  // Line 2: Entity / Customer Name
  const nameY = blockStartY + 4.2;
  doc.setFont("Helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...darkSlate);
  doc.text(customerName.slice(0, 60), custX, nameY);

  if (customerCompany) {
    doc.setFont("Helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...darkSlate);
    doc.text(customerCompany.slice(0, 60), custX, nameY + 4.0);
  }

  // Line 3 & 4: Addresses
  doc.setFont("Helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...bodyText);

  const addrStartY = nameY + (customerCompany ? 8.0 : 4.2);
  const addrLines = customerAddress ? doc.splitTextToSize(customerAddress, 85).slice(0, 2) : ["Tamil Nadu TN, India"];
  addrLines.forEach((line, idx) => {
    doc.text(line, custX, addrStartY + (idx * 3.8));
  });

  // Line 5: Footnote / Place of Supply
  const detailsY = addrStartY + (addrLines.length * 3.8);

  let leftDetailY = detailsY;
  if (customerGstin) {
    doc.text(`GSTIN: ${customerGstin}`, custX, leftDetailY);
    leftDetailY += 3.8;
  }
  doc.text(`Place of supply: ${placeOfSupply}`, custX, leftDetailY);

  // 2. Tax Invoice Title
  const titleY = 91;
  doc.setFont("Helvetica", "bold");
  doc.setFontSize(17);
  doc.setTextColor(...primaryRed);
  const invNumberText = invoiceData.invoiceNumber || "INV26-27-001";
  doc.text(`Tax Invoice ${invNumberText}`, 11, titleY);

  // 3. 4-Column Metadata Card
  const metaY = 96;
  doc.setFillColor(...lightBg);
  doc.roundedRect(11, metaY, 187, 14, 1.5, 1.5, "F");

  // Determine Source Order Number and Quotation Reference cleanly (never duplicate invoice number)
  const rawSource = invoiceData.sourceOrderNumber || invoiceData.orderNumber || invoiceData.source || invoiceData.orderId || "";
  const sourceVal = rawSource && rawSource !== invoiceData.invoiceNumber ? rawSource : "Direct Order";

  const rawRef = invoiceData.quotationReference || invoiceData.quotationNumber || invoiceData.reference || (invoiceData.paymentReference && invoiceData.paymentReference !== invoiceData.invoiceNumber ? invoiceData.paymentReference : "");
  const refVal = rawRef && rawRef !== invoiceData.invoiceNumber ? rawRef : "Standard Sale";

  const metaCols = [
    { label: "Invoice Date", val: formatDate(invoiceData.invoiceDate || Date.now()), x: 16 },
    { label: "Due Date", val: formatDate(invoiceData.dueDate || invoiceData.invoiceDate || Date.now()), x: 62 },
    { label: "Source Order #", val: sourceVal, x: 108 },
    { label: "Quotation Ref", val: refVal, x: 154 }
  ];

  metaCols.forEach((col) => {
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...mutedText);
    doc.text(col.label, col.x, metaY + 5.2);

    doc.setFont("Helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...darkSlate);

    const maxLen = 22;
    const strVal = String(col.val || "").trim();
    const displayVal = strVal.length > maxLen ? strVal.slice(0, maxLen - 1) + "…" : strVal;
    doc.text(displayVal, col.x, metaY + 10.5);
  });

  // 4. Line Items Table
  let tableY = 117;
  const colX = {
    desc: 14,
    hsn: 78,
    qty: 98,
    unitPrice: 120,
    disc: 135,
    taxable: 157,
    taxes: 170,
    amount: 196
  };

  // Table Header
  doc.setDrawColor(...borderLine);
  doc.setLineWidth(0.25);
  doc.line(11, tableY, 198, tableY);

  doc.setFont("Helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...bodyText);
  doc.text("Description", colX.desc, tableY + 4.8);
  doc.text("HSN/SAC", colX.hsn, tableY + 4.8);
  doc.text("Qty", colX.qty, tableY + 4.8, { align: "center" });
  doc.text("Unit Price", colX.unitPrice, tableY + 4.8, { align: "right" });
  doc.text("Disc", colX.disc, tableY + 4.8, { align: "right" });
  doc.text("Taxable", colX.taxable, tableY + 4.8, { align: "right" });
  doc.text("GST", colX.taxes, tableY + 4.8, { align: "center" });
  doc.text("Line Total", colX.amount, tableY + 4.8, { align: "right" });

  tableY += 6.5;
  doc.line(11, tableY, 198, tableY);
  tableY += 2;

  // Table Rows - filter out any empty / unfilled draft rows
  const rawItems = Array.isArray(invoiceData.items) ? invoiceData.items : [];
  const validItems = rawItems.filter((item) => {
    if (!item) return false;
    const name = (item.name || item.description || "").trim();
    // Empty name means blank uncompleted draft row
    if (!name) return false;
    // Dummy placeholder with 0 price means unconfigured row
    if (
      name.toLowerCase() === "product item" &&
      Number(item.unitPrice || 0) === 0 &&
      Number(item.totalAmount || 0) === 0
    ) {
      return false;
    }
    return true;
  });

  const fallbackItem = [
    {
      name: "Standard Electronic Component",
      sku: "ET-COMP-01",
      quantity: 1,
      unitPrice: Number(invoiceData.grossSubtotal || invoiceData.grandTotal || 0),
      taxableAmount: Number(invoiceData.grossSubtotal || invoiceData.grandTotal || 0),
      gstPercent: 18,
      hsn: "8507"
    }
  ];

  const items = validItems.length > 0
    ? validItems
    : (rawItems.length === 0 && Number(invoiceData.grandTotal || invoiceData.grossSubtotal || 0) > 0
        ? fallbackItem
        : []);

  doc.setFont("Helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...darkSlate);

  const shippingChargesVal = Number(invoiceData.shippingCharges || 0);
  const shippingGstRate = Number(invoiceData.shippingGstPercent || 0);
  const shippingTaxVal = Number(invoiceData.shippingTax || 0);
  const shippingSacCode = invoiceData.shippingSacCode || "996812";
  const shippingTaxableVal = invoiceData.shippingTaxable !== undefined
    ? Number(invoiceData.shippingTaxable || 0)
    : (shippingChargesVal > 0 && shippingGstRate > 0
        ? (invoiceData.shippingTaxInclusive ? Number((shippingChargesVal / (1 + shippingGstRate / 100)).toFixed(2)) : shippingChargesVal)
        : shippingChargesVal);
  const hasTaxableShipping = shippingChargesVal > 0 && (shippingTaxVal > 0 || shippingGstRate > 0);

  const printableItems = [...items];

  printableItems.forEach((item) => {
    const startRowY = tableY;
    const itemName = (item.name || item.description || "").trim() || "Product Item";
    const skuBadge = item.sku ? `[${item.sku}] ` : "";
    const isInclusive = Boolean(item.isTaxInclusive);
    const incBadge = isInclusive ? ` (Incl. GST Rs. ${Number(item.enteredPrice || item.unitPrice || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})` : "";
    const fullDesc = `${skuBadge}${itemName}${incBadge}`;

    doc.setFont("Helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...darkSlate);
    const descLines = doc.splitTextToSize(fullDesc, 62);
    const rowHeight = Math.max(8, descLines.length * 4.2 + 3);

    // Render multiline description
    descLines.forEach((line, lIdx) => {
      doc.text(line, colX.desc, startRowY + 3.8 + lIdx * 4.2);
    });

    const baselineY = startRowY + 3.8;
    const hsnVal = (item.hsnCode || item.hsn || "").trim();
    if (hsnVal) {
      doc.text(hsnVal, colX.hsn, baselineY);
    }

    const qtyVal = Number(item.quantity || 1);
    const qtyText = `${qtyVal.toFixed(2)} Units`;
    doc.text(qtyText, colX.qty, baselineY, { align: "center" });

    const taxPercent = item.gstPercent !== undefined ? item.gstPercent : 18;
    const baseUnitPrice = item.baseUnitPrice !== undefined
      ? item.baseUnitPrice
      : (item.taxableAmount !== undefined && qtyVal > 0
          ? (item.taxableAmount / qtyVal)
          : (isInclusive ? (Number(item.unitPrice || 0) / (1 + taxPercent / 100)) : Number(item.unitPrice || 0)));

    const enteredUnitPrice = Number(item.enteredPrice !== undefined ? item.enteredPrice : (item.unitPrice || 0));
    const priceText = enteredUnitPrice.toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
    doc.text(priceText, colX.unitPrice, baselineY, { align: "right" });

    const discText = Number(item.discountPercent || 0) > 0
      ? `${Number(item.discountPercent)}%`
      : (Number(item.discountAmount || 0) > 0 ? `${Number(item.discountAmount).toFixed(0)}` : "0%");
    doc.text(discText, colX.disc, baselineY, { align: "right" });

    const lineTaxable = item.taxableAmount !== undefined
      ? Number(item.taxableAmount)
      : (Number(baseUnitPrice || 0) * qtyVal);
    drawCurrencyAmount(doc, lineTaxable, colX.taxable, baselineY, 7.5, darkSlate, false);

    doc.text(`${taxPercent}%`, colX.taxes, baselineY, { align: "center" });

    const lineTotal = item.totalAmount !== undefined
      ? Number(item.totalAmount)
      : (lineTaxable * (1 + taxPercent / 100));
    drawCurrencyAmount(doc, lineTotal, colX.amount, baselineY, 7.5, darkSlate, false);

    tableY += rowHeight;
    doc.setDrawColor(...borderLine);
    doc.setLineWidth(0.15);
    doc.line(11, tableY, 198, tableY);
    tableY += 3;
  });

  // 5. Bottom Section: Split Left (Payment & Terms) & Right (Calculations Box)
  let splitY = Math.max(tableY + 4, 168);

  // LEFT COLUMN: Payment terms & Electronic document disclaimer
  const leftX = 11;
  doc.setFont("Helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...darkSlate);
  doc.text(`Payment terms: ${invoiceData.paymentTerms || "Immediate Payment"}`, leftX, splitY + 4);

  const invNum = invoiceData.invoiceNumber || "INV26-27-001";
  doc.text("Payment Communication: ", leftX, splitY + 11);
  doc.setFont("Helvetica", "bold");
  doc.text(invNum, leftX + 40, splitY + 11);

  const bankAcc = activeBankDetails.accountNumber;
  const bankName = activeBankDetails.bankName;
  const bankIfsc = activeBankDetails.ifscCode;
  const bankBranch = activeBankDetails.branch;
  const bankUpi = activeBankDetails.upiId;
  doc.setFont("Helvetica", "normal");
  doc.text("on this account: ", leftX, splitY + 16);
  doc.setFont("Helvetica", "bold");
  doc.text(`${bankAcc} - ${bankName}`, leftX + 26, splitY + 16);

  doc.setFont("Helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...bodyText);
  doc.text(
    bankBranch ? `IFSC: ${bankIfsc} | Branch: ${bankBranch}` : `IFSC: ${bankIfsc}`,
    leftX,
    splitY + 20.5
  );
  doc.text(`UPI ID: ${bankUpi}`, leftX, splitY + 24.5);

  let leftCursorY = splitY + 30.5;
  const page1Notes = String(invoiceData.notes || "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u00A0/g, " ")
    .trim();
  let remainingNotesText = "";
  if (page1Notes) {
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...darkSlate);
    doc.text("Terms & Conditions / Notes:", leftX, leftCursorY);
    leftCursorY += 4.2;

    doc.setFont("Helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...bodyText);
    const p1NoteLines = doc.splitTextToSize(page1Notes, 84);
    let printedCount = 0;
    for (const line of p1NoteLines) {
      if (leftCursorY > 248) break;
      doc.text(line, leftX, leftCursorY);
      leftCursorY += 3.6;
      printedCount += 1;
    }
    if (printedCount < p1NoteLines.length) {
      remainingNotesText = p1NoteLines.slice(printedCount).join(" ").trim();
    }
    leftCursorY += 2.5;
  }

  // Disclaimer text
  doc.setFont("Helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(...mutedText);
  const disclaimer =
    "This is an electronically generated document and hence does not require a physical signature. By completing the order on www.etosmtechnology.in, you agree to all the terms on \"Terms of Service\" Page on www.etosmtechnology.in.";
  const discLines = doc.splitTextToSize(disclaimer, 84);
  discLines.forEach((dLine, dIdx) => {
    const dy = leftCursorY + dIdx * 3.4;
    if (dy <= 272) {
      doc.text(dLine, leftX, dy);
    }
  });

  // RIGHT COLUMN: Untaxed, GST, Totals Box
  const summaryLeft = 120;
  const summaryRight = 198;
  let calcY = splitY;

  // Background for Untaxed Amount
  doc.setFillColor(...lightBg);
  doc.rect(summaryLeft, calcY, summaryRight - summaryLeft, 6.5, "F");
  doc.setFont("Helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...darkSlate);
  doc.text("Untaxed Amount", summaryLeft + 3, calcY + 4.5);
  const untaxedVal = invoiceData.grossSubtotal !== undefined
    ? Number(invoiceData.grossSubtotal || 0)
    : (invoiceData.taxableSubtotal || invoiceData.grandTotal || 0);
  drawCurrencyAmount(doc, untaxedVal, summaryRight - 3, calcY + 4.5, 8.5, darkSlate, false);
  calcY += 6.5;

  // Tax Rows
  const isInterState = Boolean(invoiceData.isInterState);
  const totalTax = Number(invoiceData.totalTax || 0);

  if (isInterState) {
    doc.text("IGST", summaryLeft + 3, calcY + 4.5);
    drawCurrencyAmount(doc, invoiceData.igstTotal || totalTax, summaryRight - 3, calcY + 4.5, 8.5, darkSlate, false);
    calcY += 6.5;
  } else {
    // SGST & CGST
    const cgstVal = invoiceData.cgstTotal !== undefined ? Number(invoiceData.cgstTotal) : Number((totalTax / 2).toFixed(2));
    let sgstVal = invoiceData.sgstTotal !== undefined ? Number(invoiceData.sgstTotal) : Number((totalTax - cgstVal).toFixed(2));
    if (!isInterState && totalTax > 0 && Math.abs((cgstVal + sgstVal) - totalTax) > 0.005) {
      sgstVal = Number((totalTax - cgstVal).toFixed(2));
    }
    doc.text("SGST/UTGST", summaryLeft + 3, calcY + 4.5);
    drawCurrencyAmount(doc, sgstVal, summaryRight - 3, calcY + 4.5, 8.5, darkSlate, false);
    calcY += 6.5;

    // Background for CGST
    doc.setFillColor(...lightBg);
    doc.rect(summaryLeft, calcY, summaryRight - summaryLeft, 6.5, "F");
    doc.text("CGST", summaryLeft + 3, calcY + 4.5);
    drawCurrencyAmount(doc, cgstVal, summaryRight - 3, calcY + 4.5, 8.5, darkSlate, false);
    calcY += 6.5;
  }

  // Discount row if present
  if (Number(invoiceData.totalDiscount || 0) > 0) {
    doc.text("Discount", summaryLeft + 3, calcY + 4.5);
    drawCurrencyAmount(doc, -Math.abs(Number(invoiceData.totalDiscount)), summaryRight - 3, calcY + 4.5, 8.5, darkSlate, false);
    calcY += 6.5;
  }

  // Shipping row in summary box
  if (shippingChargesVal > 0) {
    doc.text(`Shipping & Freight (SAC ${shippingSacCode})`, summaryLeft + 3, calcY + 4.5);
    drawCurrencyAmount(doc, hasTaxableShipping ? shippingTaxableVal : shippingChargesVal, summaryRight - 3, calcY + 4.5, 8.5, darkSlate, false);
    calcY += 6.5;
  }

  // Total Line Divider
  doc.setDrawColor(...borderLine);
  doc.setLineWidth(0.3);
  doc.line(summaryLeft, calcY, summaryRight, calcY);

  // Total Row in Red
  calcY += 5;
  doc.setFont("Helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(...primaryRed);
  doc.text("Total", summaryLeft + 3, calcY);
  drawCurrencyAmount(doc, invoiceData.grandTotal || 0, summaryRight - 3, calcY, 9.5, primaryRed, true);

  calcY += 6;

  // Total Amount in Words
  doc.setFont("Helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...mutedText);
  doc.text("Total amount in words:", summaryRight, calcY, { align: "right" });
  calcY += 4;

  const words = invoiceData.amountInWords || numberToWordsINR(invoiceData.grandTotal || 0);
  doc.setFont("Helvetica", "normal");
  doc.setTextColor(...darkSlate);
  doc.text(words, summaryRight, calcY, { align: "right" });

  // 6. Authorized Signatory Block
  let signY = Math.max(calcY + 12, splitY + 48);
  const signX = 160;

  if (signatureData) {
    try {
      doc.addImage(signatureData, "PNG", signX - 18, signY - 11, 36, 12.7);
    } catch (e) {
      // ignore
    }
  }

  doc.setDrawColor(...darkSlate);
  doc.setLineWidth(0.3);
  doc.line(signX - 25, signY + 3, signX + 25, signY + 3);

  doc.setFont("Helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...darkSlate);
  doc.text("Authorized signatory", signX, signY + 7.5, { align: "center" });

  drawPageFooter(1, 2);

  // ==========================================================================
  // PAGE 2: HSN SUMMARY TABLE
  // ==========================================================================
  doc.addPage();
  drawPageHeader(2, 2);

  // Page 2: Remaining Terms & Conditions (if overflowed from Page 1)
  let page2CursorY = 46;
  if (remainingNotesText) {
    doc.setFont("Helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...bodyText);
    const p2Lines = doc.splitTextToSize(remainingNotesText, 186);
    for (const line of p2Lines) {
      if (page2CursorY > 240) break;
      doc.text(line, 11, page2CursorY);
      page2CursorY += 4.2;
    }
    page2CursorY += 6;
  }

  // Title: HSN Summary (move to a new page if Terms & Conditions pushed it too low)
  let hsnTitleY = remainingNotesText ? Math.max(52, page2CursorY) : 52;
  if (hsnTitleY > 225) {
    doc.addPage();
    drawPageHeader(doc.getNumberOfPages(), doc.getNumberOfPages());
    hsnTitleY = 52;
  }
  doc.setFont("Helvetica", "bold");
  doc.setFontSize(15);
  doc.setTextColor(...darkSlate);
  doc.text("HSN Summary", 11, hsnTitleY);

  // HSN Table Header
  let hsnTableY = hsnTitleY + 8;
  doc.setFillColor(...lightBg);
  doc.rect(11, hsnTableY, 187, 7, "F");

  doc.setDrawColor(...borderLine);
  doc.setLineWidth(0.25);
  doc.line(11, hsnTableY, 198, hsnTableY);
  doc.line(11, hsnTableY + 7, 198, hsnTableY + 7);

  doc.setFont("Helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...bodyText);

  const hsnCols = {
    hsn: 14,
    qty: 55,
    rate: 85,
    taxable: 125,
    sgst: 162,
    cgst: 196
  };

  doc.text("HSN/SAC", hsnCols.hsn, hsnTableY + 4.8);
  doc.text("Quantity", hsnCols.qty, hsnTableY + 4.8);
  doc.text("Rate %", hsnCols.rate, hsnTableY + 4.8);
  doc.text("Taxable Value", hsnCols.taxable, hsnTableY + 4.8, { align: "right" });
  if (isInterState) {
    doc.text("IGST", hsnCols.cgst, hsnTableY + 4.8, { align: "right" });
  } else {
    doc.text("SGST/UTGST", hsnCols.sgst, hsnTableY + 4.8, { align: "right" });
    doc.text("CGST", hsnCols.cgst, hsnTableY + 4.8, { align: "right" });
  }

  hsnTableY += 7;

  // Group items (including taxable shipping SAC 996812) by HSN/SAC Code & GST Rate
  const hsnMap = {};
  printableItems.forEach((item) => {
    const code = (item.hsnCode || item.hsn || "").trim();
    const qty = Number(item.quantity || 1);
    const gstRate = item.gstPercent !== undefined ? Number(item.gstPercent) : 18;
    const baseUnit = item.baseUnitPrice !== undefined
      ? Number(item.baseUnitPrice)
      : (item.isTaxInclusive ? Number(item.unitPrice || 0) / (1 + gstRate / 100) : Number(item.unitPrice || 0));
    const taxable = item.taxableAmount !== undefined
      ? Number(item.taxableAmount)
      : baseUnit * qty;
    const key = `${code}_${gstRate}`;

    if (!hsnMap[key]) {
      hsnMap[key] = {
        hsn: code,
        quantity: 0,
        rate: gstRate,
        taxableValue: 0
      };
    }
    hsnMap[key].quantity += qty;
    hsnMap[key].taxableValue += taxable;
  });

  // Render HSN summary rows
  Object.values(hsnMap).forEach((hsnRow) => {
    const rowY = hsnTableY + 5;
    doc.setFont("Helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...darkSlate);

    doc.text(hsnRow.hsn, hsnCols.hsn, rowY);
    doc.text(`${hsnRow.quantity.toFixed(1)} (Units)`, hsnCols.qty, rowY);
    doc.text(`${hsnRow.rate.toFixed(1)}`, hsnCols.rate, rowY);

    drawCurrencyAmount(doc, hsnRow.taxableValue, hsnCols.taxable, rowY, 8.5, darkSlate, false);

    const taxAmount = (hsnRow.taxableValue * hsnRow.rate) / 100;
    if (isInterState) {
      drawCurrencyAmount(doc, taxAmount, hsnCols.cgst, rowY, 8.5, darkSlate, false);
    } else {
      const halfTax = taxAmount / 2;
      drawCurrencyAmount(doc, halfTax, hsnCols.sgst, rowY, 8.5, darkSlate, false);
      drawCurrencyAmount(doc, halfTax, hsnCols.cgst, rowY, 8.5, darkSlate, false);
    }

    hsnTableY += 7.5;
    doc.setDrawColor(...borderLine);
    doc.setLineWidth(0.15);
    doc.line(11, hsnTableY, 198, hsnTableY);
  });

  // Render full Terms & Conditions / Customer Notes (supports unlimited length across pages)
  const rawNotes = String(invoiceData.notes || "").trim();
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawPageFooter(p, totalPages);
  }

  return doc;
}

// Trigger direct browser print dialog for the generated official Tax Invoice PDF
export async function printEtosmInvoicePdf(invoiceData, customAssets = {}) {
  const doc = await generateEtosmInvoicePdf(invoiceData, customAssets);
  doc.autoPrint();
  const blobUrl = doc.output("bloburl");

  // Open in new window/tab for full PDF preview & print dialog
  const printWindow = window.open(blobUrl, "_blank");
  if (!printWindow || printWindow.closed || typeof printWindow.closed === "undefined") {
    // Popup was blocked by browser, fallback to hidden iframe print
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.src = blobUrl;
    document.body.appendChild(iframe);
    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch (err) {
        console.warn("Iframe print error:", err);
      }
    };
  }
}

// Helper: Format Date string as DD/MM/YYYY
function formatDate(d) {
  if (!d) return new Date().toLocaleDateString("en-GB");
  const dateObj = new Date(d);
  if (isNaN(dateObj.getTime())) return String(d);
  const day = String(dateObj.getDate()).padStart(2, "0");
  const month = String(dateObj.getMonth() + 1).padStart(2, "0");
  const year = dateObj.getFullYear();
  return `${day}/${month}/${year}`;
}

/**
 * Generate official EToSM Credit Note PDF matching official Tax Invoice vector template
 * @param {Object} cn - Credit note record or form state
 * @param {Object} customAssets - Optional pre-loaded base64 assets
 * @returns {Promise<jsPDF>} - Ready-to-save jsPDF document
 */
export async function generateEtosmCreditNotePdf(cn, customAssets = {}) {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

  // Match official Tax Invoice palette & vector styling (BUG-006)
  const primaryRed = [227, 0, 15];
  const darkSlate = [30, 41, 59];
  const bodyText = [71, 85, 105];
  const mutedText = [100, 116, 139];
  const lightBg = [248, 250, 252];
  const borderLine = [226, 232, 240];

  let logoData = customAssets.logo || null;
  let signatureData = customAssets.signature || null;
  let liveSettings = customAssets.storeSettings || null;

  if (typeof window !== "undefined" || typeof fetch !== "undefined") {
    try {
      const [fLogo, fSig, fSettings] = await Promise.all([
        logoData ? Promise.resolve(logoData) : loadImageDataUrl("/invoice_logo.png").then((d) => d || loadImageDataUrl("/logo1.png")),
        signatureData ? Promise.resolve(signatureData) : loadImageDataUrl("/invoice_signature.png"),
        liveSettings ? Promise.resolve(liveSettings) : fetchLiveStoreSettings()
      ]);
      logoData = fLogo || logoData;
      signatureData = fSig || signatureData;
      liveSettings = fSettings || liveSettings;
    } catch (e) {
      console.warn("Images/settings could not be loaded via fetch, will fallback gracefully:", e);
    }
  }
  const fallbackCreditNoteNumber = formatDocumentNumberFromSettings(
    liveSettings?.creditNotePrefix,
    "CN",
    liveSettings?.creditNoteSequence
  );

  const drawFallbackLogo = (x, y) => {
    doc.setFillColor(...primaryRed);
    doc.rect(x, y, 9, 9, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(7);
    doc.text("ET", x + 2, y + 6.5);

    doc.setTextColor(...darkSlate);
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(14);
    doc.text("ETOSM", x + 12, y + 7);
    doc.setFontSize(6.5);
    doc.setFont("Helvetica", "normal");
    doc.text("TECHNOLOGY", x + 12, y + 10.5);
  };

  const drawPageHeader = () => {
    doc.saveGraphicsState();
    doc.setFillColor(248, 233, 233);
    doc.moveTo(210, 42.5);
    doc.curveTo(196, 44, 168, 45, 118, 39);
    doc.curveTo(65, 33, 21, 35, 0, 37);
    doc.lineTo(0, 0);
    doc.lineTo(210, 0);
    doc.lineTo(210, 42.5);
    doc.fill();
    doc.restoreGraphicsState();

    if (logoData) {
      try {
        doc.addImage(logoData, "PNG", 11, 10, 44, 12.1);
      } catch (e) {
        drawFallbackLogo(11, 10);
      }
    } else {
      drawFallbackLogo(11, 10);
    }

    const rightX = 198;
    doc.setTextColor(...darkSlate);
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(9.5);
    doc.text("EToSM Technology", rightX, 9.5, { align: "right" });

    doc.setFont("Helvetica", "normal");
    doc.setFontSize(8.2);
    doc.setTextColor(...bodyText);
    doc.text("2/167B Merkukadu, Ramapuram", rightX, 13.8, { align: "right" });
    doc.text("Tiruchengodu, Namakkal, Tamil Nadu,", rightX, 18.0, { align: "right" });
    doc.text("India,637202", rightX, 22.2, { align: "right" });
    doc.text("Mobile:+91 8807080216", rightX, 27.2, { align: "right" });

    doc.setFont("Helvetica", "bold");
    doc.setTextColor(...darkSlate);
    doc.text("GSTIN: 33JUAPK4885G1ZD", rightX, 32.5, { align: "right" });
  };

  const drawPageFooter = (pageNum, totalPages) => {
    doc.saveGraphicsState();
    doc.setFillColor(244, 246, 248);
    doc.moveTo(89.81, 269.75);
    doc.curveTo(144.23, 276.88, 188.76, 273.88, 210, 271.54);
    doc.lineTo(210, 297);
    doc.lineTo(0, 297);
    doc.lineTo(0, 267.14);
    doc.curveTo(13.93, 265.07, 41.65, 263.44, 89.81, 269.75);
    doc.fill();
    doc.restoreGraphicsState();

    doc.setFont("Helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...bodyText);
    doc.text("info@etosmtechnology.in", 105, 285, { align: "center" });

    doc.setFontSize(8);
    doc.setTextColor(...mutedText);
    doc.text(`Page ${pageNum} / ${totalPages}`, 105, 290, { align: "center" });
  };

  drawPageHeader();

  // 1. Billed To / Credit Issued To & Consignee Blocks (Same layout as Tax Invoice)
  const custX = 11;
  const shipX = 108;
  const blockStartY = 50;

  const customerName = String(cn.customerName || "Customer / Organization").trim();
  const customerAddress = String(cn.customerAddress || "").trim();
  const customerGstin = String(cn.customerGstin || "").trim();
  const pos = String(cn.placeOfSupply || "33 - Tamil Nadu").trim();
  const isInterState = cn.isInterState !== undefined
    ? Boolean(cn.isInterState)
    : (!pos.includes("33") && !pos.toLowerCase().includes("tamil nadu"));

  doc.setFont("Helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...primaryRed);
  doc.text("CREDIT ISSUED TO (BUYER):", custX, blockStartY);
  doc.text("ORIGINAL REFERENCE & SUPPLY:", shipX, blockStartY);

  const nameY = blockStartY + 4.2;
  doc.setFont("Helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...darkSlate);
  doc.text(customerName.slice(0, 42), custX, nameY);
  doc.text(cn.invoiceNumber ? `Against Invoice #${cn.invoiceNumber}` : "Standalone Credit Note", shipX, nameY);

  doc.setFont("Helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...bodyText);

  const addrStartY = nameY + 4.2;
  const addrLines = customerAddress ? doc.splitTextToSize(customerAddress, 85).slice(0, 2) : ["Tamil Nadu TN, India"];
  addrLines.forEach((line, idx) => {
    doc.text(line, custX, addrStartY + idx * 3.8);
  });

  doc.text(`Reason: ${String(cn.reason || "Goods Returned").slice(0, 42)}`, shipX, addrStartY);
  doc.text(`Tax Regime: ${isInterState ? "Inter-State (IGST 100%)" : "Intra-State (CGST + SGST)"}`, shipX, addrStartY + 3.8);

  const detailsY = addrStartY + Math.max(addrLines.length, 2) * 3.8;
  let leftDetailY = detailsY;
  if (customerGstin) {
    doc.text(`GSTIN: ${customerGstin.toUpperCase()}`, custX, leftDetailY);
    leftDetailY += 3.8;
  }
  doc.text(`Place of supply: ${pos}`, custX, leftDetailY);
  if (cn.customerPhone) {
    doc.text(`Contact: ${cn.customerPhone}`, shipX, detailsY);
  }

  // 2. Credit Note Heading (Matching Tax Invoice Red Display Title)
  const titleY = 91;
  doc.setFont("Helvetica", "bold");
  doc.setFontSize(17);
  doc.setTextColor(...primaryRed);
  doc.text(`Credit Note ${cn.creditNoteNumber || fallbackCreditNoteNumber}`, 11, titleY);

  // 3. 4-Column Metadata Strip (Matching Tax Invoice #f8fafc Strip)
  const metaY = 96;
  doc.setFillColor(...lightBg);
  doc.roundedRect(11, metaY, 187, 14, 1.5, 1.5, "F");

  const metaCols = [
    { label: "Credit Note Date", val: formatDate(cn.creditNoteDate || Date.now()), x: 16 },
    { label: "Original Invoice #", val: cn.invoiceNumber || "Standalone", x: 62 },
    { label: "Status", val: String(cn.status || "Issued"), x: 108 },
    { label: "Refund Method", val: String(cn.refundMode || "Adjust in Invoice"), x: 154 }
  ];

  metaCols.forEach((col) => {
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...mutedText);
    doc.text(col.label, col.x, metaY + 5.2);

    doc.setFont("Helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...darkSlate);
    const strVal = String(col.val || "").trim();
    const displayVal = strVal.length > 22 ? `${strVal.slice(0, 21)}…` : strVal;
    doc.text(displayVal, col.x, metaY + 10.5);
  });

  // 4. Line Items Table (Matching Tax Invoice Columns & Margins, Concise Product Title Only)
  let tableY = 117;
  const colX = {
    desc: 14,
    hsn: 96,
    qty: 122,
    unitPrice: 150,
    taxes: 166,
    amount: 196
  };

  const drawTableHeader = (yPos) => {
    doc.setDrawColor(...borderLine);
    doc.setLineWidth(0.25);
    doc.line(11, yPos, 198, yPos);

    doc.setFont("Helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...bodyText);
    doc.text("Description", colX.desc, yPos + 4.8);
    doc.text("HSN/SAC", colX.hsn, yPos + 4.8);
    doc.text("Quantity", colX.qty, yPos + 4.8, { align: "center" });
    doc.text("Unit Price", colX.unitPrice, yPos + 4.8, { align: "right" });
    doc.text("Taxes", colX.taxes, yPos + 4.8);
    doc.text("Amount", colX.amount, yPos + 4.8, { align: "right" });

    doc.line(11, yPos + 6.5, 198, yPos + 6.5);
    return yPos + 8.5;
  };

  tableY = drawTableHeader(tableY);

  const rawItems = Array.isArray(cn.items) ? cn.items : [];
  const validItems = rawItems.filter((i) => i && (i.name || i.title || i.productName));
  const items = validItems.length > 0 ? validItems : [
    {
      name: "Credit Adjustment / Returned Goods",
      hsn: "8507",
      quantity: 1,
      unitPrice: Number(cn.subtotal || cn.totalCreditAmount || 0),
      gstPercent: 18
    }
  ];

  doc.setFont("Helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...darkSlate);

  items.forEach((item) => {
    const rawName = String(item.name || item.title || item.productName || "Product Item")
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const skuBadge = item.sku && !rawName.toLowerCase().includes(String(item.sku).toLowerCase()) ? `[${item.sku}] ` : "";
    const conciseTitle = `${skuBadge}${rawName}`;

    const descLines = doc.splitTextToSize(conciseTitle, 78);
    const rowHeight = Math.max(8, descLines.length * 4.2 + 3);

    if (tableY + rowHeight > 228) {
      drawPageFooter(1, 2);
      doc.addPage();
      drawPageHeader();
      tableY = drawTableHeader(52);
    }

    const startRowY = tableY;
    const baselineY = startRowY + 3.8;

    doc.setFont("Helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...darkSlate);
    descLines.forEach((line, lIdx) => {
      doc.text(line, colX.desc, baselineY + lIdx * 4.2);
    });

    const hsnVal = String(item.hsnCode || item.hsn || "").trim();
    if (hsnVal) {
      doc.text(hsnVal, colX.hsn, baselineY);
    }

    const qtyVal = item.quantity !== undefined && item.quantity !== null && item.quantity !== "" ? Number(item.quantity) || 0 : 1;
    doc.text(`${qtyVal.toFixed(2)} Units`, colX.qty, baselineY, { align: "center" });

    const taxPercent = item.gstPercent !== undefined ? Number(item.gstPercent) : 18;
    const baseUnitPrice = item.baseUnitPrice !== undefined
      ? Number(item.baseUnitPrice)
      : Number(item.unitPrice || 0);

    const priceText = baseUnitPrice.toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
    doc.text(priceText, colX.unitPrice, baselineY, { align: "right" });

    doc.text(`GST ${taxPercent}%`, colX.taxes, baselineY);

    const lineAmount = item.taxableAmount !== undefined
      ? Number(item.taxableAmount)
      : baseUnitPrice * qtyVal;
    drawCurrencyAmount(doc, lineAmount, colX.amount, baselineY, 8, darkSlate, false);

    tableY += rowHeight;
    doc.setDrawColor(...borderLine);
    doc.setLineWidth(0.15);
    doc.line(11, tableY, 198, tableY);
    tableY += 3;
  });

  // 5. Bottom Section: Split Left (Audit Notes) & Right (Calculations Box Matching Invoice)
  let splitY = Math.max(tableY + 4, 168);
  if (splitY > 225) {
    doc.addPage();
    drawPageHeader();
    splitY = 55;
  }

  const leftX = 11;
  doc.setFont("Helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...darkSlate);
  doc.text("Credit Note Audit & GST Reversal Notes", leftX, splitY + 4);

  doc.setFont("Helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...bodyText);
  doc.text(`Reason: ${String(cn.reason || "Goods Returned")}`, leftX, splitY + 9);

  if (cn.notes && String(cn.notes).trim()) {
    const noteLines = doc.splitTextToSize(`Note: ${String(cn.notes).trim()}`, 94).slice(0, 2);
    noteLines.forEach((nl, nIdx) => {
      doc.text(nl, leftX, splitY + 14 + nIdx * 3.8);
    });
  }

  doc.setFont("Helvetica", "italic");
  doc.setFontSize(7.5);
  doc.setTextColor(...mutedText);
  doc.text("This is an electronically generated statutory Credit Note.", leftX, splitY + 25);

  // Right Column Calculations Box
  const summaryLeft = 112;
  const summaryRight = 198;
  let calcY = splitY;

  doc.setFillColor(...lightBg);
  doc.rect(summaryLeft, calcY, summaryRight - summaryLeft, 6.5, "F");

  doc.setFont("Helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...darkSlate);
  doc.text("Untaxed Amount", summaryLeft + 3, calcY + 4.5);
  const taxableSubtotal = Number(cn.subtotal ?? items.reduce((s, it) => s + Number(it.taxableAmount ?? (Number(it.unitPrice || 0) * Number(it.quantity || 1))), 0));
  drawCurrencyAmount(doc, taxableSubtotal, summaryRight - 3, calcY + 4.5, 8.5, darkSlate, false);
  calcY += 6.5;

  const totalTax = Number(cn.totalTax || 0);
  if (isInterState) {
    doc.text("IGST", summaryLeft + 3, calcY + 4.5);
    drawCurrencyAmount(doc, cn.igstTotal !== undefined ? Number(cn.igstTotal) : totalTax, summaryRight - 3, calcY + 4.5, 8.5, darkSlate, false);
    calcY += 6.5;
  } else {
    const halfTax = totalTax / 2;
    const cgstVal = cn.cgstTotal !== undefined ? Number(cn.cgstTotal) : Math.round(halfTax * 100) / 100;
    const sgstVal = cn.sgstTotal !== undefined ? Number(cn.sgstTotal) : Math.round((totalTax - cgstVal) * 100) / 100;

    doc.text("SGST/UTGST", summaryLeft + 3, calcY + 4.5);
    drawCurrencyAmount(doc, sgstVal, summaryRight - 3, calcY + 4.5, 8.5, darkSlate, false);
    calcY += 6.5;

    doc.setFillColor(...lightBg);
    doc.rect(summaryLeft, calcY, summaryRight - summaryLeft, 6.5, "F");
    doc.text("CGST", summaryLeft + 3, calcY + 4.5);
    drawCurrencyAmount(doc, cgstVal, summaryRight - 3, calcY + 4.5, 8.5, darkSlate, false);
    calcY += 6.5;
  }

  doc.setDrawColor(...borderLine);
  doc.setLineWidth(0.3);
  doc.line(summaryLeft, calcY, summaryRight, calcY);

  calcY += 5;
  doc.setFont("Helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(...primaryRed);
  doc.text("Total Credit", summaryLeft + 3, calcY);
  const grandCredit = Number(cn.totalCreditAmount ?? (taxableSubtotal + totalTax));
  drawCurrencyAmount(doc, grandCredit, summaryRight - 3, calcY, 9.5, primaryRed, true);

  calcY += 6;
  doc.setFont("Helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...mutedText);
  doc.text("Total amount in words:", summaryRight, calcY, { align: "right" });
  calcY += 4;

  doc.setTextColor(...darkSlate);
  const wordsText = doc.splitTextToSize(numberToWordsINR(grandCredit), 86);
  wordsText.slice(0, 2).forEach((wLine, wIdx) => {
    doc.text(wLine, summaryRight, calcY + wIdx * 3.8, { align: "right" });
  });

  // 6. Authorized Signatory Block (Matches Invoice PDF)
  const signY = Math.max(calcY + 14, splitY + 44);
  const signX = 160;
  if (signatureData) {
    try {
      doc.addImage(signatureData, "PNG", signX - 18, signY - 11, 36, 12.7);
    } catch (e) {
      // ignore
    }
  }
  doc.setDrawColor(...darkSlate);
  doc.setLineWidth(0.3);
  doc.line(signX - 25, signY + 3, signX + 25, signY + 3);
  doc.setFont("Helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...darkSlate);
  doc.text("Authorized signatory", signX, signY + 7.5, { align: "center" });

  const pageCount = doc.internal.getNumberOfPages();
  drawPageFooter(pageCount, pageCount);
  return doc;
}

// Trigger direct browser print dialog for the generated official Credit Note PDF
export async function printEtosmCreditNotePdf(creditNoteData, customAssets = {}) {
  const doc = await generateEtosmCreditNotePdf(creditNoteData, customAssets);
  doc.autoPrint();
  const blobUrl = doc.output("bloburl");

  const printWindow = window.open(blobUrl, "_blank");
  if (!printWindow || printWindow.closed || typeof printWindow.closed === "undefined") {
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.src = blobUrl;
    document.body.appendChild(iframe);
    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch (err) {
        console.warn("Iframe print error:", err);
      }
    };
  }
}

/**
 * BUG-014: Match quotation design to invoice layout
 * Generates an official Price Quotation PDF matching the exact branding, typography,
 * table styling, HSN column, and spacing of the official Tax Invoice PDF.
 */
export async function generateEtosmQuotationPdf(quotationData, customAssets = {}) {
  quotationData = await enrichItemsWithHsn(quotationData);
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

  const primaryRed = [197, 27, 36]; // EToSM Crimson Red #c51b24
  const darkSlate = [15, 23, 42];  // Slate 900
  const bodyText = [51, 65, 85];   // Slate 700
  const mutedText = [100, 116, 139]; // Slate 500
  const borderLine = [209, 213, 219]; // Gray 300
  const lightBg = [243, 244, 246]; // Gray 100

  // Pre-load images & live store settings if not passed in customAssets
  let logoData = customAssets.logo || null;
  let signatureData = customAssets.signature || null;
  let liveSettings = customAssets.storeSettings || null;

  if (typeof window !== "undefined" || typeof fetch !== "undefined") {
    try {
      const [fLogo, fSig, fSettings] = await Promise.all([
        logoData ? Promise.resolve(logoData) : loadImageDataUrl("/invoice_logo.png").then(d => d || loadImageDataUrl("/logo1.png")),
        signatureData ? Promise.resolve(signatureData) : loadImageDataUrl("/invoice_signature.png"),
        liveSettings ? Promise.resolve(liveSettings) : fetchLiveStoreSettings()
      ]);
      logoData = fLogo || logoData;
      signatureData = fSig || signatureData;
      liveSettings = fSettings || liveSettings;
    } catch (e) {
      console.warn("Images/settings could not be loaded via fetch, will fallback gracefully:", e);
    }
  }
  const activeBankDetails = resolveBankDetails(quotationData.bankDetails, liveSettings);

  // Draw Header
  const drawPageHeader = () => {
    doc.saveGraphicsState();
    doc.setFillColor(248, 233, 233); // Soft pastel blush #f8e9e9 from official PDF
    doc.moveTo(210, 42.5);
    doc.curveTo(196, 44, 168, 45, 118, 39);
    doc.curveTo(65, 33, 21, 35, 0, 37);
    doc.lineTo(0, 0);
    doc.lineTo(210, 0);
    doc.lineTo(210, 42.5);
    doc.fill();
    doc.restoreGraphicsState();

    // Logo
    if (logoData) {
      try {
        doc.addImage(logoData, "PNG", 11, 10, 44, 12.1);
      } catch (e) {
        drawFallbackLogo(11, 10);
      }
    } else {
      drawFallbackLogo(11, 10);
    }

    // Company Address
    const rightX = 198;
    doc.setTextColor(...darkSlate);
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(9.5);
    doc.text("EToSM Technology", rightX, 9.5, { align: "right" });

    doc.setFont("Helvetica", "normal");
    doc.setFontSize(8.2);
    doc.setTextColor(...bodyText);
    doc.text("2/167B Merkukadu, Ramapuram", rightX, 13.8, { align: "right" });
    doc.text("Tiruchengodu, Namakkal, Tamil Nadu,", rightX, 18.0, { align: "right" });
    doc.text("India, 637202", rightX, 22.2, { align: "right" });
    doc.text("Mobile: +91 8807080216", rightX, 27.2, { align: "right" });

    doc.setFont("Helvetica", "bold");
    doc.setTextColor(...darkSlate);
    doc.text("GSTIN: 33JUAPK4885G1ZD", rightX, 32.5, { align: "right" });
  };

  const drawFallbackLogo = (x, y) => {
    doc.setFillColor(...primaryRed);
    doc.rect(x, y, 9, 9, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(7);
    doc.text("✓", x + 2.5, y + 6.5);

    doc.setTextColor(...darkSlate);
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(14);
    doc.text("ETOSM", x + 12, y + 7);
    doc.setFontSize(6.5);
    doc.setFont("Helvetica", "normal");
    doc.text("TECHNOLOGY", x + 12, y + 10.5);
  };

  const drawPageFooter = (pageNum = 1, totalPages = 1) => {
    doc.saveGraphicsState();
    doc.setFillColor(244, 246, 248);
    doc.moveTo(89.81, 269.75);
    doc.curveTo(144.23, 276.88, 188.76, 273.88, 210, 271.54);
    doc.lineTo(210, 297);
    doc.lineTo(0, 297);
    doc.lineTo(0, 267.14);
    doc.curveTo(13.93, 265.07, 41.65, 263.44, 89.81, 269.75);
    doc.fill();
    doc.restoreGraphicsState();

    doc.setFont("Helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...bodyText);
    doc.text("info@etosmtechnology.in", 105, 285, { align: "center" });

    doc.setFontSize(8);
    doc.setTextColor(...mutedText);
    doc.text(`Page ${pageNum} / ${totalPages}`, 105, 290, { align: "center" });
  };

  drawPageHeader();

  // 1. Customer Billed-To Block
  const custX = 11;
  const shipX = 108;
  const blockStartY = 50;

  const customerName = quotationData.customerName || "Valued Client";
  const customerCompany = quotationData.customerCompany || "";
  const customerAddress = quotationData.customerAddress || "";
  const customerGstin = quotationData.customerGstin || "";
  const placeOfSupply = quotationData.placeOfSupply || "33 - Tamil Nadu";

  const hasSeparateShipping = Boolean(
    quotationData.shippingSameAsBilling === false &&
    quotationData.shippingAddress &&
    quotationData.shippingAddress.trim() !== "" &&
    quotationData.shippingAddress.trim() !== customerAddress.trim()
  );

  const shippingName = quotationData.shippingName || customerName;
  const shippingCompany = quotationData.shippingCompany || customerCompany;
  const shippingAddress = quotationData.shippingAddress || customerAddress;
  const shippingPhone = quotationData.shippingPhone || quotationData.customerPhone || "";

  // Line 1: Headers (Locked to exact same horizontal baseline)
  doc.setFont("Helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...primaryRed);
  doc.text("BUYER:", custX, blockStartY);
  doc.text("DELIVERY SITE / DISPATCH TO:", shipX, blockStartY);

  // Line 2: Entity / Customer Names (Locked to exact same horizontal baseline)
  const nameY = blockStartY + 4.2;
  doc.setFont("Helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...darkSlate);
  const billedDisplayName = customerCompany ? `${customerName} (${customerCompany})` : customerName;
  const shippedDisplayName = shippingCompany ? `${shippingName} (${shippingCompany})` : shippingName;
  doc.text(billedDisplayName.slice(0, 46), custX, nameY);
  doc.text(shippedDisplayName.slice(0, 46), shipX, nameY);

  // Line 3 & 4: Addresses (Locked to exact same horizontal baseline)
  doc.setFont("Helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...bodyText);

  const addrStartY = nameY + 4.2;
  const addrLines = customerAddress ? doc.splitTextToSize(customerAddress, 85).slice(0, 2) : ["Tamil Nadu TN, India"];
  addrLines.forEach((line, idx) => {
    doc.text(line, custX, addrStartY + (idx * 3.8));
  });

  const targetShipAddr = hasSeparateShipping ? shippingAddress : customerAddress;
  const shipAddrLines = targetShipAddr ? doc.splitTextToSize(targetShipAddr, 85).slice(0, 2) : ["Tamil Nadu TN, India"];
  shipAddrLines.forEach((line, idx) => {
    doc.text(line, shipX, addrStartY + (idx * 3.8));
  });

  // Line 5: Details / Contact (Locked to exact same baseline)
  const detailsY = addrStartY + (Math.max(addrLines.length, shipAddrLines.length) * 3.8);

  let leftDetailY = detailsY;
  if (customerGstin) {
    doc.setFont("Helvetica", "bold");
    doc.text(`GSTIN: ${customerGstin}`, custX, leftDetailY);
    doc.setFont("Helvetica", "normal");
    leftDetailY += 3.8;
  }
  if (quotationData.customerPhone) {
    doc.text(`Phone: ${quotationData.customerPhone}`, custX, leftDetailY);
  }

  let rightDetailY = detailsY;
  if (hasSeparateShipping && shippingPhone) {
    doc.text(`Contact: ${shippingPhone}`, shipX, rightDetailY);
  } else if (!hasSeparateShipping) {
    doc.setFont("Helvetica", "italic");
    doc.setTextColor(...mutedText);
    doc.text("Same as billing address", shipX, rightDetailY);
    doc.setFont("Helvetica", "normal");
    doc.setTextColor(...bodyText);
  }

  // 2. Price Quotation Title
  const titleY = 91;
  doc.setFont("Helvetica", "bold");
  doc.setFontSize(17);
  doc.setTextColor(...primaryRed);
  const quoteNumberText = quotationData.quotationNumber || quotationData.quoteNumber || "QT-0001";
  doc.text(`Quotation ${quoteNumberText}`, 11, titleY);

  // 3. 4-Column Metadata Card
  const metaY = 96;
  doc.setFillColor(...lightBg);
  doc.roundedRect(11, metaY, 187, 14, 1.5, 1.5, "F");

  const qDate = quotationData.quotationDate ? formatDate(quotationData.quotationDate) : formatDate(Date.now());
  const vUntil = quotationData.validUntil ? formatDate(quotationData.validUntil) : "30 Days from Issue";
  const sourceRef = quotationData.sourceOrderNumber || quotationData.reference || "Standard Quotation";

  const metaCols = [
    { label: "Quotation Date", val: qDate, x: 16 },
    { label: "Valid Until", val: vUntil, x: 62 },
    { label: "Place of Supply", val: placeOfSupply, x: 108 },
    { label: "Reference / PO", val: sourceRef, x: 154 }
  ];

  metaCols.forEach((col) => {
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...mutedText);
    doc.text(col.label, col.x, metaY + 5.2);

    doc.setFont("Helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...darkSlate);

    const maxLen = 22;
    const strVal = String(col.val || "").trim();
    const displayVal = strVal.length > maxLen ? strVal.slice(0, maxLen - 1) + "…" : strVal;
    doc.text(displayVal, col.x, metaY + 10.5);
  });

  // 4. Line Items Table (Clean, concise titles, HSN/SAC, formatted numbers)
  let tableY = 117;
  const colX = {
    desc: 14,
    hsn: 96,
    qty: 122,
    unitPrice: 150,
    taxes: 166,
    amount: 196
  };

  doc.setDrawColor(...borderLine);
  doc.setLineWidth(0.2);
  doc.line(11, tableY, 198, tableY);

  doc.setFont("Helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...darkSlate);
  doc.text("Item Description", colX.desc, tableY + 5);
  doc.text("HSN/SAC", colX.hsn, tableY + 5);
  doc.text("Qty", colX.qty, tableY + 5, { align: "right" });
  doc.text("Rate (INR)", colX.unitPrice, tableY + 5, { align: "right" });
  doc.text("GST", colX.taxes, tableY + 5, { align: "right" });
  doc.text("Amount (INR)", colX.amount, tableY + 5, { align: "right" });

  tableY += 7.5;
  doc.line(11, tableY, 198, tableY);
  tableY += 2;

  const items = quotationData.items || [];
  items.forEach((item, index) => {
    // Check page overflow
    if (tableY > 215) {
      drawPageFooter(1, 2);
      doc.addPage();
      drawPageHeader();
      tableY = 56;
      doc.line(11, tableY, 198, tableY);
      tableY += 4;
    }

    // Wrap item title within description column width (78mm) so it never overlaps HSN/SAC
    const rawTitle = String(item.name || item.title || item.productName || `Item #${index + 1}`).trim();
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(8.5);
    const titleLines = doc.splitTextToSize(rawTitle, 78).slice(0, 2);

    const hsn = String(item.hsnCode || item.hsn || item.hsnSac || "").trim();
    const qty = Number(item.quantity) || 1;
    const rate = Number(item.unitPrice || item.rate) || 0;
    const gstPct = item.gstPercent !== undefined ? Number(item.gstPercent) : 18;
    const itemTotal = Number(item.totalAmount) || (qty * rate * (1 + gstPct / 100));

    doc.setTextColor(...darkSlate);
    titleLines.forEach((line, lIdx) => {
      doc.text(line, colX.desc, tableY + 4 + lIdx * 4);
    });

    doc.setFont("Helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...bodyText);
    doc.text(hsn, colX.hsn, tableY + 4);
    doc.text(String(qty), colX.qty, tableY + 4, { align: "right" });
    doc.text(rate.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), colX.unitPrice, tableY + 4, { align: "right" });
    doc.text(`${gstPct}%`, colX.taxes, tableY + 4, { align: "right" });

    doc.setFont("Helvetica", "bold");
    doc.text(itemTotal.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), colX.amount, tableY + 4, { align: "right" });

    tableY += Math.max(8, titleLines.length * 4 + 4);
    doc.setDrawColor(241, 245, 249);
    doc.setLineWidth(0.15);
    doc.line(11, tableY, 198, tableY);
    tableY += 2;
  });

  // 5. Bottom Financial Summary Block
  let summaryY = Math.max(tableY + 6, 175);
  if (summaryY > 210) {
    drawPageFooter(1, 2);
    doc.addPage();
    drawPageHeader();
    summaryY = 56;
  }

  // Left Box: Terms & Conditions and Bank Details
  const leftX = 11;
  let leftY = summaryY;

  doc.setFont("Helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...darkSlate);
  doc.text("Terms & Conditions:", leftX, leftY);
  leftY += 4.5;

  doc.setFont("Helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...bodyText);
  const termsText = quotationData.terms || quotationData.notes || "1. Validity: 30 days from date of issue.\n2. Taxes: GST as applicable.\n3. Payment: 50% advance along with confirmed PO, balance before dispatch.\n4. Subject to local jurisdiction.";
  const termLines = doc.splitTextToSize(termsText, 95);
  termLines.slice(0, 5).forEach((line) => {
    doc.text(line, leftX, leftY);
    leftY += 3.6;
  });

  leftY += 2;
  doc.setFont("Helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...darkSlate);
  doc.text("Bank Details for NEFT / RTGS:", leftX, leftY);
  leftY += 4;

  doc.setFont("Helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...bodyText);
  doc.text(`Bank: ${activeBankDetails.bankName} | A/c No: ${activeBankDetails.accountNumber}`, leftX, leftY);
  leftY += 3.6;
  doc.text(
    activeBankDetails.branch
      ? `IFSC: ${activeBankDetails.ifscCode} | Branch: ${activeBankDetails.branch}`
      : `IFSC: ${activeBankDetails.ifscCode}`,
    leftX,
    leftY
  );
  leftY += 3.6;
  doc.text(`UPI ID: ${activeBankDetails.upiId}`, leftX, leftY);

  // Right Box: Totals & Tax Breakdown
  const rightTotalX = 198;
  const rightLabelX = 150;
  let rightY = summaryY;

  const isInterState = Boolean(quotationData.isInterState);
  const subtotal = Number(quotationData.subtotal || quotationData.taxableSubtotal) || 0;
  const cgst = Number(quotationData.cgstTotal) || (isInterState ? 0 : Number(quotationData.totalTax || 0) / 2);
  const sgst = Number(quotationData.sgstTotal) || (isInterState ? 0 : Number(quotationData.totalTax || 0) / 2);
  const igst = Number(quotationData.igstTotal) || (isInterState ? Number(quotationData.totalTax || 0) : 0);
  const shipping = Number(quotationData.shippingCharges) || 0;
  const grandTotal = Number(quotationData.grandTotal || quotationData.totalAmount) || (subtotal + cgst + sgst + igst + shipping);

  doc.setFont("Helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...bodyText);

  doc.text("Taxable Subtotal:", rightLabelX, rightY, { align: "right" });
  doc.text(subtotal.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), rightTotalX, rightY, { align: "right" });
  rightY += 5;

  if (isInterState) {
    doc.text("Integrated GST (IGST):", rightLabelX, rightY, { align: "right" });
    doc.text(igst.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), rightTotalX, rightY, { align: "right" });
    rightY += 5;
  } else {
    doc.text("Central GST (CGST):", rightLabelX, rightY, { align: "right" });
    doc.text(cgst.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), rightTotalX, rightY, { align: "right" });
    rightY += 5;

    doc.text("State GST (SGST):", rightLabelX, rightY, { align: "right" });
    doc.text(sgst.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), rightTotalX, rightY, { align: "right" });
    rightY += 5;
  }

  if (shipping > 0) {
    doc.text("Shipping & Freight:", rightLabelX, rightY, { align: "right" });
    doc.text(shipping.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), rightTotalX, rightY, { align: "right" });
    rightY += 5;
  }

  const hasRoundOff = quotationData.roundOff !== undefined && quotationData.roundOff !== null;
  if (hasRoundOff) {
    const totalBeforeRoundOff =
      quotationData.totalBeforeRoundOff !== undefined && quotationData.totalBeforeRoundOff !== null
        ? Number(quotationData.totalBeforeRoundOff)
        : grandTotal - Number(quotationData.roundOff || 0);

    // doc.text("Total:", rightLabelX, rightY, { align: "right" });
    // doc.text(totalBeforeRoundOff.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), rightTotalX, rightY, { align: "right" });
    // rightY += 5;

    doc.text("Round Off:", rightLabelX, rightY, { align: "right" });
    doc.text(formatSignedRoundOff(quotationData.roundOff), rightTotalX, rightY, { align: "right" });
    rightY += 5;
  }

  // Grand Total Highlight
  doc.setDrawColor(...borderLine);
  doc.setLineWidth(0.3);
  doc.line(130, rightY, 198, rightY);
  rightY += 5;

  doc.setFont("Helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(...primaryRed);
  doc.text("Grand Total (INR):", rightLabelX, rightY, { align: "right" });
  doc.text(`INR ${grandTotal.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, rightTotalX, rightY, { align: "right" });
  rightY += 6;

  // Signatory
  if (signatureData) {
    try {
      doc.addImage(signatureData, "PNG", rightTotalX - 35, rightY, 32, 10);
      rightY += 11;
    } catch (e) {
      rightY += 8;
    }
  } else {
    rightY += 8;
  }

  doc.setFont("Helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...darkSlate);
  doc.text("For EToSM Technology", rightTotalX, rightY, { align: "right" });
  rightY += 3.8;
  doc.setFont("Helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...mutedText);
  doc.text("Authorized Signatory", rightTotalX, rightY, { align: "right" });

  drawPageFooter(1, 1);
  return doc;
}

// Trigger browser print dialog for Quotation PDF
export async function printEtosmQuotationPdf(quotationData, customAssets = {}) {
  const doc = await generateEtosmQuotationPdf(quotationData, customAssets);
  doc.autoPrint();
  const blobUrl = doc.output("bloburl");
  const printWindow = window.open(blobUrl, "_blank");
  if (!printWindow || printWindow.closed || typeof printWindow.closed === "undefined") {
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.src = blobUrl;
    document.body.appendChild(iframe);
    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch (err) {
        console.warn("Iframe print error:", err);
      }
    };
  }
}

/**
 * BUG-015: Monthly bulk invoice PDF download
 * Generates an auditor-ready multi-page bundle containing an initial Monthly Invoice Register Summary sheet
 * followed sequentially by each issued invoice in full vector PDF layout.
 * @param {Array} invoicesList - Array of invoice objects
 * @param {String} periodLabel - e.g. "November 2026"
 * @returns {Promise<jsPDF>} - Merged PDF document
 */
export async function generateEtosmBulkInvoicesPdf(invoicesList = [], periodLabel = "") {
  const masterDoc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

  let logoData = null;
  let signatureData = null;
  let storeSettings = null;
  if (typeof window !== "undefined" || typeof fetch !== "undefined") {
    try {
      const [fLogo, fSig, fSettings] = await Promise.all([
        loadImageDataUrl("/invoice_logo.png").then(d => d || loadImageDataUrl("/logo1.png")),
        loadImageDataUrl("/invoice_signature.png"),
        fetchLiveStoreSettings()
      ]);
      logoData = fLogo || null;
      signatureData = fSig || null;
      storeSettings = fSettings || null;
    } catch (e) {
      // quiet fallback
    }
  }
  const customAssets = { logo: logoData, signature: signatureData, storeSettings };

  // Page 1: Monthly Register Summary Page
  // Header Wave
  masterDoc.saveGraphicsState();
  masterDoc.setFillColor(248, 233, 233);
  masterDoc.moveTo(210, 42);
  masterDoc.curveTo(196, 44, 168, 46, 118, 40);
  masterDoc.curveTo(65, 34, 21, 36, 0, 38);
  masterDoc.lineTo(0, 0);
  masterDoc.lineTo(210, 0);
  masterDoc.lineTo(210, 42);
  masterDoc.fill();
  masterDoc.restoreGraphicsState();

  if (logoData) {
    try { masterDoc.addImage(logoData, "PNG", 11, 10, 44, 12.1); } catch (e) {}
  }

  masterDoc.setFont("Helvetica", "bold");
  masterDoc.setFontSize(10);
  masterDoc.setTextColor(15, 23, 42);
  masterDoc.text("EToSM Technology", 198, 14, { align: "right" });
  masterDoc.setFont("Helvetica", "normal");
  masterDoc.setFontSize(8);
  masterDoc.setTextColor(71, 85, 105);
  masterDoc.text("GSTIN: 33JUAPK4885G1ZD", 198, 20, { align: "right" });
  masterDoc.text("2/167B Merkukadu, Ramapuram, Tiruchengodu", 198, 25, { align: "right" });

  // Title Banner
  masterDoc.setFillColor(197, 27, 36);
  masterDoc.rect(11, 46, 187, 8, "F");
  masterDoc.setFont("Helvetica", "bold");
  masterDoc.setFontSize(9.5);
  masterDoc.setTextColor(255, 255, 255);
  masterDoc.text(`MONTHLY INVOICE REGISTER & BULK BUNDLE — ${(periodLabel || "ALL INVOICES").toUpperCase()}`, 14, 51.5);

  // Totals calculations
  let totalTaxable = 0;
  let totalTax = 0;
  let totalGross = 0;
  invoicesList.forEach(inv => {
    totalTaxable += Number(inv.taxableSubtotal || 0);
    totalTax += Number(inv.totalTax || 0);
    totalGross += Number(inv.grandTotal || 0);
  });

  // KPI Summary Card
  masterDoc.setFillColor(248, 250, 252);
  masterDoc.rect(11, 57, 187, 16, "F");
  masterDoc.setDrawColor(226, 232, 240);
  masterDoc.rect(11, 57, 187, 16);

  masterDoc.setFont("Helvetica", "bold");
  masterDoc.setFontSize(8);
  masterDoc.setTextColor(100, 116, 139);
  masterDoc.text("INVOICES COUNT", 15, 62);
  masterDoc.text("TAXABLE TURNOVER", 62, 62);
  masterDoc.text("TOTAL GST COLLECTED", 112, 62);
  masterDoc.text("TOTAL GROSS BILLED", 160, 62);

  masterDoc.setFontSize(10.5);
  masterDoc.setTextColor(15, 23, 42);
  masterDoc.text(`${invoicesList.length} Invoices`, 15, 69);
  masterDoc.text(`INR ${totalTaxable.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`, 62, 69);
  masterDoc.text(`INR ${totalTax.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`, 112, 69);
  masterDoc.setTextColor(197, 27, 36);
  masterDoc.text(`INR ${totalGross.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`, 160, 69);

  // Table of Invoices (paginated across as many pages as needed)
  const drawRegisterTableHeader = (doc, y) => {
    doc.setFillColor(241, 245, 249);
    doc.rect(11, y, 187, 6, "F");
    doc.rect(11, y, 187, 6);
    doc.setFont("Helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(51, 65, 85);
    doc.text("#", 14, y + 4.2);
    doc.text("INVOICE #", 22, y + 4.2);
    doc.text("DATE", 52, y + 4.2);
    doc.text("CUSTOMER & GSTIN", 76, y + 4.2);
    doc.text("PLACE OF SUPPLY", 125, y + 4.2);
    doc.text("STATUS", 160, y + 4.2);
    doc.text("TOTAL (INR)", 195, y + 4.2, { align: "right" });
    doc.setFont("Helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(15, 23, 42);
    return y + 6;
  };

  let tableY = drawRegisterTableHeader(masterDoc, 78);

  invoicesList.forEach((inv, idx) => {
    if (tableY > 250) {
      masterDoc.addPage("a4", "portrait");
      tableY = drawRegisterTableHeader(masterDoc, 18);
    }

    const rowY = tableY + 4;
    masterDoc.text(String(idx + 1), 14, rowY);
    masterDoc.setFont("Helvetica", "bold");
    masterDoc.text(inv.invoiceNumber || "—", 22, rowY);
    masterDoc.setFont("Helvetica", "normal");
    masterDoc.text(inv.invoiceDate ? new Date(inv.invoiceDate).toLocaleDateString("en-IN") : "—", 52, rowY);
    const custStr = `${(inv.customerName || "Customer").slice(0, 20)}${inv.customerGstin ? ` (${inv.customerGstin.slice(0, 7)}..)` : ""}`;
    masterDoc.text(custStr, 76, rowY);
    masterDoc.text((inv.placeOfSupply || "33 - TN").slice(0, 18), 125, rowY);
    masterDoc.text(inv.documentStatus || inv.paymentStatus || "Issued", 160, rowY);
    masterDoc.text(Number(inv.grandTotal || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 }), 195, rowY, { align: "right" });

    tableY += 6;
    masterDoc.setDrawColor(241, 245, 249);
    masterDoc.line(11, tableY, 198, tableY);
  });

  // Footer for last register page
  masterDoc.setFontSize(7);
  masterDoc.setTextColor(148, 163, 184);
  masterDoc.text(`EToSM Billing Software • Official Monthly Tax Invoices Archive (${invoicesList.length} Invoices)`, 11, 287);

  // Page 2..N: Sequential individual invoice pages
  for (let i = 0; i < invoicesList.length; i++) {
    masterDoc.addPage("a4", "portrait");
    await generateEtosmInvoicePdf(invoicesList[i], customAssets, masterDoc);
  }

  return masterDoc;
}
