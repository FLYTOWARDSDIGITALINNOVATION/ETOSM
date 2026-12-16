import API_BASE_URL from "../apiConfig";
import React, { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  CheckCircle2,
  Search,
  Filter,
  Download,
  Printer,
  Eye,
  Edit3,
  Calendar,
  CreditCard,
  FileSpreadsheet,
  Plus,
  RefreshCw,
  X,
  FileText,
  TrendingUp,
  IndianRupee,
  ShieldCheck,
  Check,
  ChevronDown,
  Building,
  Phone,
  Mail,
  MapPin,
  ExternalLink,
  Package,
  LayoutGrid,
  List
} from "lucide-react";
import { generateEtosmInvoicePdf, printEtosmInvoicePdf } from "../utils/invoicePdfGenerator";
import AdminLayout from "./AdminLayout";
import { getAdminSectionCache, setAdminSectionCache } from "../utils/dataCache";
import "./PaidInvoicesPage.css";

// Helper: Convert number to Indian currency words
function numberToWordsINR(num) {
  if (!num || num === 0) return "Zero Rupees Only";
  const a = [
    "", "One ", "Two ", "Three ", "Four ", "Five ", "Six ", "Seven ", "Eight ", "Nine ",
    "Ten ", "Eleven ", "Twelve ", "Thirteen ", "Fourteen ", "Fifteen ", "Sixteen ", "Seventeen ", "Eighteen ", "Nineteen "
  ];
  const b = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

  function inWords(n) {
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

  const rounded = Math.round(num);
  return `Rupees ${inWords(rounded)} Only`;
}

const PaidInvoicesPage = () => {
  const navigate = useNavigate();
  const adminBase = window.location.pathname.startsWith("/admintest") ? "/admintest" : "/admin";
  const token = localStorage.getItem("token");

  // State (instant from cache so page renders without spinner)
  const initialCache = getAdminSectionCache("paid_invoices");
  const [invoices, setInvoices] = useState(() => initialCache?.items || []);
  const [stats, setStats] = useState(() => initialCache?.stats || {
    totalCount: 0,
    totalRevenue: 0,
    totalTaxCollected: 0,
    thisMonthRevenue: 0,
    averageValue: 0
  });

  // Search & Filters
  const [searchTerm, setSearchTerm] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 80;
  const [paymentModeFilter, setPaymentModeFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState("all"); // "all", "today", "this_week", "this_month", "custom"
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [sortBy, setSortBy] = useState("newest"); // "newest", "oldest", "amount_high", "amount_low", "customer_asc"

  // View mode ("box" | "list")
  const [viewMode, setViewMode] = useState(() => {
    try {
      return localStorage.getItem("etosm_paid_invoices_view") || "box";
    } catch {
      return "box";
    }
  });
  const handleChangeViewMode = (mode) => {
    setViewMode(mode);
    try {
      localStorage.setItem("etosm_paid_invoices_view", mode);
    } catch {
      // ignore storage errors
    }
  };

  // Selected invoice for Review Modal
  const [reviewInvoice, setReviewInvoice] = useState(null);

  // Toast feedback
  const [toast, setToast] = useState(null);
  const showToast = (message, type = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  // Auth verification
  useEffect(() => {
    const user = JSON.parse(localStorage.getItem("user") || "null");
    if (!token || !user || !user.isAdmin) {
      navigate("/login");
      return;
    }
    fetchPaidInvoices();
  }, [paymentModeFilter, dateFilter, startDate, endDate, sortBy]);

  // Fetch Paid Invoices
  const fetchPaidInvoices = async () => {
    try {
      const params = new URLSearchParams();
      if (paymentModeFilter !== "all") params.append("paymentMode", paymentModeFilter);
      if (dateFilter !== "all") params.append("dateFilter", dateFilter);
      if (dateFilter === "custom" && startDate && endDate) {
        params.append("startDate", startDate);
        params.append("endDate", endDate);
      }
      if (sortBy) params.append("sort", sortBy);
      if (searchTerm.trim()) params.append("search", searchTerm.trim());

      const res = await fetch(`${API_BASE_URL}/admin/invoices/paid?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` }
      });

      if (!res.ok) {
        throw new Error(`Failed to load paid invoices (${res.status})`);
      }

      const data = await res.json();
      const list = Array.isArray(data.invoices) ? data.invoices : [];
      setInvoices(list);
      if (data.stats) {
        setStats(data.stats);
      }
      if (paymentModeFilter === "all" && dateFilter === "all" && sortBy === "newest" && !searchTerm.trim()) {
        setAdminSectionCache("paid_invoices", { items: list, stats: data.stats || null });
      }
    } catch (err) {
      console.error("Error fetching paid invoices:", err);
      showToast("Failed to load paid invoices data", "error");
    }
  };

  // Trigger search on Enter or clear
  const handleSearchSubmit = (e) => {
    e.preventDefault();
    fetchPaidInvoices();
  };

  const handleClearSearch = () => {
    setSearchTerm("");
    fetchPaidInvoices();
  };

  // Reset all filters
  const handleResetFilters = () => {
    setSearchTerm("");
    setPaymentModeFilter("all");
    setDateFilter("all");
    setStartDate("");
    setEndDate("");
    setSortBy("newest");
  };

  // Has any active filter?
  const hasActiveFilters =
    searchTerm.trim() !== "" ||
    paymentModeFilter !== "all" ||
    dateFilter !== "all" ||
    sortBy !== "newest";

  // Filtered invoices client-side fallback
  const filteredInvoices = useMemo(() => {
    if (!searchTerm.trim()) return invoices;
    const q = searchTerm.toLowerCase();
    return invoices.filter(
      (inv) =>
        (inv.invoiceNumber && inv.invoiceNumber.toLowerCase().includes(q)) ||
        (inv.sourceOrderNumber && inv.sourceOrderNumber.toLowerCase().includes(q)) ||
        (inv.quotationReference && inv.quotationReference.toLowerCase().includes(q)) ||
        (inv.customerName && inv.customerName.toLowerCase().includes(q)) ||
        (inv.customerEmail && inv.customerEmail.toLowerCase().includes(q)) ||
        (inv.customerPhone && inv.customerPhone.includes(q)) ||
        (inv.customerCompany && inv.customerCompany.toLowerCase().includes(q)) ||
        (inv.items && inv.items.some((i) => i.name && i.name.toLowerCase().includes(q)))
    );
  }, [invoices, searchTerm]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, paymentModeFilter, dateFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredInvoices.length / ITEMS_PER_PAGE));
  const paginatedInvoices = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredInvoices.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredInvoices, currentPage]);

  // Navigate to Create Invoice page pre-filled with this invoice for full editing
  const handleOpenEdit = (inv) => {
    navigate(`${adminBase}/create-invoice`, {
      state: {
        editInvoice: inv,
        returnTo: `${adminBase}/paid-invoices`
      }
    });
  };

  // Destructive deletion is prohibited for paid invoices under GST statutory compliance
  const handleDeleteInvoice = async (inv) => {
    showToast(`Statutory Compliance: Invoice "${inv?.invoiceNumber || ""}" is a paid tax invoice and cannot be deleted.`, "error");
  };

  // Export Filtered Records to CSV Spreadsheet with full details & summary count
  const handleExportCSV = () => {
    if (filteredInvoices.length === 0) {
      showToast("No records available to export", "error");
      return;
    }

    const csvEscape = (val) => `"${String(val ?? "").replace(/"/g, '""').replace(/\r?\n/g, " ")}"`;
    // Force Excel to treat phone numbers, dates, and IDs as exact text (prevents 6.38E+09 and ########)
    const csvText = (val) => {
      const clean = String(val ?? "").replace(/"/g, '""').replace(/\r?\n/g, " ").trim();
      return clean ? `"=""${clean}"""` : '""';
    };
    const formatAddr = (addr) => {
      if (!addr) return "";
      if (typeof addr === "string") return addr.trim();
      return [
        addr.address || addr.street || addr.streetAddress || addr.line1,
        addr.apartment || addr.line2,
        addr.locality,
        addr.city,
        addr.state,
        addr.postalCode || addr.pincode || addr.zip,
        addr.country,
      ]
        .filter(Boolean)
        .join(", ");
    };
    const formatItems = (items) => {
      if (!Array.isArray(items) || items.length === 0) return "";
      return items
        .map((item, i) => {
          const name = item.name || item.productName || "Item";
          const qty = item.quantity ?? item.qty ?? 1;
          const rate = Number(item.unitPrice ?? item.price ?? 0).toFixed(2);
          const gst = item.gstPercent ?? 18;
          const total = Number(item.total ?? item.lineTotal ?? rate * qty).toFixed(2);
          const sku = item.sku ? ` | SKU: ${item.sku}` : "";
          const hsn = item.hsn ? ` | HSN: ${item.hsn}` : "";
          return `${i + 1}. ${name} (Qty: ${qty}, Rate: Rs.${rate}, GST: ${gst}%, Total: Rs.${total}${sku}${hsn})`;
        })
        .join(" ; ");
    };

    const totals = filteredInvoices.reduce(
      (acc, inv) => {
        acc.taxable += Number(inv.taxableSubtotal || 0);
        acc.cgst += Number(inv.cgstTotal || 0);
        acc.sgst += Number(inv.sgstTotal || 0);
        acc.igst += Number(inv.igstTotal || 0);
        acc.tax += Number(inv.totalTax || 0);
        acc.shipping += Number(inv.shippingCharges || 0);
        acc.grand += Number(inv.grandTotal || 0);
        acc.paid += Number(inv.amountPaid ?? inv.grandTotal ?? 0);
        acc.balance += Number(inv.balanceDue || 0);
        return acc;
      },
      { taxable: 0, cgst: 0, sgst: 0, igst: 0, tax: 0, shipping: 0, grand: 0, paid: 0, balance: 0 }
    );

    const headers = [
      "S.No",
      "Invoice Number",
      "Source Order #",
      "Quotation Ref",
      "Invoice Date & Time",
      "Due Date",
      "Customer Name",
      "Phone",
      "Email",
      "Company",
      "GSTIN",
      "Place of Supply",
      "Supply Type",
      "Billing Address",
      "Shipping Address",
      "Payment Mode",
      "Payment Status",
      "Document Status",
      "Payment Terms",
      "Payment Reference",
      "Items Count",
      "Items Details",
      "Taxable Value (INR)",
      "CGST (INR)",
      "SGST (INR)",
      "IGST (INR)",
      "Total Tax (INR)",
      "Shipping (INR)",
      "Grand Total (INR)",
      "Amount Paid (INR)",
      "Balance Due (INR)",
      "Notes"
    ];

    const csvRows = [
      [csvEscape("ETOSM Technology - Paid Invoices Report"), csvEscape(`Paid Invoices Count: ${filteredInvoices.length}`), csvEscape(`Exported: ${new Date().toLocaleString("en-IN")}`)].join(","),
      "",
      headers.join(",")
    ];

    filteredInvoices.forEach((inv, idx) => {
      const invDt = inv.invoiceDate || inv.createdAt;
      const phoneVal = inv.customerPhone || inv.billingAddress?.phone || inv.shippingAddress?.phone || "";
      const shippingAddrStr = formatAddr(inv.shippingAddress);
      const billingAddrStr = formatAddr(inv.billingAddress) || shippingAddrStr;
      const row = [
        idx + 1,
        csvEscape(inv.invoiceNumber || ""),
        csvEscape(inv.sourceOrderNumber || ""),
        csvEscape(inv.quotationReference || ""),
        csvText(invDt ? new Date(invDt).toLocaleString("en-IN") : ""),
        csvText(inv.dueDate ? new Date(inv.dueDate).toLocaleDateString("en-IN") : ""),
        csvEscape(inv.customerName || ""),
        csvText(phoneVal),
        csvEscape(inv.customerEmail || ""),
        csvEscape(inv.customerCompany || ""),
        csvText(inv.customerGstin || ""),
        csvEscape(inv.placeOfSupply || ""),
        csvEscape(inv.isInterState ? "Inter-State (IGST)" : "Intra-State (CGST+SGST)"),
        csvEscape(billingAddrStr),
        csvEscape(shippingAddrStr),
        csvEscape(inv.paymentMode || "UPI"),
        csvEscape(inv.paymentStatus || "Paid"),
        csvEscape(inv.documentStatus || inv.status || "Settled"),
        csvEscape(inv.paymentTerms || ""),
        csvText(inv.paymentReference || inv.razorpayPaymentId || ""),
        Array.isArray(inv.items) ? inv.items.length : 1,
        csvEscape(formatItems(inv.items)),
        Number(inv.taxableSubtotal || 0).toFixed(2),
        Number(inv.cgstTotal || 0).toFixed(2),
        Number(inv.sgstTotal || 0).toFixed(2),
        Number(inv.igstTotal || 0).toFixed(2),
        Number(inv.totalTax || 0).toFixed(2),
        Number(inv.shippingCharges || 0).toFixed(2),
        Number(inv.grandTotal || 0).toFixed(2),
        Number(inv.amountPaid ?? inv.grandTotal ?? 0).toFixed(2),
        Number(inv.balanceDue || 0).toFixed(2),
        csvEscape(inv.notes || "")
      ];
      csvRows.push(row.join(","));
    });

    const totalRow = [
      "",
      csvEscape(`TOTAL (Paid Invoices Count: ${filteredInvoices.length})`),
      ...Array(20).fill(""),
      totals.taxable.toFixed(2),
      totals.cgst.toFixed(2),
      totals.sgst.toFixed(2),
      totals.igst.toFixed(2),
      totals.tax.toFixed(2),
      totals.shipping.toFixed(2),
      totals.grand.toFixed(2),
      totals.paid.toFixed(2),
      totals.balance.toFixed(2),
      ""
    ];
    csvRows.push(totalRow.join(","));

    const csvString = "\uFEFF" + csvRows.join("\n");
    const blob = new Blob([csvString], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute(
      "download",
      `ETOSM_Paid_Invoices_Export_${new Date().toISOString().split("T")[0]}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast(`Exported ${filteredInvoices.length} paid invoices to CSV`);
  };

  // Generate Vector PDF using generateEtosmInvoicePdf
  const handleDownloadPdf = async (inv) => {
    try {
      let invoiceForPdf = inv;
      const items = Array.isArray(inv.items) ? inv.items : [];
      const needsHsn = items.some((it) => !(it.hsnCode || it.hsn || it.hsnSac || "").trim());

      if (needsHsn && items.length > 0) {
        try {
          const token = localStorage.getItem("token") || localStorage.getItem("adminToken");
          const [res, offRes] = await Promise.all([
            fetch(`${API_BASE_URL}/products/all`).catch(() => null),
            token
              ? fetch(`${API_BASE_URL}/admin/offline-products`, {
                  headers: { Authorization: `Bearer ${token}` }
                }).catch(() => null)
              : Promise.resolve(null)
          ]);
          const products = res && res.ok ? await res.json() : [];
          const offlineProducts = offRes && offRes.ok ? await offRes.json() : [];
          const allProducts = [
            ...(Array.isArray(products) ? products : []),
            ...(Array.isArray(offlineProducts) ? offlineProducts : [])
          ];
          if (allProducts.length > 0) {
            const enrichedItems = items.map((it) => {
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
            });
            invoiceForPdf = { ...inv, items: enrichedItems };
          }
        } catch (lookupErr) {
          console.warn("Could not enrich missing HSN codes:", lookupErr);
        }
      }

      const doc = await generateEtosmInvoicePdf(invoiceForPdf);
      const cleanNum = (inv.invoiceNumber || "Invoice").replace(/[/\\?%*:|"<>]/g, "-");
      doc.save(`Paid_Invoice_${cleanNum}.pdf`);
      showToast(`Invoice PDF downloaded for ${inv.invoiceNumber}`);
    } catch (err) {
      console.error("PDF generation error:", err);
      showToast("Failed to generate PDF document", "error");
    }
  };

  return (
    <AdminLayout>
      <div className="pi-container">
        {/* Toast Feedback */}
        {toast && (
          <div className={`pi-toast ${toast.type}`}>
            {toast.type === "error" ? <X size={16} /> : <CheckCircle2 size={16} />}
            <span>{toast.message}</span>
          </div>
        )}

        {/* Page Header */}
        <div className="pi-header">
          <div className="pi-header-left">
            <h1>Paid Invoices</h1>
            <p>
              View, search, filter, review, and manage all fully settled customer invoices.
              Generate official receipts, download GST Tax Invoice PDFs, and export data for accounting.
            </p>
          </div>

          <div className="pi-header-actions">
            <button
              className="pi-btn pi-btn-secondary"
              onClick={handleExportCSV}
              title="Export all filtered records to CSV spreadsheet"
            >
              <FileSpreadsheet size={15} /> Export CSV
            </button>
            <button
              className="pi-btn pi-btn-primary"
              onClick={() => {
                const adminBase = window.location.pathname.startsWith("/admintest") ? "/admintest" : "/admin";
                navigate(`${adminBase}/create-invoice`);
              }}
            >
              <Plus size={15} /> Create Invoice
            </button>
          </div>
        </div>

        {/* KPI Financial Overview Cards */}
        <div className="pi-kpi-grid">
          <div className="pi-kpi-card total-invoices">
            <div className="pi-kpi-icon">
              <FileText size={22} />
            </div>
            <div className="pi-kpi-info">
              <h3>{searchTerm.trim() ? filteredInvoices.length : stats.totalCount}</h3>
              <p>Paid Invoices Count</p>
            </div>
          </div>

          <div className="pi-kpi-card total-revenue">
            <div className="pi-kpi-icon">
              <CheckCircle2 size={22} />
            </div>
            <div className="pi-kpi-info">
              <h3>₹{stats.totalRevenue.toLocaleString("en-IN")}</h3>
              <p>Total Revenue Collected</p>
            </div>
          </div>

          <div className="pi-kpi-card month-revenue">
            <div className="pi-kpi-icon">
              <TrendingUp size={22} />
            </div>
            <div className="pi-kpi-info">
              <h3>₹{stats.thisMonthRevenue.toLocaleString("en-IN")}</h3>
              <p>This Month Collections</p>
            </div>
          </div>

          <div className="pi-kpi-card avg-value">
            <div className="pi-kpi-icon">
              <IndianRupee size={22} />
            </div>
            <div className="pi-kpi-info">
              <h3>₹{stats.averageValue.toLocaleString("en-IN")}</h3>
              <p>Average Invoice Value</p>
            </div>
          </div>
        </div>

        {/* Search & Filter Controls Card */}
        <div className="pi-card pi-controls-card">
          <form onSubmit={handleSearchSubmit} className="pi-search-box">
            <Search size={16} />
            <input
              type="text"
              placeholder="Search by Invoice # (e.g. INV-2026), Customer Name, Phone, Email, Company, or Item..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            {searchTerm && (
              <button
                type="button"
                className="pi-search-clear"
                onClick={handleClearSearch}
              >
                <X size={14} />
              </button>
            )}
          </form>

          <div className="pi-filters-group">
            {/* Payment Mode Filter */}
            <select
              className="pi-select"
              value={paymentModeFilter}
              onChange={(e) => setPaymentModeFilter(e.target.value)}
            >
              <option value="all">Payment Mode: All Modes</option>
              <option value="upi">UPI / GPay / PhonePe</option>
              <option value="bank">Bank Transfer (NEFT/RTGS)</option>
              <option value="cash">Cash on Delivery</option>
              <option value="razorpay">Razorpay Gateway</option>
              <option value="cheque">Bank Cheque</option>
            </select>

            {/* Date Range Filter */}
            <select
              className="pi-select"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
            >
              <option value="all">Date: All Time</option>
              <option value="today">Today</option>
              <option value="this_week">Past 7 Days</option>
              <option value="this_month">This Month</option>
              <option value="custom">Custom Date Range</option>
            </select>

            {/* Custom Date Pickers */}
            {dateFilter === "custom" && (
              <div className="pi-date-range-inputs">
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="pi-date-input"
                  title="Start Date"
                />
                <span className="pi-date-sep">to</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="pi-date-input"
                  title="End Date"
                />
              </div>
            )}

            {/* Sort Options */}
            <select
              className="pi-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
            >
              <option value="newest">Sort: Newest First</option>
              <option value="oldest">Sort: Oldest First</option>
              <option value="amount_high">Amount: High to Low</option>
              <option value="amount_low">Amount: Low to High</option>
              <option value="customer_asc">Customer: Name (A-Z)</option>
            </select>

            {/* Reset Filters Button */}
            {hasActiveFilters && (
              <button
                className="pi-btn-reset"
                onClick={handleResetFilters}
                title="Reset all active filters"
              >
                <X size={13} /> Reset Filters
              </button>
            )}
          </div>
        </div>

        {/* Results Counter Bar */}
        <div className="pi-results-meta-bar">
          <span>
            Showing <strong>{filteredInvoices.length}</strong> fully paid invoice records
          </span>
          <div className="pi-meta-right">
            {filteredInvoices.length > 0 && (
              <span className="pi-meta-sub">
                Total Value:{" "}
                <strong>
                  ₹
                  {filteredInvoices
                    .reduce((sum, inv) => sum + (Number(inv.grandTotal) || 0), 0)
                    .toLocaleString("en-IN")}
                </strong>
              </span>
            )}
            <div className="pi-view-toggle" role="group" aria-label="Paid invoices view mode">
              <button
                type="button"
                className={`pi-view-btn ${viewMode === "box" ? "active" : ""}`}
                onClick={() => handleChangeViewMode("box")}
                title="Box View"
              >
                <LayoutGrid size={14} /> <span>Box</span>
              </button>
              <button
                type="button"
                className={`pi-view-btn ${viewMode === "list" ? "active" : ""}`}
                onClick={() => handleChangeViewMode("list")}
                title="List View"
              >
                <List size={14} /> <span>List</span>
              </button>
            </div>
          </div>
        </div>

        {/* Main Content: Paid Invoices Box or List View */}
        {filteredInvoices.length === 0 ? (
          <div className="pi-card pi-empty-card">
            <CheckCircle2 size={48} color="#cbd5e1" style={{ marginBottom: "12px" }} />
            <h3>No Paid Invoices Found</h3>
            <p>
              {hasActiveFilters
                ? "No invoice records matched your search or filter criteria. Try clearing filters."
                : "There are currently no paid invoices recorded in the system."}
            </p>
            {hasActiveFilters ? (
              <button
                className="pi-btn pi-btn-secondary"
                onClick={handleResetFilters}
                style={{ marginTop: "14px" }}
              >
                Clear Search & Filters
              </button>
            ) : (
              <button
                className="pi-btn pi-btn-primary"
                onClick={() => navigate(`${adminBase}/create-invoice`)}
                style={{ marginTop: "14px" }}
              >
                <Plus size={15} /> Create a New Invoice
              </button>
            )}
          </div>
        ) : (() => {
          const formattedRows = paginatedInvoices.map((inv) => {
            const grandTotal = Number(inv.grandTotal || 0);
            const taxable = Number(inv.taxableSubtotal || inv.taxableAmount || 0);
            const itemsCount = inv.items ? inv.items.length : 1;
            const firstItem = inv.items && inv.items[0] ? inv.items[0].name : "Standard Item";
            const dateDisplay = inv.invoiceDate
              ? new Date(inv.invoiceDate).toLocaleDateString("en-IN")
              : new Date(inv.createdAt).toLocaleDateString("en-IN");
            const timeDisplay = inv.createdAt
              ? new Date(inv.createdAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })
              : "";
            const docStatusLabel = inv.documentStatus || (inv.balanceAmount === 0 ? "Settled" : "Issued");
            return { inv, grandTotal, taxable, itemsCount, firstItem, dateDisplay, timeDisplay, docStatusLabel };
          });

          if (viewMode === "list") {
            return (
              <div className="pi-card pi-table-card">
                <div className="pi-table-responsive">
                  <table className="pi-table">
                    <thead>
                      <tr>
                        <th style={{ width: "56px" }}>S.No</th>
                        <th>Invoice #</th>
                        <th>Date</th>
                        <th>Customer</th>
                        <th>Items</th>
                        <th>Payment Mode</th>
                        <th style={{ textAlign: "right" }}>Taxable</th>
                        <th style={{ textAlign: "right" }}>Total Paid</th>
                        <th>Status</th>
                        <th style={{ textAlign: "right" }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {formattedRows.map(({ inv, grandTotal, taxable, itemsCount, firstItem, dateDisplay, timeDisplay, docStatusLabel }, idx) => (
                        <tr key={inv._id || inv.invoiceNumber}>
                          <td style={{ fontWeight: 600, color: "#64748b" }}>
                            {(currentPage - 1) * ITEMS_PER_PAGE + idx + 1}
                          </td>
                          <td>
                            <div style={{ display: "flex", flexDirection: "column", gap: "4px", alignItems: "flex-start" }}>
                              <div
                                className="pi-inv-badge"
                                onClick={() => setReviewInvoice(inv)}
                                title="Click to review complete invoice"
                              >
                                <span>{inv.invoiceNumber}</span>
                              </div>
                              <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                                {inv.sourceOrderNumber && (
                                  <span className="pi-ref-chip order">Order #{inv.sourceOrderNumber}</span>
                                )}
                                {inv.quotationReference && (
                                  <span className="pi-ref-chip quote">Quote #{inv.quotationReference}</span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td>
                            <div className="pi-date-cell">
                              <strong>{dateDisplay}</strong>
                              {timeDisplay && <span className="time-sub">{timeDisplay}</span>}
                            </div>
                          </td>
                          <td>
                            <div className="pi-cust-cell">
                              <strong>{inv.customerName || "Customer"}</strong>
                              <div className="pi-cust-sub">
                                {inv.customerPhone && inv.customerPhone !== "N/A" && (
                                  <span>📞 {inv.customerPhone}</span>
                                )}
                                {inv.customerCompany && (
                                  <span className="company-tag">🏢 {inv.customerCompany}</span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td style={{ maxWidth: "240px" }}>
                            <div className="pi-items-cell">
                              <span className="item-title" title={firstItem}>
                                {firstItem}
                              </span>
                              {itemsCount > 1 && (
                                <span className="more-pill">+{itemsCount - 1} more items</span>
                              )}
                            </div>
                          </td>
                          <td>
                            <span className="pi-paymode-pill">
                              <CreditCard size={12} />
                              {inv.paymentMode || "UPI"}
                            </span>
                          </td>
                          <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                            <span className="pi-taxable-val">
                              ₹{taxable.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          </td>
                          <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                            <span className="pi-total-val" style={{ color: "#e3000f" }}>
                              ₹{grandTotal.toLocaleString("en-IN")}
                            </span>
                          </td>
                          <td>
                            <div className="pi-box-statuses">
                              <span className={`doc-status-pill ${docStatusLabel.toLowerCase().replace(/\s+/g, "-")}`}>
                                {docStatusLabel}
                              </span>
                              <span className="pi-paid-pill">
                                <CheckCircle2 size={12} /> {inv.paymentStatus || "Paid in Full"}
                              </span>
                            </div>
                          </td>
                          <td style={{ textAlign: "right" }}>
                            <div className="pi-actions-row">
                              <button
                                className="pi-action-btn view"
                                onClick={() => setReviewInvoice(inv)}
                                title="Review Invoice Record"
                              >
                                <Eye size={14} />
                              </button>
                              <button
                                className="pi-action-btn pdf"
                                onClick={() => handleDownloadPdf(inv)}
                                title="Download Tax Invoice PDF"
                              >
                                <Download size={14} />
                              </button>
                              <button
                                className="pi-action-btn edit"
                                onClick={() => handleOpenEdit(inv)}
                                title="Edit Full Invoice"
                              >
                                <Edit3 size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {totalPages > 1 && (
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 16px", borderTop: "1px solid #e2e8f0", background: "#f8fafc", fontSize: "13px" }}>
                    <span style={{ color: "#64748b" }}>
                      Showing {(currentPage - 1) * ITEMS_PER_PAGE + 1}–{Math.min(currentPage * ITEMS_PER_PAGE, filteredInvoices.length)} of {filteredInvoices.length} invoices
                    </span>
                    <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                      <button
                        type="button"
                        disabled={currentPage <= 1}
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        style={{
                          padding: "6px 14px",
                          borderRadius: "6px",
                          border: "1px solid #cbd5e1",
                          background: currentPage <= 1 ? "#f1f5f9" : "#ffffff",
                          color: currentPage <= 1 ? "#94a3b8" : "#0f172a",
                          fontWeight: 600,
                          fontSize: "13px",
                          cursor: currentPage <= 1 ? "not-allowed" : "pointer"
                        }}
                      >
                        Previous
                      </button>
                      <span style={{ fontWeight: 600, color: "#334155" }}>Page {currentPage} of {totalPages}</span>
                      <button
                        type="button"
                        disabled={currentPage >= totalPages}
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        style={{
                          padding: "6px 14px",
                          borderRadius: "6px",
                          border: "1px solid #cbd5e1",
                          background: currentPage >= totalPages ? "#f1f5f9" : "#ffffff",
                          color: currentPage >= totalPages ? "#94a3b8" : "#0f172a",
                          fontWeight: 600,
                          fontSize: "13px",
                          cursor: currentPage >= totalPages ? "not-allowed" : "pointer"
                        }}
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          }

          return (
            <div className="pi-records-grid">
              {formattedRows.map(({ inv, grandTotal, taxable, itemsCount, firstItem, dateDisplay, timeDisplay, docStatusLabel }) => (
                <div key={inv._id || inv.invoiceNumber} className="pi-record-box">
                  {/* Box Header: Invoice #, Refs & Statuses */}
                  <div className="pi-box-header">
                    <div className="pi-box-id-group">
                      <div
                        className="pi-inv-badge"
                        onClick={() => setReviewInvoice(inv)}
                        title="Click to review complete invoice"
                      >
                        <span>{inv.invoiceNumber}</span>
                      </div>
                      {inv.sourceOrderNumber && (
                        <span className="pi-ref-chip order" title="Source Order">
                          Order #{inv.sourceOrderNumber}
                        </span>
                      )}
                      {inv.quotationReference && (
                        <span className="pi-ref-chip quote" title="Quotation Reference">
                          Quote #{inv.quotationReference}
                        </span>
                      )}
                    </div>

                    <div className="pi-box-statuses">
                      <span className={`doc-status-pill ${docStatusLabel.toLowerCase().replace(/\s+/g, "-")}`}>
                        {docStatusLabel}
                      </span>
                      <span className="pi-paid-pill">
                        <CheckCircle2 size={12} /> {inv.paymentStatus || "Paid in Full"}
                      </span>
                    </div>
                  </div>

                  {/* Box Body: Customer, Date, Items & Payment Mode */}
                  <div className="pi-box-body">
                    <div className="pi-box-info-row">
                      <div className="pi-cust-cell">
                        <strong>{inv.customerName || "Customer"}</strong>
                        <div className="pi-cust-sub">
                          {inv.customerPhone && inv.customerPhone !== "N/A" && (
                            <span>📞 {inv.customerPhone}</span>
                          )}
                          {inv.customerCompany && (
                            <span className="company-tag">🏢 {inv.customerCompany}</span>
                          )}
                        </div>
                      </div>

                      <div className="pi-box-date-col">
                        <span className="pi-box-date">{dateDisplay}</span>
                        {timeDisplay && <span className="pi-box-time">{timeDisplay}</span>}
                        {inv.paymentTerms && (
                          <span className="pi-box-terms">Terms: {inv.paymentTerms}</span>
                        )}
                      </div>
                    </div>

                    <div className="pi-box-item-strip">
                      <div className="pi-items-cell" style={{ minWidth: 0, flex: 1 }}>
                        <span className="item-title" title={firstItem} style={{ maxWidth: "100%" }}>
                          {firstItem}
                        </span>
                        {itemsCount > 1 && (
                          <span className="more-pill">+{itemsCount - 1} more items</span>
                        )}
                      </div>
                      <span className="pi-paymode-pill">
                        <CreditCard size={12} />
                        {inv.paymentMode || "UPI"}
                      </span>
                    </div>
                  </div>

                  {/* Box Footer: Amounts & Actions */}
                  <div className="pi-box-footer">
                    <div className="pi-box-amounts">
                      <div className="pi-amt-block">
                        <span className="pi-amt-label">Taxable</span>
                        <span className="pi-taxable-val">
                          ₹{taxable.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                      <div className="pi-amt-block">
                        <span className="pi-amt-label">Total Paid</span>
                        <span className="pi-total-val" style={{ color: "#e3000f" }}>
                          ₹{grandTotal.toLocaleString("en-IN")}
                        </span>
                      </div>
                    </div>

                    <div className="pi-actions-row">
                      <button
                        className="pi-action-btn pi-action-labeled view"
                        onClick={() => setReviewInvoice(inv)}
                        title="Review Invoice Record"
                      >
                        <Eye size={14} /> <span>View</span>
                      </button>
                      <button
                        className="pi-action-btn pi-action-labeled pdf"
                        onClick={() => handleDownloadPdf(inv)}
                        title="Download Tax Invoice PDF"
                      >
                        <Download size={14} /> <span>PDF</span>
                      </button>
                      <button
                        className="pi-action-btn pi-action-labeled edit"
                        onClick={() => handleOpenEdit(inv)}
                        title="Edit Full Invoice"
                      >
                        <Edit3 size={14} /> <span>Edit</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          );
        })()}

        {/* =========================================================================
            MODAL 1: REVIEW PAID INVOICE DETAIL MODAL
            ========================================================================= */}
        {reviewInvoice && (
          <div className="pi-modal-overlay" onClick={() => setReviewInvoice(null)}>
            <div className="pi-modal-card" onClick={(e) => e.stopPropagation()}>
              <div className="pi-modal-header">
                <div className="pi-modal-title">
                  <ShieldCheck size={20} color="#e3000f" />
                  <div>
                    <h3>Invoice {reviewInvoice.invoiceNumber}</h3>
                    <span className="pi-modal-sub">
                      Paid & Verified Record • Issued on{" "}
                      {new Date(reviewInvoice.invoiceDate || reviewInvoice.createdAt).toLocaleDateString("en-IN")}
                    </span>
                  </div>
                </div>

                <div className="pi-modal-header-actions">
                  <button
                    className="pi-btn pi-btn-secondary"
                    onClick={() => handleDownloadPdf(reviewInvoice)}
                  >
                    <Download size={14} /> Download PDF
                  </button>
                  <button
                    className="pi-btn pi-btn-secondary"
                    onClick={() => printEtosmInvoicePdf(reviewInvoice)}
                  >
                    <Printer size={14} /> Print
                  </button>
                  <button
                    className="pi-modal-close"
                    onClick={() => setReviewInvoice(null)}
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              <div className="pi-modal-body">
                {/* Meta & Customer Details Grid */}
                <div className="pi-review-top-grid">
                  <div className="pi-review-box">
                    <h4>Billed To / Customer Information</h4>
                    <p><strong>Name:</strong> {reviewInvoice.customerName || "N/A"}</p>
                    <p><strong>Phone:</strong> {reviewInvoice.customerPhone || "N/A"}</p>
                    <p><strong>Email:</strong> {reviewInvoice.customerEmail || "N/A"}</p>
                    {reviewInvoice.customerCompany && (
                      <p><strong>Company:</strong> {reviewInvoice.customerCompany}</p>
                    )}
                    {reviewInvoice.customerGstin && (
                      <p><strong>GSTIN:</strong> {reviewInvoice.customerGstin}</p>
                    )}
                    {reviewInvoice.customerAddress && (
                      <p><strong>Billing Address:</strong> {reviewInvoice.customerAddress}</p>
                    )}
                    {reviewInvoice.shippingAddress && reviewInvoice.shippingSameAsBilling === false && reviewInvoice.shippingAddress !== reviewInvoice.customerAddress && (
                      <p><strong>Shipping Address:</strong> {reviewInvoice.shippingAddress} {reviewInvoice.shippingName ? `(${reviewInvoice.shippingName})` : ""}</p>
                    )}
                  </div>

                  <div className="pi-review-box">
                    <h4>Payment & Settlement Details</h4>
                    <p><strong>Invoice Number:</strong> {reviewInvoice.invoiceNumber}</p>
                    {reviewInvoice.sourceOrderNumber && (
                      <p><strong>Source Order #:</strong> <span style={{ color: "#e3000f", fontWeight: 600 }}>{reviewInvoice.sourceOrderNumber}</span></p>
                    )}
                    {reviewInvoice.quotationReference && (
                      <p><strong>Quotation Ref:</strong> <span style={{ color: "#2563eb", fontWeight: 600 }}>{reviewInvoice.quotationReference}</span></p>
                    )}
                    <p><strong>Payment Mode:</strong> {reviewInvoice.paymentMode || "UPI / Online"}</p>
                    {reviewInvoice.paymentTerms && (
                      <p><strong>Payment Terms:</strong> <span style={{ fontWeight: 600, color: "#0f172a" }}>{reviewInvoice.paymentTerms}</span></p>
                    )}
                    <p>
                      <strong>Document Status:</strong>{" "}
                      <span className={`doc-status-pill ${(reviewInvoice.documentStatus || (reviewInvoice.balanceAmount === 0 ? "settled" : "issued")).toLowerCase().replace(/\s+/g, "-")}`} style={{ marginLeft: "4px" }}>
                        {reviewInvoice.documentStatus || (reviewInvoice.balanceAmount === 0 ? "Settled" : "Issued")}
                      </span>
                    </p>
                    <p>
                      <strong>Payment Status:</strong>{" "}
                      <span className="pi-paid-pill" style={{ display: "inline-flex", marginLeft: "4px" }}>
                        <CheckCircle2 size={12} /> {reviewInvoice.paymentStatus || "Paid in Full"}
                      </span>
                    </p>
                    <p><strong>Place of Supply:</strong> {reviewInvoice.placeOfSupply || "33 - Tamil Nadu"}</p>
                    {reviewInvoice.paymentReference && (
                      <p><strong>UTR / Ref No:</strong> {reviewInvoice.paymentReference}</p>
                    )}
                  </div>
                </div>

                {/* Itemized Table */}
                <h4 style={{ margin: "20px 0 10px 0", color: "#0f172a" }}>Itemized Line Items</h4>
                <div className="pi-table-responsive">
                  <table className="pi-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Product Item</th>
                        <th>Qty</th>
                        <th>Rate (₹)</th>
                        <th>Discount (₹)</th>
                        <th>Taxable (₹)</th>
                        <th>GST %</th>
                        <th style={{ textAlign: "right" }}>Total (₹)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(reviewInvoice.items || []).map((item, idx) => (
                        <tr key={idx}>
                          <td>{idx + 1}</td>
                          <td>
                            <strong>{item.name}</strong>
                            {item.productId && (
                              <span className="pi-prod-id-pill" style={{ marginLeft: "8px" }}>
                                {item.productId}
                              </span>
                            )}
                            {item.description && (
                              <span style={{ display: "block", fontSize: "11px", color: "#64748b" }}>
                                {item.description}
                              </span>
                            )}
                          </td>
                          <td>{item.quantity || 1}</td>
                          <td>₹{Number(item.unitPrice || 0).toLocaleString("en-IN")}</td>
                          <td>
                            {Number(item.discountAmount || 0) > 0
                              ? `- ₹${Number(item.discountAmount).toFixed(2)}`
                              : "-"}
                          </td>
                          <td>₹{Number(item.taxableAmount || 0).toLocaleString("en-IN")}</td>
                          <td>{item.gstPercent || 18}%</td>
                          <td style={{ textAlign: "right", fontWeight: "700" }}>
                            ₹{Number(item.totalAmount || 0).toLocaleString("en-IN")}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Totals Summary */}
                <div className="pi-review-totals-box">
                  <div className="row">
                    <span>Taxable Subtotal:</span>
                    <strong>₹{Number(reviewInvoice.taxableSubtotal || 0).toLocaleString("en-IN")}</strong>
                  </div>
                  {Number(reviewInvoice.totalDiscount || 0) > 0 && (
                    <div className="row discount">
                      <span>Total Discount:</span>
                      <span>- ₹{Number(reviewInvoice.totalDiscount).toLocaleString("en-IN")}</span>
                    </div>
                  )}
                  {reviewInvoice.isInterState ? (
                    <div className="row">
                      <span>IGST (18%):</span>
                      <span>+ ₹{Number(reviewInvoice.igstTotal || reviewInvoice.totalTax || 0).toLocaleString("en-IN")}</span>
                    </div>
                  ) : (
                    <>
                      <div className="row">
                        <span>CGST (9%):</span>
                        <span>+ ₹{Number(reviewInvoice.cgstTotal || (reviewInvoice.totalTax || 0) / 2).toLocaleString("en-IN")}</span>
                      </div>
                      <div className="row">
                        <span>SGST (9%):</span>
                        <span>+ ₹{Number(reviewInvoice.sgstTotal || (reviewInvoice.totalTax || 0) / 2).toLocaleString("en-IN")}</span>
                      </div>
                    </>
                  )}
                  {Number(reviewInvoice.shippingCharges || 0) > 0 && (
                    <div className="row">
                      <span>
                        Shipping / Freight{Number(reviewInvoice.shippingTax || 0) > 0 ? ` (SAC ${reviewInvoice.shippingSacCode || "996812"})` : ""}:
                      </span>
                      <span>
                        {Number(reviewInvoice.shippingTax || 0) > 0
                          ? `₹${Number(reviewInvoice.shippingTaxable || 0).toLocaleString("en-IN")} + ₹${Number(reviewInvoice.shippingTax || 0).toLocaleString("en-IN")} GST (Incl. above)`
                          : `+ ₹${Number(reviewInvoice.shippingCharges).toLocaleString("en-IN")}`}
                      </span>
                    </div>
                  )}
                  <div className="row total">
                    <span>Grand Total Paid:</span>
                    <strong style={{ color: "#e3000f", fontSize: "18px" }}>
                      ₹{Number(reviewInvoice.grandTotal || 0).toLocaleString("en-IN")}
                    </strong>
                  </div>
                  <div className="in-words">
                    <strong>Amount in Words:</strong> {numberToWordsINR(reviewInvoice.grandTotal || 0)}
                  </div>
                </div>

                {/* Notes */}
                {reviewInvoice.notes && (
                  <div className="pi-review-notes">
                    <strong>Customer Notes / Terms:</strong>
                    <p>{reviewInvoice.notes}</p>
                  </div>
                )}
              </div>

              <div className="pi-modal-footer">
                <button
                  className="pi-btn pi-btn-secondary"
                  onClick={() => setReviewInvoice(null)}
                >
                  Close
                </button>
                <button
                  className="pi-btn pi-btn-secondary"
                  onClick={() => {
                    const inv = reviewInvoice;
                    setReviewInvoice(null);
                    handleOpenEdit(inv);
                  }}
                >
                  <Edit3 size={14} /> Edit Invoice
                </button>
                <button
                  className="pi-btn pi-btn-primary"
                  onClick={() => handleDownloadPdf(reviewInvoice)}
                >
                  <Download size={14} /> Download PDF Invoice
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AdminLayout>
  );
};

export default PaidInvoicesPage;
