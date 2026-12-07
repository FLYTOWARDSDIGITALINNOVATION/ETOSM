import axios from "axios";

const API_BASE_URL = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1"
                     ? "http://127.0.0.1:5001"       // local dev
                     : window.location.origin + "/api"; // VPS production (same origin)

export function isTestAdminContext() {
  try {
    if (window.location.pathname.startsWith("/admintest")) return true;
    const u = JSON.parse(localStorage.getItem("user") || "null");
    return String(u?.email || "").toLowerCase() === "testadmin@etosm.in";
  } catch {
    return false;
  }
}

// Route /admintest and testadmin@etosm.in API requests to the 'test' database
if (typeof window !== "undefined" && !window.__etosmFetchPatched) {
  window.__etosmFetchPatched = true;
  const origFetch = window.fetch.bind(window);
  window.fetch = (input, init = {}) => {
    try {
      const url = typeof input === "string" ? input : input?.url || "";
      if (url.startsWith(API_BASE_URL) && isTestAdminContext()) {
        const headers = new Headers(init?.headers || (typeof input !== "string" ? input?.headers : undefined) || {});
        if (!headers.has("x-admin-db")) {
          headers.set("x-admin-db", "test");
        }
        return origFetch(input, { ...init, headers });
      }
    } catch {
      // fall back to original fetch
    }
    return origFetch(input, init);
  };

  axios.interceptors.request.use((config) => {
    if (isTestAdminContext() && String(config.url || "").startsWith(API_BASE_URL)) {
      config.headers = config.headers || {};
      if (!config.headers["x-admin-db"]) {
        config.headers["x-admin-db"] = "test";
      }
    }
    return config;
  });
}

export default API_BASE_URL;
