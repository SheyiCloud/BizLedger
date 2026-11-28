// Cognito Hosted UI login using the authorization code flow with PKCE.
const Auth = (() => {
  const C = window.CONFIG;
  const DOMAIN = C.cognitoDomain.replace(/\/+$/, "");
  const TOKENS = "bizledger_tokens", VERIFIER = "bizledger_verifier", STATE = "bizledger_state";
  // Must match a callback + sign-out URL registered in the Cognito app client exactly.
  const redirectUri = window.location.origin + "/index.html";

  const b64url = (buf) =>
    btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const rand = (n) => b64url(crypto.getRandomValues(new Uint8Array(n)));

  async function login(signup = false) {
    const verifier = rand(48), state = rand(16);
    sessionStorage.setItem(VERIFIER, verifier);
    sessionStorage.setItem(STATE, state);
    const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
    const params = new URLSearchParams({
      client_id: C.clientId, response_type: "code", scope: "openid email profile",
      redirect_uri: redirectUri, code_challenge: challenge, code_challenge_method: "S256", state,
    });
    window.location.href = `${DOMAIN}/${signup ? "signup" : "login"}?${params}`;
  }

  async function tokenRequest(body) {
    const res = await fetch(`${DOMAIN}/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: C.clientId, ...body }),
    });
    if (!res.ok) throw new Error("Token request failed");
    return res.json();
  }

  function save(t, oldRefresh) {
    localStorage.setItem(TOKENS, JSON.stringify({
      id_token: t.id_token, access_token: t.access_token,
      refresh_token: t.refresh_token || oldRefresh, expires_at: Date.now() + t.expires_in * 1000,
    }));
  }

  // On the callback page: swap ?code=... for tokens.
  async function handleCallback() {
    const p = new URLSearchParams(window.location.search);
    if (p.get("error")) throw new Error(p.get("error_description") || p.get("error"));
    const code = p.get("code");
    if (!code) return false;
    if (p.get("state") !== sessionStorage.getItem(STATE)) throw new Error("Invalid state. Please try again.");
    save(await tokenRequest({
      grant_type: "authorization_code", code, redirect_uri: redirectUri,
      code_verifier: sessionStorage.getItem(VERIFIER),
    }));
    sessionStorage.removeItem(VERIFIER);
    sessionStorage.removeItem(STATE);
    window.history.replaceState({}, "", redirectUri);
    return true;
  }

  const read = () => { try { return JSON.parse(localStorage.getItem(TOKENS)); } catch { return null; } };
  const isLoggedIn = () => !!read();
  const clear = () => localStorage.removeItem(TOKENS);

  // Returns a valid ACCESS token (the API needs this one, not the ID token).
  async function getAccessToken() {
    const t = read();
    if (!t) return null;
    if (t.expires_at - 60000 > Date.now()) return t.access_token;
    try {
      const n = await tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh_token });
      save(n, t.refresh_token);
      return n.access_token;
    } catch { clear(); return null; }
  }

  function getUser() {
    const t = read();
    if (!t) return {};
    try {
      const b = t.id_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      return JSON.parse(decodeURIComponent(escape(atob(b))));
    } catch { return {}; }
  }

  function logout() {
    clear();
    const p = new URLSearchParams({ client_id: C.clientId, logout_uri: redirectUri });
    window.location.href = `${DOMAIN}/logout?${p}`;
  }

  return { login, handleCallback, isLoggedIn, getAccessToken, getUser, logout, clear };
})();
