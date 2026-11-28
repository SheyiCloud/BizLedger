// Calls API Gateway with the access token. It NEVER sends a userId: the backend reads it from the token.
const Api = (() => {
  const BASE = window.CONFIG.apiUrl.replace(/\/+$/, "");
  async function request(path, options = {}) {
    const token = await Auth.getAccessToken();
    if (!token) { window.location.href = "index.html"; throw new Error("Please log in again."); }
    let res;
    try {
      res = await fetch(`${BASE}${path}`, {
        ...options,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      });
    } catch { throw new Error("Could not reach the server."); } // usually CORS or a wrong API URL
    if (res.status === 401) { Auth.clear(); window.location.href = "index.html"; throw new Error("Session expired."); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || "Something went wrong.");
    return data;
  }
  return {
    list: () => request("/transactions"),
    create: (tx) => request("/transactions", { method: "POST", body: JSON.stringify(tx) }),
    remove: (id) => request(`/transactions/${encodeURIComponent(id)}`, { method: "DELETE" }), // '#' must be encoded
  };
})();
