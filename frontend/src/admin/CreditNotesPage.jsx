import API_BASE_URL from "../apiConfig";
import React, { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  FileText,
  Plus,
  Search,
  Filter,
  CheckCircle2,
  Clock,
  RotateCcw,
  Download,
  Printer,
  Trash2,
  Eye,
  X,
  FileSpreadsheet,
  AlertCircle,
  Building,
  Phone,
  Receipt,
  DollarSign,
  ArrowRight,
  RefreshCw,
  Tag,
  Edit3,
  ShieldCheck
} from "lucide-react";
import jsPDF from "jspdf";
import { generateEtosmCreditNotePdf, printEtosmCreditNotePdf } from "../utils/invoicePdfGenerator";
import { fetchLiveStoreSettings, formatDocumentNumberFromSettings, getLocalStoreSettings } from "../utils/storeSettings";
import AdminLayout from "./AdminLayout";
import { clearAdminSectionCache, getAdminSectionCache, setAdminSectionCache } from "../utils/dataCache";
import "./CreditNotesPage.css";

const CREDIT_REASONS = [
  "Goods Returned",
  "Overbilling / Price Correction",
  "Post-Sale Discount",
  "Order / Invoice Cancellation",
  "Defective / Damaged Component",
  "Warranty Credit",
  "Other"
];

// Helper to sanitize and clean linked invoice number (BUG-001)
const formatLinkedInvoice = (invNum) => {
  if (!invNum) return "";
  return String(invNum).replace(/^INV-26-27-0001-(2026-\d+)/i, "INV-$1");
};

