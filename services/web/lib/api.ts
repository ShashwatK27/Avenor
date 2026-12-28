/**
 * Avenor API client — talks to the Django control-plane.
 *
 * All requests go to same-origin `/api/...`, which next.config.ts proxies to
 * the backend (so there's no CORS to configure). JWT access/refresh tokens are
 * kept in localStorage; a 401 triggers one refresh-and-retry.
 */

const ACCESS_KEY = "avenor.access";
const REFRESH_KEY = "avenor.refresh";

export const tokens = {
  get access() { return typeof window === "undefined" ? null : localStorage.getItem(ACCESS_KEY); },
  get refresh() { return typeof window === "undefined" ? null : localStorage.getItem(REFRESH_KEY); },
  set(access: string, refresh?: string) {
    localStorage.setItem(ACCESS_KEY, access);
    if (refresh) localStorage.setItem(REFRESH_KEY, refresh);
  },
  clear() { localStorage.removeItem(ACCESS_KEY); localStorage.removeItem(REFRESH_KEY); },
  get isAuthed() { return !!this.access; },
};

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

async function refreshAccess(): Promise<boolean> {
  const refresh = tokens.refresh;
  if (!refresh) return false;
  const res = await fetch("/api/auth/refresh/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh }),
  });
  if (!res.ok) return false;
  const data = await res.json();
  if (!data.access) return false;
  tokens.set(data.access);
  return true;
}

async function authFetch(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
  const headers = new Headers(init.headers);
  if (tokens.access) headers.set("Authorization", `Bearer ${tokens.access}`);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const res = await fetch(path, { ...init, headers });
  if (res.status === 401 && retry && (await refreshAccess())) {
    return authFetch(path, init, false);
  }
  return res;
}

export async function login(username: string, password: string): Promise<void> {
  const res = await fetch("/api/auth/login/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  if (!res.ok) {
    throw new ApiError(res.status, res.status === 401 ? "Wrong username or password." : "Could not sign in. Is the backend running?");
  }
  const data = await res.json();
  tokens.set(data.access, data.refresh);
}

export async function register(username: string, password: string, email: string): Promise<void> {
  const res = await fetch("/api/auth/register/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password, email }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? "Could not create your account.");
  tokens.set(data.access, data.refresh);
}

export function logout() {
  // Best-effort server-side revocation (blacklist the refresh token), then
  // clear locally regardless of the result.
  const refresh = tokens.refresh;
  if (refresh) {
    fetch("/api/auth/logout/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh }),
    }).catch(() => { /* clearing locally is enough */ });
  }
  tokens.clear();
}

/* ── Backend claim shape (from ClaimSerializer) ───────────────────────── */
export interface BackendClaim {
  id: number;
  merchant_name: string;
  claim_type: "PRICE_HIKE" | "REFUND" | "DUPLICATE" | "CANCELLATION";
  estimated_refund: string;
  status: "DETECTED" | "POLICY_CHECKED" | "PENDING_APPROVAL" | "SUBMITTED" | "RESOLVED" | "REJECTED";
  policy_citation: string;
  merchant_reference: string;
  langgraph_thread_id: string | null;
  created_at: string;
  resolved_at: string | null;
}

interface Paginated<T> { count: number; next: string | null; previous: string | null; results: T[] }

export async function fetchClaims(): Promise<BackendClaim[]> {
  const res = await authFetch("/api/claims/");
  if (!res.ok) throw new ApiError(res.status, "Could not load claims.");
  const data: Paginated<BackendClaim> | BackendClaim[] = await res.json();
  return Array.isArray(data) ? data : data.results;
}

export async function approveClaim(id: number): Promise<BackendClaim> {
  const res = await authFetch(`/api/claims/${id}/approve/`, { method: "POST" });
  if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => ({}))).error ?? "Approve failed.");
  return res.json();
}

export async function rejectClaim(id: number): Promise<BackendClaim> {
  const res = await authFetch(`/api/claims/${id}/reject/`, { method: "POST" });
  if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => ({}))).error ?? "Reject failed.");
  return res.json();
}

/** Cancel the subscription behind a price-hike claim (instead of disputing). */
export async function cancelClaim(id: number): Promise<BackendClaim> {
  const res = await authFetch(`/api/claims/${id}/cancel/`, { method: "POST" });
  if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => ({}))).error ?? "Cancel failed.");
  return res.json();
}

/* ── Subscriptions (from SubscriptionSerializer) ──────────────────────── */
export interface BackendSubscription {
  id: number;
  merchant_name: string;
  current_amount: string;
  billing_cycle: "WEEKLY" | "MONTHLY" | "YEARLY";
  status: "ACTIVE" | "PAUSED" | "CANCELLED";
  created_at: string;
}

export async function fetchSubscriptions(): Promise<BackendSubscription[]> {
  const res = await authFetch("/api/subscriptions/");
  if (!res.ok) throw new ApiError(res.status, "Could not load subscriptions.");
  const data: Paginated<BackendSubscription> | BackendSubscription[] = await res.json();
  return Array.isArray(data) ? data : data.results;
}

export async function verifyClaim(id: number, situation = ""): Promise<void> {
  const res = await authFetch(`/api/claims/${id}/verify/`, {
    method: "POST",
    body: JSON.stringify({ situation }),
  });
  if (!res.ok) throw new ApiError(res.status, "Verify failed.");
}

/** Ask the backend to scan this user's charges for price hikes (async). */
export async function detectClaims(): Promise<void> {
  const res = await authFetch("/api/claims/detect/", { method: "POST" });
  if (!res.ok) throw new ApiError(res.status, "Scan failed.");
}

/** Pull + extract the user's bank statement, then detect + verify (async). */
export async function syncBank(): Promise<void> {
  const res = await authFetch("/api/connectors/bank/sync/", { method: "POST" });
  if (!res.ok) throw new ApiError(res.status, "Bank sync failed.");
}

/* ── Mailbox (from EmailSerializer) ───────────────────────────────────── */
export interface BackendNotification {
  id: number;
  title: string;
  body: string;
  kind: "hike" | "duplicate" | "pending" | "approved" | "rejected" | "cancelled" | "info";
  claim: number | null;
  is_read: boolean;
  created_at: string;
}

export async function fetchNotifications(): Promise<BackendNotification[]> {
  const res = await authFetch("/api/notifications/");
  if (!res.ok) throw new ApiError(res.status, "Could not load your notifications.");
  const data: Paginated<BackendNotification> | BackendNotification[] = await res.json();
  return Array.isArray(data) ? data : data.results;
}

export async function markNotifRead(id: number): Promise<void> {
  await authFetch(`/api/notifications/${id}/read/`, { method: "POST" });
}

export async function markAllNotifsRead(): Promise<void> {
  await authFetch("/api/notifications/read_all/", { method: "POST" });
}

/* ── Connections (linked data sources: bank, email) ───────────────────── */
export interface BackendConnection {
  id: number;
  provider: "bank" | "email";
  label: string;
  connected: boolean;
  last_synced_at: string | null;
  created_at: string;
}

export async function fetchConnections(): Promise<BackendConnection[]> {
  const res = await authFetch("/api/connections/");
  if (!res.ok) throw new ApiError(res.status, "Could not load your connections.");
  const data: Paginated<BackendConnection> | BackendConnection[] = await res.json();
  return Array.isArray(data) ? data : data.results;
}

export async function setConnection(id: number, connected: boolean): Promise<void> {
  const path = connected ? "connect" : "disconnect";
  await authFetch(`/api/connections/${id}/${path}/`, { method: "POST" });
}
