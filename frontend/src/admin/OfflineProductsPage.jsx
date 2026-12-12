import React, { useState, useEffect, useMemo } from "react";
import {
  Package,
  Plus,
  Search,
  Edit3,
  Power,
  CheckCircle2,
  XCircle,
  AlertCircle,
  X,
  Tag
} from "lucide-react";
import API_BASE_URL from "../apiConfig";
import AdminLayout from "./AdminLayout";
import "./OfflineProductsPage.css";

const EMPTY_FORM = {
  title: "",
  sku: "",
  hsn: "8507",
  category: "",
  unit: "Units",
  sellingPrice: "",
  gstPercent: 18,
  taxMode: "exclusive",
  image: "",
  internalNotes: "",
  isActive: true
};

const OfflineProductsPage = () => {
  const token = localStorage.getItem("token");
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all"); // all | active | inactive
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [storeCategories, setStoreCategories] = useState([]);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [formData, setFormData] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const [toast, setToast] = useState(null);
  const showToast = (message, type = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  useEffect(() => {
    fetchOfflineProducts();
    fetchStoreCategories();
  }, []);

  const fetchStoreCategories = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/categories`);
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data)) {
        setStoreCategories(
          data
            .map((c) => (typeof c === "string" ? c : c?.name || "").trim())
            .filter(Boolean)
        );
      }
    } catch (err) {
      console.error("Fetch categories error:", err);
    }
  };

  const fetchOfflineProducts = async () => {
    try {
      setLoading(true);
      const res = await fetch(`${API_BASE_URL}/admin/offline-products`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) throw new Error("Failed to load offline products");
      const data = await res.json();
      setProducts(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error("Fetch offline products error:", err);
      showToast(err.message || "Failed to load offline products", "error");
    } finally {
      setLoading(false);
    }
  };

  const categories = useMemo(() => {
    const set = new Set([
      ...storeCategories,
      ...products.map((p) => (p.category || "").trim()).filter(Boolean)
    ]);
    return Array.from(set).sort();
  }, [products, storeCategories]);

  const stats = useMemo(() => {
    const total = products.length;
    const active = products.filter((p) => p.isActive !== false).length;
    return { total, active, inactive: total - active };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return products.filter((p) => {
      const isAct = p.isActive !== false;
      if (statusFilter === "active" && !isAct) return false;
      if (statusFilter === "inactive" && isAct) return false;
      if (categoryFilter !== "all" && (p.category || "General") !== categoryFilter) return false;
      if (!q) return true;
      return (
        (p.title && p.title.toLowerCase().includes(q)) ||
        (p.sku && p.sku.toLowerCase().includes(q)) ||
        (p.hsn && p.hsn.toLowerCase().includes(q)) ||
        (p.category && p.category.toLowerCase().includes(q)) ||
        (p.internalNotes && p.internalNotes.toLowerCase().includes(q))
      );
    });
  }, [products, searchTerm, statusFilter, categoryFilter]);

  const openCreateModal = () => {
    setEditingItem(null);
    setFormData(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEditModal = (item) => {
    setEditingItem(item);
    setFormData({
      title: item.title || "",
      sku: item.sku || "",
      hsn: item.hsn || "8507",
      category: item.category || "General",
      unit: item.unit || "Units",
      sellingPrice: item.sellingPrice !== undefined ? String(item.sellingPrice) : "",
      gstPercent: item.gstPercent !== undefined ? Number(item.gstPercent) : 18,
      taxMode: item.taxMode === "inclusive" ? "inclusive" : "exclusive",
      image: item.image || "",
      internalNotes: item.internalNotes || "",
      isActive: item.isActive !== false
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!formData.title.trim()) {
      showToast("Product title is required", "error");
      return;
    }
    if (!formData.sku.trim()) {
      showToast("SKU is required", "error");
      return;
    }
    const priceNum = Number(formData.sellingPrice);
    if (formData.sellingPrice === "" || isNaN(priceNum) || priceNum < 0) {
      showToast("Enter a valid non-negative selling price", "error");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...formData,
        title: formData.title.trim(),
        sku: formData.sku.trim().toUpperCase(),
        hsn: (formData.hsn || "8507").trim(),
        category: (formData.category || "General").trim(),
        unit: (formData.unit || "Units").trim(),
        sellingPrice: priceNum,
        gstPercent: Number(formData.gstPercent) || 0,
        taxMode: formData.taxMode === "inclusive" ? "inclusive" : "exclusive",
        image: formData.image.trim(),
        internalNotes: formData.internalNotes.trim()
      };

      const url = editingItem
        ? `${API_BASE_URL}/admin/offline-products/${editingItem._id}`
        : `${API_BASE_URL}/admin/offline-products`;
      const method = editingItem ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Failed to save offline product");
      }

      if (editingItem) {
        setProducts((prev) => prev.map((p) => (p._id === data._id ? data : p)));
        showToast(`Updated "${data.title}" (${data.sku})`);
      } else {
        setProducts((prev) => [data, ...prev]);
        showToast(`Created offline product "${data.title}" (${data.sku})`);
      }
      setModalOpen(false);
    } catch (err) {
      console.error("Save offline product error:", err);
      showToast(err.message || "Failed to save offline product", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (item) => {
    try {
      const res = await fetch(`${API_BASE_URL}/admin/offline-products/${item._id}/toggle-active`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ isActive: !(item.isActive !== false) })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Failed to update status");
      }
      setProducts((prev) => prev.map((p) => (p._id === data._id ? data : p)));
      showToast(`"${data.title}" marked ${data.isActive ? "Active" : "Inactive"}`);
    } catch (err) {
      showToast(err.message || "Failed to update status", "error");
    }
  };

  return (
    <AdminLayout>
      <div className="op-container">
        {toast && (
          <div className={`op-toast ${toast.type}`}>
            {toast.type === "error" ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
            <span>{toast.message}</span>
          </div>
        )}

        <div className="op-header">
          <div>
            <span className="op-eyebrow">INTERNAL & B2B / MARKETPLACE CATALOG</span>
            <h1>Offline Products Master</h1>
            <p>
              Reusable internal, walk-in, B2B, and marketplace SKUs for Invoices & Quotations. Excluded from the public website storefront.
            </p>
          </div>
          <button className="op-btn op-btn-primary" onClick={openCreateModal}>
            <Plus size={16} /> Add Offline Product
          </button>
        </div>

        <div className="op-stats-grid">
          <div className="op-stat-card">
            <span className="op-stat-label">Total Offline SKUs</span>
            <strong className="op-stat-value">{stats.total}</strong>
          </div>
          <div className="op-stat-card active">
            <span className="op-stat-label">Active (Available in Billing)</span>
            <strong className="op-stat-value">{stats.active}</strong>
          </div>
          <div className="op-stat-card inactive">
            <span className="op-stat-label">Inactive / Archived</span>
            <strong className="op-stat-value">{stats.inactive}</strong>
          </div>
        </div>

        <div className="op-controls">
          <div className="op-search-box">
            <Search size={16} />
            <input
              type="text"
              placeholder="Search by title, SKU, HSN/SAC, category, or notes..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            {searchTerm && (
              <button className="op-clear-btn" onClick={() => setSearchTerm("")}>
                <X size={14} />
              </button>
            )}
          </div>

          <select
            className="op-select"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="all">All Categories ({categories.length})</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>{cat}</option>
            ))}
          </select>

          <select
            className="op-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">Status: All</option>
            <option value="active">Active Only</option>
            <option value="inactive">Inactive Only</option>
          </select>
        </div>

        <div className="op-table-card">
          {loading ? (
            <div className="op-empty">Loading offline products...</div>
          ) : filteredProducts.length === 0 ? (
            <div className="op-empty">
              <Package size={38} color="#cbd5e1" />
              <h3>No Offline Products Found</h3>
              <p>Create your first reusable offline or marketplace SKU for invoicing and quotations.</p>
              <button className="op-btn op-btn-primary" onClick={openCreateModal}>
                <Plus size={15} /> Add Offline Product
              </button>
            </div>
          ) : (
            <div className="op-table-scroll">
              <table className="op-table">
                <thead>
                  <tr>
                    <th>SKU & Product</th>
                    <th>Category & Unit</th>
                    <th>HSN / SAC</th>
                    <th style={{ textAlign: "right" }}>Selling Price</th>
                    <th style={{ textAlign: "center" }}>Tax Mode & GST</th>
                    <th style={{ textAlign: "center" }}>Status</th>
                    <th style={{ textAlign: "center" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredProducts.map((p) => {
                    const isAct = p.isActive !== false;
                    return (
                      <tr key={p._id} className={!isAct ? "is-inactive" : ""}>
                        <td>
                          <div className="op-prod-cell">
                            {p.image ? (
                              <img
                                src={p.image.startsWith("http") ? p.image : `${API_BASE_URL}${p.image}`}
                                alt={p.title}
                                className="op-thumb"
                                onError={(e) => { e.target.style.display = "none"; }}
                              />
                            ) : (
                              <div className="op-thumb-placeholder">
                                <Tag size={16} />
                              </div>
                            )}
                            <div>
                              <span className="op-sku-pill">{p.sku}</span>
                              <div className="op-prod-title">{p.title}</div>
                              {p.internalNotes && (
                                <div className="op-prod-notes" title={p.internalNotes}>
                                  {p.internalNotes}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className="op-cat-pill">{p.category || "General"}</span>
                          <div className="op-sub-meta">Unit: {p.unit || "Units"}</div>
                        </td>
                        <td>
                          <span className="op-mono">{p.hsn || "8507"}</span>
                        </td>
                        <td style={{ textAlign: "right", fontWeight: 700, whiteSpace: "nowrap" }}>
                          ₹{Number(p.sellingPrice || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td style={{ textAlign: "center" }}>
                          <span className={`op-tax-pill ${p.taxMode === "inclusive" ? "incl" : "excl"}`}>
                            {p.taxMode === "inclusive" ? "Incl. GST" : "Excl. GST"} • {p.gstPercent ?? 18}%
                          </span>
                        </td>
                        <td style={{ textAlign: "center" }}>
                          <span className={`op-status-pill ${isAct ? "active" : "inactive"}`}>
                            {isAct ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                            {isAct ? "Active" : "Inactive"}
                          </span>
                        </td>
                        <td style={{ textAlign: "center", whiteSpace: "nowrap" }}>
                          <div className="op-actions">
                            <button
                              className="op-icon-btn"
                              onClick={() => openEditModal(p)}
                              title="Edit Offline Product"
                            >
                              <Edit3 size={14} /> Edit
                            </button>
                            <button
                              className={`op-icon-btn ${isAct ? "deactivate" : "activate"}`}
                              onClick={() => handleToggleActive(p)}
                              title={isAct ? "Deactivate SKU" : "Activate SKU"}
                            >
                              <Power size={14} /> {isAct ? "Deactivate" : "Activate"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {modalOpen && (
          <div className="op-modal-overlay" onClick={() => setModalOpen(false)}>
            <div className="op-modal-card" onClick={(e) => e.stopPropagation()}>
              <div className="op-modal-header">
                <h3>{editingItem ? `Edit Offline Product (${editingItem.sku})` : "Add Offline Product"}</h3>
                <button className="op-close-btn" onClick={() => setModalOpen(false)}>
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSave} className="op-modal-form">
                <div className="op-form-grid">
                  <div className="op-field" style={{ gridColumn: "1 / -1" }}>
                    <label>Product / Service Title *</label>
                    <input
                      type="text"
                      value={formData.title}
                      onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                      placeholder="e.g. Custom 48V 30Ah LFP Battery Pack (B2B)"
                      required
                    />
                  </div>

                  <div className="op-field">
                    <label>Unique SKU *</label>
                    <input
                      type="text"
                      value={formData.sku}
                      onChange={(e) => setFormData({ ...formData, sku: e.target.value.toUpperCase() })}
                      placeholder="e.g. OFF-LFP-4830"
                      required
                    />
                  </div>

                  <div className="op-field">
                    <label>HSN / SAC Code *</label>
                    <input
                      type="text"
                      value={formData.hsn}
                      onChange={(e) => setFormData({ ...formData, hsn: e.target.value })}
                      placeholder="e.g. 8507"
                      required
                    />
                  </div>

                  <div className="op-field">
                    <label>Category *</label>
                    <select
                      value={formData.category}
                      onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                      required
                    >
                      <option value="">-- Select Category --</option>
                      {categories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="op-field">
                    <label>Unit *</label>
                    <input
                      type="text"
                      value={formData.unit}
                      onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
                      placeholder="e.g. Units, Pcs, Set, Kg"
                      required
                    />
                  </div>

                  <div className="op-field">
                    <label>Selling Price (₹) *</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={formData.sellingPrice}
                      onChange={(e) => setFormData({ ...formData, sellingPrice: e.target.value })}
                      placeholder="e.g. 12500"
                      required
                    />
                  </div>

                  <div className="op-field">
                    <label>GST Rate (%) *</label>
                    <select
                      value={formData.gstPercent}
                      onChange={(e) => setFormData({ ...formData, gstPercent: Number(e.target.value) })}
                    >
                      <option value={0}>0% (Exempt)</option>
                      <option value={5}>5%</option>
                      <option value={12}>12%</option>
                      <option value={18}>18%</option>
                      <option value={28}>28%</option>
                    </select>
                  </div>

                  <div className="op-field">
                    <label>Tax Calculation Mode *</label>
                    <select
                      value={formData.taxMode}
                      onChange={(e) => setFormData({ ...formData, taxMode: e.target.value })}
                    >
                      <option value="exclusive">Exclusive (Price + GST)</option>
                      <option value="inclusive">Inclusive (GST included in Price)</option>
                    </select>
                  </div>

                  <div className="op-field">
                    <label>Status</label>
                    <select
                      value={formData.isActive ? "active" : "inactive"}
                      onChange={(e) => setFormData({ ...formData, isActive: e.target.value === "active" })}
                    >
                      <option value="active">Active (Show in Billing Picker)</option>
                      <option value="inactive">Inactive (Hidden from Billing Picker)</option>
                    </select>
                  </div>

                  <div className="op-field" style={{ gridColumn: "1 / -1" }}>
                    <label>Internal Notes (Optional — never shown on website)</label>
                    <textarea
                      rows={2}
                      value={formData.internalNotes}
                      onChange={(e) => setFormData({ ...formData, internalNotes: e.target.value })}
                      placeholder="Vendor/marketplace reference, procurement notes, or custom spec..."
                    />
                  </div>
                </div>

                <div className="op-modal-footer">
                  <button type="button" className="op-btn op-btn-secondary" onClick={() => setModalOpen(false)}>
                    Cancel
                  </button>
                  <button type="submit" className="op-btn op-btn-primary" disabled={saving}>
                    {saving ? "Saving..." : editingItem ? "Save Changes" : "Create Offline Product"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </AdminLayout>
  );
};

export default OfflineProductsPage;