const CreditNotesPage = () => {
  const navigate = useNavigate();
  const token = localStorage.getItem("token");

  // State (instant from cache so page renders without spinner)
  const initialCache = getAdminSectionCache("credit_notes");
  const [creditNotes, setCreditNotes] = useState(() => initialCache?.items || []);
  const [stats, setStats] = useState(() => initialCache?.stats || {
    totalCount: 0,
    totalCreditValue: 0,
    appliedValue: 0,
    refundedValue: 0,
    issuedCount: 0,
    appliedCount: 0,
    refundedCount: 0
  });
  const [searchTerm, setSearchTerm] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 80;
  const [statusFilter, setStatusFilter] = useState("all");

  // Available Invoices & Customers for Auto-fill (BUG-010: Searchable Invoice Selection)
  const [availableInvoices, setAvailableInvoices] = useState([]);
  const [availableCustomers, setAvailableCustomers] = useState([]);
  const [invoiceSearchFilter, setInvoiceSearchFilter] = useState("");

  // Modals
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editingCN, setEditingCN] = useState(null);
  const [previewCN, setPreviewCN] = useState(null);
  const [statusModalCN, setStatusModalCN] = useState(null);

  // Credit Eligibility State (BUG-023: Over-credit Prevention)
  const [creditEligibility, setCreditEligibility] = useState(null);

  // Form State
  const [formData, setFormData] = useState({
    creditNoteNumber: "",
    creditNoteDate: new Date().toISOString().split("T")[0],
    invoiceId: "",
    invoiceNumber: "",
    customerId: "",
    customerName: "",
    customerEmail: "",
    customerPhone: "",
    customerCompany: "",
    customerAddress: "",
    customerGstin: "",
    placeOfSupply: "Tamil Nadu (33)",
    reason: "Goods Returned",
    items: [
      {
        name: "",
        description: "",
        sku: "",
        quantity: 1,
        unitPrice: 0,
        gstPercent: 18
      }
    ],
    status: "Issued",
    deductFromInvoiceBalance: true,
    refundMode: "Bank Transfer",
    refundReference: "",
    notes: "Credit note issued subject to standard return policy."
  });
  const [submitting, setSubmitting] = useState(false);

  // Toast
  const [toast, setToast] = useState(null);
  const showToast = (message, type = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  // Auth check & init
  useEffect(() => {
    const user = JSON.parse(localStorage.getItem("user") || "null");
    if (!token || !user || !user.isAdmin) {
      navigate("/login");
    } else {
      fetchCreditNotes();
      fetchInvoicesAndCustomers();
    }
  }, [navigate]);

  // Fetch Credit Notes
  const fetchCreditNotes = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/admin/credit-notes`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) throw new Error(`HTTP error ${res.status}`);
      const data = await res.json();
      const list = Array.isArray(data.creditNotes) ? data.creditNotes : [];
      setCreditNotes(list);
      if (data.stats) setStats(data.stats);
      setAdminSectionCache("credit_notes", { items: list, stats: data.stats || null });
    } catch (err) {
      console.error("Failed to load credit notes:", err);
      showToast("Error loading credit notes", "error");
    }
  };

  // Fetch Invoices & Customers for Quick Selection
  const fetchInvoicesAndCustomers = async () => {
    try {
      const [invRes, custRes] = await Promise.all([
        fetch(`${API_BASE_URL}/admin/invoices`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_BASE_URL}/admin/customers`, { headers: { Authorization: `Bearer ${token}` } })
      ]);

      if (invRes.ok) {
        const invData = await invRes.json();
        setAvailableInvoices(Array.isArray(invData) ? invData : []);
      }
      if (custRes.ok) {
        const custData = await custRes.json();
        setAvailableCustomers(Array.isArray(custData.customers) ? custData.customers : []);
      }
    } catch (err) {
      console.error("Failed to load invoice/customer catalogs:", err);
    }
  };

  // Fetch Next CN Number
  const fetchNextNumber = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/admin/credit-notes/next-number`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store"
      });
      if (res.ok) {
        const data = await res.json();
        if (data.nextNumber) return data.nextNumber;
      }
    } catch (err) {
      console.error("Error fetching next number:", err);
    }
    const local = getLocalStoreSettings();
    return formatDocumentNumberFromSettings(
      local?.creditNotePrefix,
      "CN",
      Math.max(Number(local?.creditNoteSequence) || 1, creditNotes.length + 1)
    );
  };

  // Open Create Modal
  const handleOpenCreateModal = async () => {
    const nextNum = await fetchNextNumber();
    setEditingCN(null);
    setFormData({
      creditNoteNumber: nextNum,
      creditNoteDate: new Date().toISOString().split("T")[0],
      invoiceId: "",
      invoiceNumber: "",
      customerId: "",
      customerName: "",
      customerEmail: "",
      customerPhone: "",
      customerCompany: "",
      customerAddress: "",
      customerGstin: "",
      placeOfSupply: "Tamil Nadu (33)",
      reason: "Goods Returned",
      items: [
        {
          name: "",
          description: "",
          sku: "",
          quantity: 1,
          unitPrice: 0,
          gstPercent: 18
        }
      ],
      status: "Issued",
      deductFromInvoiceBalance: true,
      refundMode: "Bank Transfer",
      refundReference: "",
      notes: "Credit note issued subject to standard return policy."
    });
    setCreditEligibility(null);
    setInvoiceSearchFilter("");
    setCreateModalOpen(true);
  };

  // Open Edit Modal (Reuses the full Issue Credit Note modal in authorised revision mode)
  const handleOpenEditModal = async (cn) => {
    setEditingCN(cn);
    const formattedDate = cn.creditNoteDate
      ? new Date(cn.creditNoteDate).toISOString().split("T")[0]
      : new Date().toISOString().split("T")[0];
    const mappedItems = Array.isArray(cn.items) && cn.items.length > 0
      ? cn.items.map((it) => ({
          productId: it.productId || "",
          name: it.name || "",
          description: it.description || "",
          sku: it.sku || "",
          quantity: it.quantity !== undefined && it.quantity !== null && it.quantity !== "" ? Math.max(0, Number(it.quantity) || 0) : 1,
          unitPrice: Math.max(0, Number(it.unitPrice) || 0),
          gstPercent: Number(it.gstPercent) >= 0 ? Number(it.gstPercent) : 18
        }))
      : [
          {
            name: "",
            description: "",
            sku: "",
            quantity: 1,
            unitPrice: 0,
            gstPercent: 18
          }
        ];

    setFormData({
      creditNoteNumber: cn.creditNoteNumber || "",
      creditNoteDate: formattedDate,
      invoiceId: cn.invoiceId || "",
      invoiceNumber: cn.invoiceNumber || "",
      customerId: cn.customerId || "",
      customerName: cn.customerName || "",
      customerEmail: cn.customerEmail || "",
      customerPhone: cn.customerPhone || "",
      customerCompany: cn.customerCompany || "",
      customerAddress: cn.customerAddress || "",
      customerGstin: cn.customerGstin || "",
      placeOfSupply: cn.placeOfSupply || "Tamil Nadu (33)",
      reason: cn.reason || "Goods Returned",
      items: mappedItems,
      status: cn.status || "Issued",
      deductFromInvoiceBalance: cn.status === "Applied to Invoice" || Boolean(cn.appliedInvoiceNumber),
      refundMode: cn.refundMode || "Bank Transfer",
      refundReference: cn.refundReference || "",
      notes: cn.notes || ""
    });
    setCreditEligibility(null);
    setInvoiceSearchFilter("");
    setCreateModalOpen(true);

    if (cn.invoiceId) {
      try {
        const elRes = await fetch(
          `${API_BASE_URL}/admin/invoices/${cn.invoiceId}/credit-eligibility?excludeCreditNoteId=${cn._id}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (elRes.ok) {
          const elData = await elRes.json();
          setCreditEligibility(elData);
        }
      } catch (err) {
        console.error("Eligibility check error:", err);
      }
    }
  };

  // Select Linked Invoice (with BUG-023 & BUG-005 Credit Eligibility & Inclusive Tax Extraction)
  const handleSelectInvoice = async (invId) => {
    if (!invId) {
      setCreditEligibility(null);
      setFormData((prev) => ({
        ...prev,
        invoiceId: "",
        invoiceNumber: ""
      }));
      return;
    }
    const inv = availableInvoices.find((i) => i._id === invId);
    if (!inv) return;

    let eligibleList = null;
    let eligibilityPayload = null;
    try {
      const excludeParam = editingCN ? `?excludeCreditNoteId=${editingCN._id}` : "";
      const elRes = await fetch(`${API_BASE_URL}/admin/invoices/${inv._id}/credit-eligibility${excludeParam}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (elRes.ok) {
        const elData = await elRes.json();
        eligibilityPayload = elData;
        setCreditEligibility(elData);
        eligibleList = elData.eligibleItems || elData.items;
        if (elData.isFullyCredited) {
          showToast(`Blocked: Invoice #${inv.invoiceNumber} is already fully credited (₹${Number(elData.totalPreviouslyCredited || 0).toLocaleString("en-IN")}). Remaining eligibility is ₹0.`, "error");
        }
      }
    } catch (err) {
      console.error("Eligibility check error:", err);
    }

    setFormData((prev) => {
      let finalItems = [];
      if (eligibleList && eligibleList.length > 0) {
        finalItems = eligibleList.map((item) => ({
          name: item.name,
          description: item.description || "",
          sku: item.sku || "",
          quantity: Math.max(1, item.remainingEligibleQuantity > 0 ? item.remainingEligibleQuantity : 1),
          maxEligibleQty: item.remainingEligibleQuantity,
          originalQty: item.originalQuantity ?? item.invoicedQuantity,
          alreadyCreditedQty: item.alreadyCreditedQuantity ?? item.previouslyCreditedQuantity ?? 0,
          unitPrice: Math.max(0, Number(item.unitPrice) || 0),
          gstPercent: Number(item.gstPercent) >= 0 ? Number(item.gstPercent) : 18
        }));
      } else if (Array.isArray(inv.items) && inv.items.length > 0) {
        finalItems = inv.items.map((i) => {
          const qty = Math.max(1, Number(i.quantity) || 1);
          const gstPct = Number(i.gstPercent) >= 0 ? Number(i.gstPercent) : 18;
          const isInclusive = Boolean(i.isTaxInclusive || inv.taxPreference === "inclusive");
          const taxableUnit = Number(i.baseUnitPrice) > 0
            ? Number(i.baseUnitPrice)
            : Number(i.taxableAmount) > 0
              ? Number((Number(i.taxableAmount) / qty).toFixed(2))
              : isInclusive && gstPct > 0
                ? Number((Number(i.unitPrice || 0) / (1 + gstPct / 100)).toFixed(2))
                : Number(i.unitPrice) || 0;
          return {
            name: i.name,
            description: i.description || "",
            sku: i.sku || "",
            quantity: qty,
            maxEligibleQty: qty,
            originalQty: qty,
            alreadyCreditedQty: 0,
            unitPrice: Math.max(0, taxableUnit),
            gstPercent: gstPct
          };
        });
      } else {
        finalItems = prev.items;
      }

      return {
        ...prev,
        invoiceId: inv._id,
        invoiceNumber: inv.invoiceNumber,
        customerId: inv.customerId || "",
        customerName: inv.customerName || "",
        customerEmail: inv.customerEmail || "",
        customerPhone: inv.customerPhone || "",
        customerCompany: inv.customerCompany || "",
        customerAddress: inv.customerAddress || "",
        customerGstin: inv.customerGstin || "",
        placeOfSupply: inv.placeOfSupply || "Tamil Nadu (33)",
        items: finalItems
      };
    });
    if (!eligibilityPayload?.isFullyCredited) {
      showToast(`Loaded invoice #${inv.invoiceNumber} with eligible quantities`);
    }
  };

  // Select Saved Customer
  const handleSelectCustomer = (cust) => {
    setFormData((prev) => ({
      ...prev,
      customerId: cust._id || "",
      customerName: cust.name || "",
      customerEmail: cust.email || "",
      customerPhone: cust.phone || "",
      customerCompany: cust.company || "",
      customerAddress: cust.address || "",
      customerGstin: cust.gstin || ""
    }));
  };

  // Line Item Handlers
  const handleItemChange = (index, field, value) => {
    const newItems = [...formData.items];
    newItems[index] = { ...newItems[index], [field]: value };
    setFormData({ ...formData, items: newItems });
  };

  const handleAddItem = () => {
    setFormData({
      ...formData,
      items: [
        ...formData.items,
        {
          name: "",
          description: "",
          sku: "",
          quantity: 1,
          unitPrice: 0,
          gstPercent: 18
        }
      ]
    });
  };

  const handleRemoveItem = (index) => {
    if (formData.items.length <= 1) {
      showToast("Credit note must have at least one line item", "error");
      return;
    }
    const newItems = formData.items.filter((_, i) => i !== index);
    setFormData({ ...formData, items: newItems });
  };

  // Calculated Totals
  const calculations = useMemo(() => {
    let subtotal = 0;
    let totalTax = 0;

    const computedItems = formData.items.map((i) => {
      const qty = i.quantity === "" || i.quantity === null || i.quantity === undefined ? 0 : Math.max(0, Number(i.quantity) || 0);
      const unit = Number(i.unitPrice) || 0;
      const taxable = qty * unit;
      const rate = Number(i.gstPercent) || 0;
      const tax = (taxable * rate) / 100;
      const total = taxable + tax;

      subtotal += taxable;
      totalTax += tax;

      return {
        ...i,
        taxableAmount: taxable,
        taxAmount: tax,
        totalAmount: total
      };
    });

    const isInterState = !(formData.placeOfSupply || "").toLowerCase().includes("tamil nadu");
    let cgst = 0;
    let sgst = 0;
    let igst = 0;

    if (isInterState) {
      igst = totalTax;
    } else {
      cgst = totalTax / 2;
      sgst = totalTax / 2;
    }

    const totalCreditAmount = subtotal + totalTax;

    return {
      items: computedItems,
      subtotal: Math.round(subtotal * 100) / 100,
      totalTax: Math.round(totalTax * 100) / 100,
      cgstTotal: Math.round(cgst * 100) / 100,
      sgstTotal: Math.round(sgst * 100) / 100,
      igstTotal: Math.round(igst * 100) / 100,
      totalCreditAmount: Math.round(totalCreditAmount * 100) / 100
    };
  }, [formData.items, formData.placeOfSupply]);

  // Submit Credit Note
  const handleSaveCreditNote = async (e) => {
    e.preventDefault();
    if (!formData.customerName.trim()) {
      showToast("Please enter customer name", "error");
      return;
    }
    if (formData.items.some((i) => !i.name.trim() || i.unitPrice === "" || i.unitPrice === null || i.unitPrice === undefined || Number(i.unitPrice) < 0 || isNaN(Number(i.unitPrice)))) {
      showToast("Please provide valid product name and non-negative price for all items", "error");
      return;
    }

    // BUG-005 / BUG-023: Over-credit validation check against remaining eligible quantity & invoice total
    if (creditEligibility) {
      if (creditEligibility.isFullyCredited) {
        showToast("Blocked: This invoice is already fully credited (Remaining Eligible: ₹0).", "error");
        return;
      }
      if (calculations.totalCreditAmount > Number(creditEligibility.remainingEligibleAmount || 0) + 1.0) {
        showToast(
          `Over-credit error: Total credit (₹${calculations.totalCreditAmount.toFixed(2)}) exceeds remaining eligible balance (₹${Number(creditEligibility.remainingEligibleAmount || 0).toFixed(2)}).`,
          "error"
        );
        return;
      }
    }

    for (const it of formData.items) {
      if (it.maxEligibleQty !== undefined && Number(it.quantity) > Number(it.maxEligibleQty)) {
        showToast(`Over-credit error: "${it.name}" has only ${it.maxEligibleQty} remaining eligible unit(s).`, "error");
        return;
      }
    }

    setSubmitting(true);
    try {
      const payload = {
        ...formData,
        items: calculations.items,
        subtotal: calculations.subtotal,
        totalTax: calculations.totalTax,
        cgstTotal: calculations.cgstTotal,
        sgstTotal: calculations.sgstTotal,
        igstTotal: calculations.igstTotal,
        totalCreditAmount: calculations.totalCreditAmount,
        ...(editingCN ? { revisionReason: "Credit note updated" } : {})
      };

      const isEdit = Boolean(editingCN);
      const url = isEdit
        ? `${API_BASE_URL}/admin/credit-notes/${editingCN._id}`
        : `${API_BASE_URL}/admin/credit-notes`;

      const res = await fetch(url, {
        method: isEdit ? "PUT" : "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || (isEdit ? "Failed to update credit note" : "Failed to create credit note"));

      showToast(
        isEdit
          ? `Credit Note #${payload.creditNoteNumber} updated successfully!`
          : `Credit Note #${payload.creditNoteNumber} issued successfully!`
      );
      setCreateModalOpen(false);
      setEditingCN(null);
      fetchCreditNotes();
      fetchLiveStoreSettings();
      clearAdminSectionCache("billing_reports");
    } catch (err) {
      console.error("Save CN error:", err);
      showToast(err.message || "Failed to save credit note", "error");
    } finally {
      setSubmitting(false);
    }
  };

  // Update Status
  const handleUpdateStatus = async (cn, newStatus, refundInfo = {}) => {
    try {
      const res = await fetch(`${API_BASE_URL}/admin/credit-notes/${cn._id}/status`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ status: newStatus, ...refundInfo })
      });

      if (res.ok) {
        showToast(`Credit note #${cn.creditNoteNumber} updated to "${newStatus}"`);
        setStatusModalCN(null);
        fetchCreditNotes();
        clearAdminSectionCache("billing_reports");
      } else {
        throw new Error("Failed to update status");
      }
    } catch (err) {
      showToast(err.message || "Failed to update status", "error");
    }
  };

  // Delete Credit Note (Statutory Safe)
  const handleDeleteCreditNote = async (cn) => {
    if (cn.status !== "Cancelled" && cn.status !== "Draft") {
      showToast("Statutory Compliance: Issued credit notes cannot be destructively deleted. Mark status as Cancelled instead.", "error");
      return;
    }
    if (!window.confirm(`Are you sure you want to delete Credit Note #${cn.creditNoteNumber}?`)) {
      return;
    }

    try {
      const res = await fetch(`${API_BASE_URL}/admin/credit-notes/${cn._id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (res.ok) {
        showToast(`Credit Note #${cn.creditNoteNumber} deleted`);
        fetchCreditNotes();
        clearAdminSectionCache("billing_reports");
        if (previewCN && previewCN._id === cn._id) setPreviewCN(null);
      } else {
        showToast(data.message || "Failed to delete credit note", "error");
      }
    } catch (err) {
      showToast(err.message || "Failed to delete credit note", "error");
    }
  };

  // Generate Official Vector PDF (Matching Create Invoice Vector Layout)
  const handleDownloadPDF = async (cn) => {
    try {
      showToast("Generating official Credit Note PDF...", "info");
      const doc = await generateEtosmCreditNotePdf(cn);
      doc.save(`EToSM_CreditNote_${(cn.creditNoteNumber || "CN").replace(/[/\\?%*:|"<>]/g, "-")}.pdf`);
      showToast(`Downloaded Credit Note #${cn.creditNoteNumber} PDF`);
    } catch (err) {
      console.error("PDF generation failed:", err);
      showToast("Failed to generate PDF document", "error");
    }
  };

  // Direct Print Official Credit Note PDF
  const handlePrintCreditNote = async (cn) => {
    try {
      showToast("Opening Credit Note for print...", "info");
      await printEtosmCreditNotePdf(cn);
    } catch (err) {
      console.error("Print failed:", err);
      showToast("Failed to print Credit Note", "error");
    }
  };

  // Filtered List
  const filteredCreditNotes = useMemo(() => {
    return creditNotes.filter((cn) => {
      if (statusFilter !== "all" && cn.status !== statusFilter) return false;
      if (!searchTerm.trim()) return true;

      const q = searchTerm.toLowerCase();
      return (
        (cn.creditNoteNumber || "").toLowerCase().includes(q) ||
        (cn.invoiceNumber || "").toLowerCase().includes(q) ||
        (cn.customerName || "").toLowerCase().includes(q) ||
        (cn.customerPhone || "").includes(q) ||
        (cn.customerCompany || "").toLowerCase().includes(q) ||
        (cn.reason || "").toLowerCase().includes(q)
      );
    });
  }, [creditNotes, statusFilter, searchTerm]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredCreditNotes.length / ITEMS_PER_PAGE));
  const paginatedCreditNotes = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredCreditNotes.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredCreditNotes, currentPage]);

  // BUG-010: Searchable Invoice Selection for Credit Notes
  const filteredAvailableInvoices = useMemo(() => {
    if (!invoiceSearchFilter.trim()) return availableInvoices;
    const term = invoiceSearchFilter.toLowerCase().trim();
    return availableInvoices.filter((inv) => {
      const invNum = String(inv.invoiceNumber || "").toLowerCase();
      const custName = String(inv.customerName || "").toLowerCase();
      const orderId = String(inv.sourceOrderNumber || inv.orderId || inv.amazonOrderId || "").toLowerCase();
      return invNum.includes(term) || custName.includes(term) || orderId.includes(term);
    });
  }, [availableInvoices, invoiceSearchFilter]);

  // Export CSV
  const handleExportCSV = () => {
    if (filteredCreditNotes.length === 0) {
      showToast("No credit notes to export", "error");
      return;
    }

    const headers = [
      "Credit Note #",
      "Date",
      "Customer Name",
      "Company",
      "Phone",
      "Original Invoice #",
      "Reason",
      "Taxable Subtotal (INR)",
      "Total GST (INR)",
      "Total Credit Amount (INR)",
      "Status",
      "Refund Mode",
      "Refund Reference"
    ];

    const rows = [headers.join(",")];
    const totals = {
      subtotal: 0,
      totalTax: 0,
      totalCreditAmount: 0
    };

    filteredCreditNotes.forEach((cn) => {
      const subVal = Number(cn.subtotal || 0);
      const taxVal = Number(cn.totalTax || 0);
      const creditVal = Number(cn.totalCreditAmount || 0);

      totals.subtotal += subVal;
      totals.totalTax += taxVal;
      totals.totalCreditAmount += creditVal;

      rows.push([
        `"${cn.creditNoteNumber}"`,
        `"${cn.creditNoteDate ? new Date(cn.creditNoteDate).toLocaleDateString("en-IN") : ""}"`,
        `"${(cn.customerName || "").replace(/"/g, '""')}"`,
        `"${(cn.customerCompany || "").replace(/"/g, '""')}"`,
        `"${cn.customerPhone || ""}"`,
        `"${cn.invoiceNumber || ""}"`,
        `"${(cn.reason || "").replace(/"/g, '""')}"`,
        subVal.toFixed(2),
        taxVal.toFixed(2),
        creditVal.toFixed(2),
        `"${cn.status || "Issued"}"`,
        `"${cn.refundMode || ""}"`,
        `"${(cn.refundReference || "").replace(/"/g, '""')}"`
      ].join(","));
    });

    rows.push([
      `"GRAND TOTAL"`,
      `""`,
      `""`,
      `""`,
      `""`,
      `""`,
      `""`,
      totals.subtotal.toFixed(2),
      totals.totalTax.toFixed(2),
      totals.totalCreditAmount.toFixed(2),
      `""`,
      `""`,
      `""`
    ].join(","));

    const csvContent = `\uFEFF${rows.join("\r\n")}`;
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `ETOSM_CreditNotes_${new Date().toISOString().split("T")[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast(`Exported ${filteredCreditNotes.length} credit notes to CSV`);
  };

  return (
    <AdminLayout>
      <div className="credit-notes-page">
        {/* Toast */}
        {toast && (
          <div className={`cn-toast ${toast.type}`}>
            {toast.type === "success" ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
            <span>{toast.message}</span>
          </div>
        )}

        {/* Page Header */}
        <div className="cn-page-header">
          <div className="header-title-box">
            <span className="cn-eyebrow">ACCOUNTING ADJUSTMENTS & RETURNS</span>
            <h1>Credit Notes</h1>
            <p>
              Issue, manage, and track credit notes for goods returned, billing corrections, discounts, and order cancellations. Deduct directly from invoice balances or issue customer refunds.
            </p>
          </div>

          <div className="header-actions-box">
            <button className="cn-btn primary" onClick={handleOpenCreateModal}>
              <Plus size={16} />
              <span>Issue Credit Note</span>
            </button>
            <button className="cn-btn secondary" onClick={handleExportCSV}>
              <FileSpreadsheet size={16} />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* 4 KPI CARDS */}
        <div className="cn-kpis-grid">
          <div className="cn-kpi-card">
            <div className="kpi-icon-wrap primary">
              <FileText size={20} />
            </div>
            <div className="kpi-info">
              <span className="kpi-label">TOTAL CREDIT NOTES</span>
              <h2 className="kpi-val">{stats.totalCount || 0}</h2>
              <span className="kpi-sub">{stats.issuedCount || 0} open / active notes</span>
            </div>
          </div>

          <div className="cn-kpi-card highlight">
            <div className="kpi-icon-wrap danger">
              <DollarSign size={20} />
            </div>
            <div className="kpi-info">
              <span className="kpi-label">TOTAL CREDIT VALUE</span>
              <h2 className="kpi-val danger">₹{Number(stats.totalCreditValue || 0).toLocaleString("en-IN")}</h2>
              <span className="kpi-sub">Total credited amount issued</span>
            </div>
          </div>

          <div className="cn-kpi-card">
            <div className="kpi-icon-wrap success">
              <Receipt size={20} />
            </div>
            <div className="kpi-info">
              <span className="kpi-label">APPLIED TO INVOICES</span>
              <h2 className="kpi-val text-success">₹{Number(stats.appliedValue || 0).toLocaleString("en-IN")}</h2>
              <span className="kpi-sub">{stats.appliedCount || 0} invoice balance offsets</span>
            </div>
          </div>

          <div className="cn-kpi-card">
            <div className="kpi-icon-wrap info">
              <RotateCcw size={20} />
            </div>
            <div className="kpi-info">
              <span className="kpi-label">DIRECT REFUNDED</span>
              <h2 className="kpi-val text-info">₹{Number(stats.refundedValue || 0).toLocaleString("en-IN")}</h2>
              <span className="kpi-sub">{stats.refundedCount || 0} refunded payments</span>
            </div>
          </div>
        </div>

        {/* Search & Filter Bar */}
        <div className="cn-filter-card">
          <div className="filter-search-box">
            <Search size={16} className="search-icon" />
            <input
              type="text"
              placeholder="Search credit note #, invoice #, customer name, company, phone..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            {searchTerm && (
              <button className="clear-btn" onClick={() => setSearchTerm("")}>
                <X size={14} />
              </button>
            )}
          </div>

          <div className="filter-status-tabs">
            <button
              className={`status-tab ${statusFilter === "all" ? "active" : ""}`}
              onClick={() => setStatusFilter("all")}
            >
              All ({creditNotes.length})
            </button>
            <button
              className={`status-tab ${statusFilter === "Issued" ? "active" : ""}`}
              onClick={() => setStatusFilter("Issued")}
            >
              Issued ({stats.issuedCount || 0})
            </button>
            <button
              className={`status-tab ${statusFilter === "Applied to Invoice" ? "active" : ""}`}
              onClick={() => setStatusFilter("Applied to Invoice")}
            >
              Applied to Invoice ({stats.appliedCount || 0})
            </button>
            <button
              className={`status-tab ${statusFilter === "Refunded" ? "active" : ""}`}
              onClick={() => setStatusFilter("Refunded")}
            >
              Refunded ({stats.refundedCount || 0})
            </button>
          </div>
        </div>

        {/* Credit Notes Table */}
        <div className="cn-table-container">
          {filteredCreditNotes.length === 0 ? (
            <div className="cn-empty-box">
              <FileText size={48} color="#94a3b8" />
              <h3>No Credit Notes Found</h3>
              <p>
                {searchTerm || statusFilter !== "all"
                  ? "No credit notes matched your search criteria."
                  : "Issue a new credit note for returned products, price adjustments, or refunds."}
              </p>
              <button className="cn-btn primary" onClick={handleOpenCreateModal}>
                <Plus size={16} />
                <span>Issue First Credit Note</span>
              </button>
            </div>
          ) : (
            <div className="cn-table-scroll">
              <table className="cn-table">
                <thead>
                  <tr>
                    <th style={{ width: "210px", minWidth: "200px", whiteSpace: "nowrap" }}>CREDIT NOTE # & DATE</th>
                    <th style={{ minWidth: "200px" }}>CUSTOMER & ENTITY</th>
                    <th style={{ width: "150px", minWidth: "140px", whiteSpace: "nowrap" }}>REASON</th>
                    <th style={{ width: "175px", minWidth: "165px", whiteSpace: "nowrap" }}>LINKED INVOICE</th>
                    <th style={{ textAlign: "right", width: "110px", minWidth: "100px", whiteSpace: "nowrap" }}>TAX</th>
                    <th style={{ textAlign: "right", width: "145px", minWidth: "135px", whiteSpace: "nowrap" }}>CREDIT AMOUNT</th>
                    <th style={{ textAlign: "center", width: "120px", minWidth: "110px", whiteSpace: "nowrap" }}>STATUS</th>
                    <th style={{ textAlign: "center", width: "140px", minWidth: "130px", whiteSpace: "nowrap" }}>ACTIONS</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedCreditNotes.map((cn) => (
                    <tr key={cn._id}>
                      <td style={{ whiteSpace: "nowrap" }}>
                        <strong className="cn-number-bold">
                          {cn.creditNoteNumber}
                          {Number(cn.revisionCount) > 0 && (
                            <span className="cn-rev-badge" title={`${cn.revisionCount} revisions recorded`}>
                              R{cn.revisionCount}
                            </span>
                          )}
                        </strong>
                        <span className="cn-date-sub">
                          {cn.creditNoteDate ? new Date(cn.creditNoteDate).toLocaleDateString("en-IN") : "N/A"}
                        </span>
                      </td>

                      <td>
                        <div className="cust-block">
                          <strong>{cn.customerName}</strong>
                          {cn.customerCompany && (
                            <span className="cust-company"><Building size={11} /> {cn.customerCompany}</span>
                          )}
                          {cn.customerPhone && (
                            <span className="cust-phone"><Phone size={11} /> {cn.customerPhone}</span>
                          )}
                        </div>
                      </td>

                      <td style={{ whiteSpace: "nowrap" }}>
                        <span className="reason-pill">{cn.reason || "Goods Returned"}</span>
                      </td>

                      <td style={{ whiteSpace: "nowrap" }}>
                        {cn.invoiceNumber ? (
                          <span className="linked-inv-badge">#{formatLinkedInvoice(cn.invoiceNumber)}</span>
                        ) : (
                          <span className="text-muted">Standalone</span>
                        )}
                      </td>

                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        <span className="tax-val">₹{Number(cn.totalTax || 0).toLocaleString("en-IN")}</span>
                      </td>

                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        <strong className="credit-amt-large">
                          ₹{Number(cn.totalCreditAmount || 0).toLocaleString("en-IN")}
                        </strong>
                      </td>

                      <td style={{ textAlign: "center", whiteSpace: "nowrap" }}>
                        <span className={`cn-status-badge ${cn.status?.toLowerCase().replace(/[^a-z]/g, "")}`}>
                          {cn.status || "Issued"}
                        </span>
                      </td>

                      <td style={{ textAlign: "center", whiteSpace: "nowrap" }}>
                        <div className="table-actions-row">
                          <button
                            className="action-icon view"
                            onClick={() => setPreviewCN(cn)}
                            title="Preview Credit Note"
                          >
                            <Eye size={15} />
                          </button>
                          <button
                            className="action-icon print"
                            onClick={() => handleDownloadPDF(cn)}
                            title="Download Official A4 PDF"
                          >
                            <Download size={15} />
                          </button>
                          {cn.status !== "Cancelled" && (
                            <button
                              className="action-icon revise"
                              onClick={() => handleOpenEditModal(cn)}
                              title="Edit Credit Note"
                            >
                              <Edit3 size={15} />
                            </button>
                          )}
                          <button
                            className="action-icon status-change"
                            onClick={() => setStatusModalCN(cn)}
                            title="Change Status (Applied / Refunded)"
                          >
                            <Tag size={15} />
                          </button>
                          <button
                            className="action-icon delete"
                            onClick={() => handleDeleteCreditNote(cn)}
                            title="Delete Credit Note"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {totalPages > 1 && (
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 16px", borderTop: "1px solid #e2e8f0", background: "#f8fafc", fontSize: "13px" }}>
                  <span style={{ color: "#64748b" }}>
                    Showing {(currentPage - 1) * ITEMS_PER_PAGE + 1}–{Math.min(currentPage * ITEMS_PER_PAGE, filteredCreditNotes.length)} of {filteredCreditNotes.length} credit notes
                  </span>
                  <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                    <button type="button" className="btn-secondary" disabled={currentPage <= 1} onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}>
                      Previous
                    </button>
                    <span style={{ fontWeight: 600 }}>Page {currentPage} of {totalPages}</span>
                    <button type="button" className="btn-secondary" disabled={currentPage >= totalPages} onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}>
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* MODAL 1: ISSUE / EDIT CREDIT NOTE MODAL */}
        {createModalOpen && (
          <div className="modal-backdrop" onClick={() => { setCreateModalOpen(false); setEditingCN(null); }}>
            <div className="cn-form-modal" onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <div>
                  <span className="modal-eyebrow">
                    {editingCN ? `EDIT CREDIT ADJUSTMENT • REV ${editingCN.revisionCount || 0}` : "NEW CREDIT ADJUSTMENT"}
                  </span>
                  <h2>{editingCN ? `Edit Credit Note #${editingCN.creditNoteNumber}` : "Issue Credit Note"}</h2>
                  <p className="modal-subtitle">
                    {editingCN
                      ? "Update client details, linked invoice, or add/edit credited products and line items."
                      : "Credit notes can be linked to an existing invoice to offset balances or issued standalone for returns."}
                  </p>
                </div>
                <button className="modal-close" onClick={() => { setCreateModalOpen(false); setEditingCN(null); }}>
                  <X size={20} />
                </button>
              </div>

              <form onSubmit={handleSaveCreditNote} className="cn-form-body">
                {/* Invoice Auto-Fill Selector (BUG-010: Searchable invoice selection) */}
                <div className="quick-import-card">
                  <div className="import-row">
                    <label>⚡ Quick Link to Existing Invoice (Auto-Fills Client & Items):</label>
                    <div style={{ display: "flex", gap: "8px", marginBottom: "8px", width: "100%" }}>
                      <input
                        type="text"
                        placeholder="🔍 Search by Invoice #, Customer, or Amazon/Order ID..."
                        value={invoiceSearchFilter}
                        onChange={(e) => setInvoiceSearchFilter(e.target.value)}
                        style={{
                          flex: 1,
                          padding: "8px 12px",
                          borderRadius: "6px",
                          border: "1px solid #cbd5e1",
                          fontSize: "12.5px"
                        }}
                      />
                      {invoiceSearchFilter && (
                        <button
                          type="button"
                          onClick={() => setInvoiceSearchFilter("")}
                          style={{
                            padding: "6px 12px",
                            borderRadius: "6px",
                            border: "1px solid #cbd5e1",
                            background: "#f1f5f9",
                            fontSize: "12px",
                            cursor: "pointer"
                          }}
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <select
                      value={formData.invoiceId}
                      onChange={(e) => handleSelectInvoice(e.target.value)}
                    >
                      <option value="">
                        {filteredAvailableInvoices.length === 0
                          ? "-- No matching invoice found --"
                          : `-- Choose an Invoice to credit against (${filteredAvailableInvoices.length} available) --`}
                      </option>
                      {filteredAvailableInvoices.map((inv) => (
                        <option key={inv._id} value={inv._id}>
                          #{inv.invoiceNumber}
                          {inv.sourceOrderNumber ? ` [Order: ${inv.sourceOrderNumber}]` : ""} - {inv.customerName} (₹{Number(inv.grandTotal).toLocaleString("en-IN")})
                          {Number(inv.balanceAmount) > 0 ? ` [Balance Due: ₹${inv.balanceAmount}]` : " [Paid]"}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {creditEligibility && (
                  <div className={`cn-eligibility-summary ${creditEligibility.isFullyCredited ? "full" : "partial"}`} style={{ margin: "0 0 16px 0", padding: "10px 14px", background: creditEligibility.isFullyCredited ? "#fef2f2" : "#f0fdf4", border: `1px solid ${creditEligibility.isFullyCredited ? "#fecaca" : "#bbf7d0"}`, borderRadius: "8px", display: "flex", alignItems: "center", gap: "10px", fontSize: "12px", color: creditEligibility.isFullyCredited ? "#991b1b" : "#166534" }}>
                    <ShieldCheck size={18} />
                    <div style={{ flex: 1 }}>
                      <strong>Credit Eligibility (BUG-023):</strong> Invoiced: ₹{Number(creditEligibility.totalInvoicedAmount || 0).toLocaleString("en-IN")} • Credited so far: ₹{Number(creditEligibility.totalPreviouslyCredited || 0).toLocaleString("en-IN")} ({creditEligibility.priorCreditNotesCount} prior CN) • Remaining Eligible: <strong>₹{Number(creditEligibility.remainingEligibleAmount || 0).toLocaleString("en-IN")}</strong>
                    </div>
                    {creditEligibility.isFullyCredited && (
                      <span style={{ background: "#dc2626", color: "white", padding: "2px 8px", borderRadius: "4px", fontSize: "11px", fontWeight: "700" }}>Fully Credited</span>
                    )}
                  </div>
                )}

                <div className="form-grid-3">
                  <div className="cn-form-group">
                    <label>Credit Note Number *</label>
                    <input
                      type="text"
                      value={formData.creditNoteNumber}
                      onChange={(e) => setFormData({ ...formData, creditNoteNumber: e.target.value })}
                      readOnly={Boolean(editingCN)}
                      style={editingCN ? { background: "#f1f5f9", color: "#475569", cursor: "not-allowed" } : undefined}
                      required
                    />
                  </div>

                  <div className="cn-form-group">
                    <label>Credit Note Date *</label>
                    <input
                      type="date"
                      value={formData.creditNoteDate}
                      onChange={(e) => setFormData({ ...formData, creditNoteDate: e.target.value })}
                      required
                    />
                  </div>

                  <div className="cn-form-group">
                    <label>Reason for Credit Note *</label>
                    <select
                      value={formData.reason}
                      onChange={(e) => setFormData({ ...formData, reason: e.target.value })}
                    >
                      {CREDIT_REASONS.map((r) => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="form-grid-3">
                  <div className="cn-form-group">
                    <label>Customer Name *</label>
                    <input
                      type="text"
                      placeholder="e.g. Anandha Kumar"
                      value={formData.customerName}
                      onChange={(e) => setFormData({ ...formData, customerName: e.target.value })}
                      required
                    />
                  </div>

                  <div className="cn-form-group">
                    <label>Mobile Number (Phone)</label>
                    <input
                      type="tel"
                      placeholder="+91 88070 80216"
                      value={formData.customerPhone}
                      onChange={(e) => setFormData({ ...formData, customerPhone: e.target.value })}
                    />
                  </div>

                  <div className="cn-form-group">
                    <label>Company / Entity Name</label>
                    <input
                      type="text"
                      placeholder="e.g. Apex Power Systems Ltd"
                      value={formData.customerCompany}
                      onChange={(e) => setFormData({ ...formData, customerCompany: e.target.value })}
                    />
                  </div>
                </div>

                <div className="form-grid-2">
                  <div className="cn-form-group">
                    <label>Full Billing / Return Address</label>
                    <input
                      type="text"
                      placeholder="e.g. 2/167, Merkukadu, Ramapuram, Tiruchengodu"
                      value={formData.customerAddress}
                      onChange={(e) => setFormData({ ...formData, customerAddress: e.target.value })}
                    />
                  </div>

                  <div className="cn-form-group">
                    <label>Customer GSTIN (Optional)</label>
                    <input
                      type="text"
                      placeholder="33AAAAA0000A1Z5"
                      value={formData.customerGstin}
                      onChange={(e) => setFormData({ ...formData, customerGstin: e.target.value })}
                    />
                  </div>
                </div>

                {/* Line Items Builder */}
                <div className="cn-items-section">
                  <div className="items-header">
                    <h4>Credited Products & Line Items</h4>
                    <button type="button" className="cn-btn secondary small" onClick={handleAddItem}>
                      <Plus size={14} /> <span>Add Line Item</span>
                    </button>
                  </div>

                  <div className="cn-items-table-scroll">
                  <table className="cn-items-table">
                    <thead>
                      <tr>
                        <th style={{ width: "40%" }}>PRODUCT / RETURN ITEM NAME</th>
                        <th style={{ width: "12%" }}>QTY</th>
                        <th style={{ width: "18%" }}>UNIT PRICE (₹)</th>
                        <th style={{ width: "14%" }}>GST %</th>
                        <th style={{ width: "16%", textAlign: "right" }}>CREDIT TOTAL (₹)</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {formData.items.map((item, idx) => {
                        const qtyNum = item.quantity === "" || item.quantity === null || item.quantity === undefined ? 0 : Math.max(0, Number(item.quantity) || 0);
                        const rowTotal =
                          qtyNum *
                          (Number(item.unitPrice) || 0) *
                          (1 + (Number(item.gstPercent) || 0) / 100);

                        return (
                          <tr key={idx}>
                            <td>
                              <input
                                type="text"
                                className="item-inp bold"
                                placeholder="Product or component name *"
                                value={item.name}
                                onChange={(e) => handleItemChange(idx, "name", e.target.value)}
                                required
                              />
                            </td>
                            <td>
                              <input
                                type="number"
                                min="0"
                                step="1"
                                inputMode="numeric"
                                className={`item-inp center ${item.maxEligibleQty !== undefined && item.quantity > item.maxEligibleQty ? "over-credit-error" : ""}`}
                                value={item.quantity === 0 ? "0" : (item.quantity ?? "")}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  handleItemChange(idx, "quantity", val === "" ? "" : Math.max(0, parseInt(val, 10) || 0));
                                }}
                              />
                              {item.maxEligibleQty !== undefined && (
                                <div style={{ fontSize: "10px", color: "#64748b", marginTop: "2px", textAlign: "center" }} title={`Invoiced: ${item.originalQty || item.quantity}, Credited: ${item.alreadyCreditedQty || 0}`}>
                                  Max: {item.maxEligibleQty}
                                </div>
                              )}
                            </td>
                            <td>
                              <input
                                type="number"
                                min="0"
                                step="any"
                                inputMode="decimal"
                                className="item-inp right"
                                value={item.unitPrice ?? ""}
                                onChange={(e) => {
                                  handleItemChange(idx, "unitPrice", e.target.value);
                                }}
                              />
                            </td>
                            <td>
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="any"
                                inputMode="decimal"
                                className="item-inp center"
                                placeholder="18"
                                value={item.gstPercent === 0 ? "0" : (item.gstPercent ?? "")}
                                onChange={(e) => {
                                  handleItemChange(idx, "gstPercent", e.target.value);
                                }}
                              />
                            </td>
                            <td style={{ textAlign: "right" }}>
                              <strong>₹{rowTotal.toFixed(2)}</strong>
                            </td>
                            <td>
                              <button
                                type="button"
                                className="row-del-btn"
                                onClick={() => handleRemoveItem(idx)}
                                title="Remove row"
                              >
                                <Trash2 size={14} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  </div>
                </div>

                {/* Totals & Financial Summary */}
                <div className="cn-summary-row">
                  <div className="summary-left">
                    {formData.invoiceId && (
                      <label className="checkbox-label">
                        <input
                          type="checkbox"
                          checked={formData.deductFromInvoiceBalance}
                          onChange={(e) => setFormData({ ...formData, deductFromInvoiceBalance: e.target.checked })}
                        />
                        <span>Automatically deduct this credit note amount from invoice #{formatLinkedInvoice(formData.invoiceNumber)} balance</span>
                      </label>
                    )}

                    <div className="cn-form-group mt-12">
                      <label>Internal Audit Notes & Return Terms</label>
                      <textarea
                        rows={2}
                        value={formData.notes}
                        onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                        placeholder="Remarks regarding return condition or refund reference..."
                      />
                    </div>

                    {editingCN && (
                      <>
                        <div className="form-grid-2 mt-12">
                          <div className="cn-form-group">
                            <label>Place of Supply</label>
                            <input
                              type="text"
                              value={formData.placeOfSupply}
                              onChange={(e) => setFormData({ ...formData, placeOfSupply: e.target.value })}
                            />
                          </div>
                          <div className="cn-form-group">
                            <label>Refund Mode</label>
                            <select
                              value={formData.refundMode}
                              onChange={(e) => setFormData({ ...formData, refundMode: e.target.value })}
                            >
                              <option value="Bank Transfer">Bank Transfer</option>
                              <option value="UPI">UPI</option>
                              <option value="Credit Adjustment">Credit Adjustment</option>
                              <option value="Cash">Cash</option>
                              <option value="Cheque">Cheque</option>
                            </select>
                          </div>
                        </div>
                      </>
                    )}
                  </div>

                  <div className="summary-right">
                    <div className="sum-line">
                      <span>Taxable Subtotal:</span>
                      <span>₹{calculations.subtotal.toFixed(2)}</span>
                    </div>
                    <div className="sum-line">
                      <span>Total GST Tax:</span>
                      <span>₹{calculations.totalTax.toFixed(2)}</span>
                    </div>
                    <div className="sum-line total">
                      <span>Grand Total Credit:</span>
                      <strong className="grand-credit-val">₹{calculations.totalCreditAmount.toFixed(2)}</strong>
                    </div>
                  </div>
                </div>

                {(() => {
                  const isOverCreditBlocked = Boolean(
                    creditEligibility &&
                    (creditEligibility.isFullyCredited ||
                      calculations.totalCreditAmount > Number(creditEligibility.remainingEligibleAmount || 0) + 1.0)
                  );
                  return (
                    <div className="modal-actions-bar">
                      <button
                        type="button"
                        className="cn-btn secondary"
                        onClick={() => { setCreateModalOpen(false); setEditingCN(null); }}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="cn-btn primary"
                        disabled={submitting || isOverCreditBlocked}
                        title={isOverCreditBlocked ? "Blocked: Credit amount exceeds remaining eligible invoice balance" : ""}
                      >
                        {isOverCreditBlocked
                          ? "Credit Blocked (Exceeds Eligible Balance)"
                          : submitting
                            ? (editingCN ? "Saving Revision..." : "Issuing Credit Note...")
                            : (editingCN
                              ? `Save Revision (₹${calculations.totalCreditAmount.toFixed(2)})`
                              : `Issue Credit Note (₹${calculations.totalCreditAmount.toFixed(2)})`)}
                      </button>
                    </div>
                  );
                })()}
              </form>
            </div>
          </div>
        )}

        {/* MODAL 2: PREVIEW CREDIT NOTE */}
        {previewCN && (
          <div className="modal-backdrop" onClick={() => setPreviewCN(null)}>
            <div className="cn-preview-modal" onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <div>
                  <span className="modal-eyebrow">OFFICIAL CREDIT DOCUMENT</span>
                  <h2>Credit Note #{previewCN.creditNoteNumber}</h2>
                  <p className="modal-subtitle">
                    Issued on {previewCN.creditNoteDate ? new Date(previewCN.creditNoteDate).toLocaleDateString("en-IN") : "N/A"}
                  </p>
                </div>
                <div style={{ display: "flex", gap: "8px" }}>
                  <button className="cn-btn secondary small" onClick={() => handlePrintCreditNote(previewCN)}>
                    <Printer size={14} /> <span>Print</span>
                  </button>
                  <button className="cn-btn primary small" onClick={() => handleDownloadPDF(previewCN)}>
                    <Download size={14} /> <span>Download PDF</span>
                  </button>
                  <button className="modal-close" onClick={() => setPreviewCN(null)}>
                    <X size={20} />
                  </button>
                </div>
              </div>

              <div className="preview-body">
                <div className="preview-top-grid">
                  <div className="p-box">
                    <span className="p-label">CREDIT ISSUED TO:</span>
                    <strong className="p-name">{previewCN.customerName}</strong>
                    {previewCN.customerCompany && <div>{previewCN.customerCompany}</div>}
                    {previewCN.customerPhone && <div>Phone: {previewCN.customerPhone}</div>}
                    {previewCN.customerAddress && <div>Address: {previewCN.customerAddress}</div>}
                    {previewCN.customerGstin && <div>GSTIN: {previewCN.customerGstin}</div>}
                  </div>

                  <div className="p-box">
                    <span className="p-label">DOCUMENT DETAILS:</span>
                    <div>Credit Note #: <strong>{previewCN.creditNoteNumber}</strong></div>
                    <div>Original Invoice #: <strong>{previewCN.invoiceNumber ? `#${formatLinkedInvoice(previewCN.invoiceNumber)}` : "Standalone"}</strong></div>
                    <div>Reason: <span className="reason-pill">{previewCN.reason}</span></div>
                    <div>Status: <span className="status-pill-small">{previewCN.status}</span></div>
                    {previewCN.refundMode && <div>Refund Method: {previewCN.refundMode}</div>}
                  </div>
                </div>

                <table className="preview-items-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Item Description</th>
                      <th>Qty</th>
                      <th>Unit Price</th>
                      <th>GST</th>
                      <th style={{ textAlign: "right" }}>Total Credit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewCN.items?.map((item, i) => (
                      <tr key={i}>
                        <td>{i + 1}</td>
                        <td><strong>{item.name}</strong></td>
                        <td>{item.quantity}</td>
                        <td>₹{Number(item.unitPrice).toFixed(2)}</td>
                        <td>{item.gstPercent}%</td>
                        <td style={{ textAlign: "right" }}>₹{Number(item.totalAmount || (item.quantity * item.unitPrice)).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div className="preview-totals-box">
                  <div>Taxable Subtotal: <strong>₹{Number(previewCN.subtotal || 0).toFixed(2)}</strong></div>
                  <div>GST Tax: <strong>₹{Number(previewCN.totalTax || 0).toFixed(2)}</strong></div>
                  <div className="grand-credit-line">
                    Total Credit Amount: <span>₹{Number(previewCN.totalCreditAmount || 0).toFixed(2)}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* MODAL 3: STATUS UPDATE MODAL */}
        {statusModalCN && (
          <div className="modal-backdrop" onClick={() => setStatusModalCN(null)}>
            <div className="cn-status-modal" onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h3>Update Status: #{statusModalCN.creditNoteNumber}</h3>
                <button className="modal-close" onClick={() => setStatusModalCN(null)}><X size={18} /></button>
              </div>
              <div className="status-modal-content">
                <p>Choose the target status for this credit note:</p>
                <div className="status-options-list">
                  <button
                    className="status-choice-btn"
                    onClick={() => handleUpdateStatus(statusModalCN, "Applied to Invoice")}
                  >
                    <CheckCircle2 size={16} color="#16a34a" />
                    <div>
                      <strong>Mark as Applied to Invoice</strong>
                      <small>Credit applied to reduce outstanding invoice balance</small>
                    </div>
                  </button>

                  <button
                    className="status-choice-btn"
                    onClick={() => handleUpdateStatus(statusModalCN, "Refunded", { refundMode: "Bank Transfer", refundReference: "Bank Refund Settled" })}
                  >
                    <RotateCcw size={16} color="#2563eb" />
                    <div>
                      <strong>Mark as Refunded to Customer</strong>
                      <small>Money refunded via Bank Transfer / UPI</small>
                    </div>
                  </button>

                  <button
                    className="status-choice-btn"
                    onClick={() => handleUpdateStatus(statusModalCN, "Issued")}
                  >
                    <Clock size={16} color="#ea580c" />
                    <div>
                      <strong>Keep Open as Issued</strong>
                      <small>Available for future invoice deductions</small>
                    </div>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </AdminLayout>
  );
};

export default CreditNotesPage;
