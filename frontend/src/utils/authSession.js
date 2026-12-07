import API_BASE_URL from "../apiConfig";

/**
 * Notifies the backend to record the user's logout timestamp before clearing local session.
 */
export async function recordUserLogout() {
  try {
    const token = localStorage.getItem("token");
    const user = JSON.parse(localStorage.getItem("user") || "null");
    if (token || user?.email || user?.id) {
      await fetch(`${API_BASE_URL}/logout`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          email: user?.email || "",
          userId: user?.id || user?._id || "",
        }),
        keepalive: true,
      });
    }
  } catch {
    // Ignore network errors during logout so user session always clears
  } finally {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
  }
}
