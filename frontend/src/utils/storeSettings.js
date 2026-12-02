import API_BASE_URL from "../apiConfig";

export const DEFAULT_BANK_DETAILS = {
  bankName: "INDIAN BANK",
  accountNumber: "7776386819",
  ifscCode: "IDIB000T038",
  bankBranch: "",
  upiId: "etosm@indianbk",
};

/**
 * Reads cached store settings from localStorage synchronously.
 */
export function getLocalStoreSettings() {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem("etosm_store_settings");
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    console.warn("Failed to parse local store settings:", err);
    return null;
  }
}

/**
 * Resolves the active company bank details, prioritizing live/saved Admin Settings
 * over stale per-document fallbacks or defaults.
 */
export function resolveBankDetails(sourceBankDetails = null, settingsData = null) {
  const local = getLocalStoreSettings();
  const activeSettings = settingsData || local;

  const pickField = (key) => {
    if (activeSettings && typeof activeSettings[key] === "string" && activeSettings[key].trim() !== "") {
      return activeSettings[key].trim();
    }
    if (local && typeof local[key] === "string" && local[key].trim() !== "") {
      return local[key].trim();
    }
    if (sourceBankDetails && typeof sourceBankDetails[key] === "string" && sourceBankDetails[key].trim() !== "") {
      return sourceBankDetails[key].trim();
    }
    return DEFAULT_BANK_DETAILS[key];
  };

  const pickBranch = () => {
    for (const src of [activeSettings, local, sourceBankDetails]) {
      if (!src) continue;
      const val = src.bankBranch ?? src.branch;
      if (typeof val === "string" && val.trim() !== "") {
        return val.trim();
      }
    }
    return "";
  };

  return {
    bankName: pickField("bankName"),
    accountNumber: pickField("accountNumber"),
    ifscCode: pickField("ifscCode"),
    upiId: pickField("upiId"),
    branch: pickBranch(),
  };
}

/**
 * Fetches latest store settings from the backend and updates localStorage cache.
 */
export async function fetchLiveStoreSettings() {
  const local = getLocalStoreSettings();
  try {
    if (typeof fetch === "undefined") return local || DEFAULT_BANK_DETAILS;
    const res = await fetch(`${API_BASE_URL}/settings`, { cache: "no-store" });
    if (!res.ok) return local || DEFAULT_BANK_DETAILS;
    const data = await res.json();
    if (data && typeof data === "object") {
      const merged = { ...(local || {}), ...data };
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem("etosm_store_settings", JSON.stringify(merged));
        }
      } catch (e) {
        // ignore storage quota errors
      }
      return merged;
    }
  } catch (err) {
    console.warn("Could not fetch live store settings, using cached values:", err);
  }
  return local || DEFAULT_BANK_DETAILS;
}

/**
 * Formats a document number (Invoice / Credit Note / Quotation) using Admin Settings prefix,
 * sequence counter, and zero-padding width.
 */
export function formatDocumentNumberFromSettings(prefixValue, fallbackPrefix, sequenceValue, paddingValue) {
  const now = new Date();
  const yr = now.getFullYear();
  const fyStart = now.getMonth() >= 3 ? yr : yr - 1;
  const fy = `${String(fyStart).slice(-2)}-${String(fyStart + 1).slice(-2)}`;
  const pfx =
    String(prefixValue || fallbackPrefix)
      .trim()
      .toUpperCase()
      .replace(/\{YYYY\}/g, String(yr))
      .replace(/\{YY\}/g, String(yr).slice(-2))
      .replace(/\{FY\}/g, fy)
      .replace(/[-/\s]+$/g, "") || fallbackPrefix;
  const seq = Math.max(1, Number(sequenceValue) || 1);
  const pad = Math.max(1, Math.min(10, Number(paddingValue) || 4));
  return `${pfx}-${String(seq).padStart(pad, "0")}`;
}
