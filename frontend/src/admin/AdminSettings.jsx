import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { RefreshCw, CheckCircle2, FileText, Hash, FileSpreadsheet } from "lucide-react";
import API_BASE_URL from "../apiConfig";
import AdminLayout from "./AdminLayout";
import { formatDocumentNumberFromSettings as formatSequencePreview } from "../utils/storeSettings";
import "./AdminSettings.css";

const getSavedLocalSettings = () => {
  try {
    const raw = localStorage.getItem("etosm_store_settings");
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.error(e);
  }
  return null;
};

const AdminSettings = () => {
  const navigate = useNavigate();
  const [settings, setSettings] = useState(() => {
    const local = getSavedLocalSettings();
    return {
      companyName: local?.companyName || "ETOSM TECHNOLOGY",
      companyEmail: local?.companyEmail || "",
      invoicePrefix: local?.invoicePrefix || "INV",
      invoiceSequence: local?.invoiceSequence || 1,
      invoicePadding: local?.invoicePadding || 4,
      creditNotePrefix: local?.creditNotePrefix || "CN",
      creditNoteSequence: local?.creditNoteSequence || 1,
      creditNotePadding: local?.creditNotePadding || 4,
      quotationNumber: local?.quotationNumber || formatSequencePreview(local?.quotationPrefix, "QT", local?.quotationSequence, local?.quotationPadding),
      expressShippingPrice: local?.expressShippingPrice ?? 190,
      standardShippingPrice: local?.standardShippingPrice ?? 80,
      bankName: local?.bankName || "INDIAN BANK",
      accountNumber: local?.accountNumber || "7776386819",
      ifscCode: local?.ifscCode || "IDIB000T038",
      bankBranch: local?.bankBranch || "",
      upiId: local?.upiId || "etosm@indianbk",
    };
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    fetchSettings();
  }, []);

  const fetchSettings = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/settings`);
      const data = await res.json();
      const local = getSavedLocalSettings() || {};
      if (data) {
        const merged = {
          companyName: data.companyName || local.companyName || "ETOSM TECHNOLOGY",
          companyEmail: (data.companyEmail !== undefined && data.companyEmail !== null && data.companyEmail !== "")
            ? data.companyEmail
            : (local.companyEmail || ""),
          invoicePrefix: data.invoicePrefix || local.invoicePrefix || "INV",
          invoiceSequence: data.invoiceSequence !== undefined ? data.invoiceSequence : (local.invoiceSequence || 1),
          invoicePadding: data.invoicePadding !== undefined ? data.invoicePadding : (local.invoicePadding || 4),
          creditNotePrefix: data.creditNotePrefix || local.creditNotePrefix || "CN",
          creditNoteSequence: data.creditNoteSequence !== undefined ? data.creditNoteSequence : (local.creditNoteSequence || 1),
          creditNotePadding: data.creditNotePadding !== undefined ? data.creditNotePadding : (local.creditNotePadding || 4),
          quotationNumber:
            data.quotationNumber ||
            local.quotationNumber ||
            formatSequencePreview(data.quotationPrefix || local.quotationPrefix, "QT", data.quotationSequence ?? local.quotationSequence, data.quotationPadding ?? local.quotationPadding),
          expressShippingPrice: data.expressShippingPrice ?? local.expressShippingPrice ?? 190,
          standardShippingPrice: data.standardShippingPrice ?? local.standardShippingPrice ?? 80,
          bankName: data.bankName || local.bankName || "INDIAN BANK",
          accountNumber: data.accountNumber || local.accountNumber || "7776386819",
          ifscCode: data.ifscCode || local.ifscCode || "IDIB000T038",
          bankBranch: data.bankBranch !== undefined ? data.bankBranch : (local.bankBranch || ""),
          upiId: data.upiId || local.upiId || "etosm@indianbk",
        };
        setSettings(merged);
        localStorage.setItem("etosm_store_settings", JSON.stringify(merged));
      }
    } catch (err) {
      console.error("Failed to fetch settings:", err);
    } finally {
      setLoading(false);
    }
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setSettings((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleSyncSequences = async () => {
    const token = localStorage.getItem("token");
    setSyncing(true);
    setMessage("");
    try {
      const res = await fetch(`${API_BASE_URL}/admin/settings/sync-sequences`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`
        }
      });
      const data = await res.json();
      if (res.ok && data.settings) {
        setSettings((prev) => ({
          ...prev,
          invoiceSequence: data.settings.invoiceSequence,
          creditNoteSequence: data.settings.creditNoteSequence,
          quotationNumber: data.settings.quotationNumber || prev.quotationNumber,
        }));
        setMessage("Sequences synchronized successfully with existing documents!");
      } else {
        setMessage(data.message || "Failed to sync sequences");
      }
    } catch (err) {
      setMessage("Error syncing sequence numbers with database");
    } finally {
      setSyncing(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMessage("");

    const payload = {
      companyName: settings.companyName || "ETOSM TECHNOLOGY",
      companyEmail: (settings.companyEmail || "").trim(),
      invoicePrefix: (settings.invoicePrefix || "INV").trim().toUpperCase(),
      invoiceSequence: Math.max(1, parseInt(settings.invoiceSequence, 10) || 1),
      invoicePadding: Math.max(1, Math.min(10, parseInt(settings.invoicePadding, 10) || 4)),
      creditNotePrefix: (settings.creditNotePrefix || "CN").trim().toUpperCase(),
      creditNoteSequence: Math.max(1, parseInt(settings.creditNoteSequence, 10) || 1),
      creditNotePadding: Math.max(1, Math.min(10, parseInt(settings.creditNotePadding, 10) || 4)),
      quotationNumber: (settings.quotationNumber || "QT-0001").trim(),
      standardShippingPrice: parseFloat(settings.standardShippingPrice) || 0,
      expressShippingPrice: parseFloat(settings.expressShippingPrice) || 0,
      bankName: settings.bankName || "",
      accountNumber: settings.accountNumber || "",
      ifscCode: settings.ifscCode || "",
      bankBranch: (settings.bankBranch || "").trim(),
      upiId: settings.upiId || "",
    };

    // Immediately persist to localStorage
    localStorage.setItem("etosm_store_settings", JSON.stringify(payload));

    const token = localStorage.getItem("token");
    try {
      const res = await fetch(`${API_BASE_URL}/admin/settings`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const savedData = await res.json();
        if (savedData) {
          const finalMerged = {
            ...payload,
            ...savedData,
            companyEmail: savedData.companyEmail || payload.companyEmail,
          };
          setSettings(finalMerged);
          localStorage.setItem("etosm_store_settings", JSON.stringify(finalMerged));
        }
        setMessage("Settings and sequence configuration saved successfully!");
      } else {
        setMessage("Failed to save settings to server.");
      }
    } catch (err) {
      console.error(err);
      setMessage("An error occurred while saving settings.");
    } finally {
      setSaving(false);
      setTimeout(() => setMessage(""), 3500);
    }
  };

  if (loading) {
    return (
      <AdminLayout>
        <div className="settings-loading">Loading settings...</div>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout>
      <div className="admin-settings-container">
        <h2>Settings</h2>
        {message && (
          <div className={`settings-msg ${message.includes("success") ? "success" : "error"}`}>
            {message}
          </div>
        )}

        <form className="settings-form" onSubmit={handleSave}>
          {/* 1. Company Profile & Email */}
          <div className="settings-section">
            <h3>Company Information</h3>
            
            <div className="settings-grid-2">
              <div className="form-group">
                <label>Company / Store Name</label>
                <input
                  type="text"
                  name="companyName"
                  placeholder="e.g. ETOSM TECHNOLOGY"
                  value={settings.companyName || ""}
                  onChange={handleChange}
                  required
                />
              </div>

              <div className="form-group">
                <label>Official Mail (Email Address)</label>
                <input
                  type="email"
                  name="companyEmail"
                  placeholder="e.g. contact@etosm.in"
                  value={settings.companyEmail || ""}
                  onChange={handleChange}
                  required
                />
              </div>
            </div>
          </div>

          {/* 2. Document Numbering Configuration (BUG-001 & BUG-002) */}
          <div className="settings-section" style={{ marginTop: "24px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px", flexWrap: "wrap", gap: "10px" }}>
              <div>
                <h3 style={{ margin: 0, paddingBottom: 0, borderBottom: "none" }}>Document Numbering Configuration</h3>
                <p style={{ margin: "4px 0 0 0", fontSize: "13px", color: "#64748b" }}>
                  Configure invoice, credit note, and quotation prefixes, starting sequence counters, and digit padding.
                </p>
              </div>
              <button
                type="button"
                className="seq-sync-btn"
                onClick={handleSyncSequences}
                disabled={syncing}
                title="Detect highest existing documents and sync sequence counter"
              >
                <RefreshCw size={14} className={syncing ? "spin" : ""} />
                <span>{syncing ? "Syncing..." : "Sync Sequences from DB"}</span>
              </button>
            </div>

            {/* BUG-001: Invoice Number Sequence Configuration */}
            <div className="seq-config-card">
              <h4>
                <FileText size={18} color="#e3000f" />
                <span>Invoice Number Sequence Configuration</span>
              </h4>

              <div className="seq-grid-row">
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label>Prefix / Series Format</label>
                  <input
                    type="text"
                    name="invoicePrefix"
                    placeholder="e.g. INV-26-27"
                    value={settings.invoicePrefix || ""}
                    onChange={handleChange}
                    required
                  />
                  <small style={{ color: "#64748b", marginTop: "4px", display: "block" }}>
                    e.g. INV-26-27, INV-2026, INV-&#123;FY&#125;, INV
                  </small>
                </div>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label>Next Sequence Number</label>
                  <input
                    type="number"
                    name="invoiceSequence"
                    min="1"
                    placeholder="e.g. 101"
                    value={settings.invoiceSequence || 1}
                    onChange={handleChange}
                    required
                  />
                  <small style={{ color: "#64748b", marginTop: "4px", display: "block" }}>
                    Next issued sequence (e.g. 101, 1001)
                  </small>
                </div>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label>Minimum Digit Width</label>
                  <select
                    name="invoicePadding"
                    value={settings.invoicePadding || 4}
                    onChange={handleChange}
                    className="seq-select-input"
                  >
                    <option value="3">3 Digits (e.g. 001)</option>
                    <option value="4">4 Digits (e.g. 0001)</option>
                    <option value="5">5 Digits (e.g. 00001)</option>
                    <option value="6">6 Digits (e.g. 000001)</option>
                  </select>
                  <small style={{ color: "#64748b", marginTop: "4px", display: "block" }}>
                    Min width (expands beyond 9999)
                  </small>
                </div>
              </div>

              <div className="seq-preview-box">
                <div className="seq-preview-left">
                  <span className="seq-preview-label">Live Next Invoice Format:</span>
                </div>
                <div className="seq-preview-badge">
                  {formatSequencePreview(settings.invoicePrefix, "INV", settings.invoiceSequence, settings.invoicePadding)}
                </div>
              </div>
            </div>

            {/* BUG-001: Credit Note Number Sequence Configuration */}
            <div className="seq-config-card">
              <h4>
                <Hash size={18} color="#e3000f" />
                <span>Credit Note Number Sequence Configuration</span>
              </h4>

              <div className="seq-grid-row">
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label>Prefix / Series Format</label>
                  <input
                    type="text"
                    name="creditNotePrefix"
                    placeholder="e.g. CN-26-27"
                    value={settings.creditNotePrefix || ""}
                    onChange={handleChange}
                    required
                  />
                  <small style={{ color: "#64748b", marginTop: "4px", display: "block" }}>
                    e.g. CN-26-27, CN-2026, CN-&#123;FY&#125;, CN
                  </small>
                </div>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label>Next Sequence Number</label>
                  <input
                    type="number"
                    name="creditNoteSequence"
                    min="1"
                    placeholder="e.g. 5 or 101"
                    value={settings.creditNoteSequence || 1}
                    onChange={handleChange}
                    required
                  />
                  <small style={{ color: "#64748b", marginTop: "4px", display: "block" }}>
                    Next issued sequence (e.g. 5, 101)
                  </small>
                </div>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label>Minimum Digit Width</label>
                  <select
                    name="creditNotePadding"
                    value={settings.creditNotePadding || 4}
                    onChange={handleChange}
                    className="seq-select-input"
                  >
                    <option value="3">3 Digits (e.g. 001)</option>
                    <option value="4">4 Digits (e.g. 0001)</option>
                    <option value="5">5 Digits (e.g. 00001)</option>
                    <option value="6">6 Digits (e.g. 000001)</option>
                  </select>
                  <small style={{ color: "#64748b", marginTop: "4px", display: "block" }}>
                    Min width (expands beyond 9999)
                  </small>
                </div>
              </div>

              <div className="seq-preview-box">
                <div className="seq-preview-left">
                  <span className="seq-preview-label">Live Next Credit Note Format:</span>
                </div>
                <div className="seq-preview-badge">
                  {formatSequencePreview(settings.creditNotePrefix, "CN", settings.creditNoteSequence, settings.creditNotePadding)}
                </div>
              </div>
            </div>

            {/* Quotation Number */}
            <div className="seq-config-card">
              <h4>
                <FileSpreadsheet size={18} color="#e3000f" />
                <span>Quotation Number</span>
              </h4>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label>Quotation Number</label>
                <input
                  type="text"
                  name="quotationNumber"
                  placeholder="e.g. QT-0001"
                  value={settings.quotationNumber || ""}
                  onChange={handleChange}
                  required
                />
              </div>
            </div>
          </div>

          {/* 3. Payment Settlement & Bank Details */}
          <div className="settings-section" style={{ marginTop: "24px" }}>
            <h3>Payment Settlement & Bank Info</h3>
            
            <div className="settings-grid-2">
              <div className="form-group">
                <label>Bank Name</label>
                <input
                  type="text"
                  name="bankName"
                  placeholder="e.g. INDIAN BANK"
                  value={settings.bankName || ""}
                  onChange={handleChange}
                />
              </div>

              <div className="form-group">
                <label>Account Number</label>
                <input
                  type="text"
                  name="accountNumber"
                  placeholder="e.g. 7776386819"
                  value={settings.accountNumber || ""}
                  onChange={handleChange}
                />
              </div>

              <div className="form-group">
                <label>IFSC Code</label>
                <input
                  type="text"
                  name="ifscCode"
                  placeholder="e.g. IDIB000T038"
                  value={settings.ifscCode || ""}
                  onChange={handleChange}
                />
              </div>

              <div className="form-group">
                <label>Bank Branch</label>
                <input
                  type="text"
                  name="bankBranch"
                  placeholder="e.g. Tiruchengodu Branch"
                  value={settings.bankBranch || ""}
                  onChange={handleChange}
                />
              </div>

              <div className="form-group">
                <label>UPI ID (VPA)</label>
                <input
                  type="text"
                  name="upiId"
                  placeholder="e.g. etosm@indianbk"
                  value={settings.upiId || ""}
                  onChange={handleChange}
                />
              </div>
            </div>
          </div>

          <button type="submit" className="save-settings-btn" disabled={saving}>
            {saving ? "Saving..." : "Save Settings"}
          </button>
        </form>
      </div>
    </AdminLayout>
  );
};

export default AdminSettings;
