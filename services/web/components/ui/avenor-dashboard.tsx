"use client";
/**
 * Avenor — dashboard.
 *
 * Built on the Corbel sales-dashboard design system by Code and Chill
 * (https://codeandchill.store/templates/corbel), re-themed and re-contented
 * for Avenor: subscriptions watched, price-hike / refund detection, and the
 * human-in-the-loop claim flow (Detected -> Policy checked -> Pending approval
 * -> Submitted -> Resolved) that mirrors the Django backend.
 *
 * The shared visual system + chart engines are Corbel's; the domain (claims,
 * merchants, policy citations, Approve/Reject) is Avenor's.
 */

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import {
  AnimatePresence,
  MotionConfig,
  animate,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useTransform,
} from "motion/react";
import {
  ArrowRight,
  ArrowUp,
  Ban,
  Bell,
  Check,
  Clock,
  Download,
  Info,
  Landmark,
  LayoutGrid,
  Loader2,
  LogOut,
  Mail,
  Moon,
  Radar,
  ReceiptText,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Wallet,
  Sun,
  TriangleAlert,
  X,
  type LucideIcon,
} from "lucide-react";

export type AvenorPalette = "mono" | "pastel" | "ocean" | "sage";
export type AvenorTheme = "light" | "dark";

import type { BackendClaim } from "@/lib/api";

export interface AvenorDashboardProps {
  brandName?: string;
  userName?: string;
  palette?: AvenorPalette;
  theme?: AvenorTheme;
  className?: string;
  /** Live claims from the backend. When omitted, the built-in demo seed is used. */
  claims?: Claim[];
  /** Handlers for the HITL gate. When provided (live mode), they replace the
   *  built-in simulation and should hit the Django endpoints + refetch. */
  onApprove?: (id: string) => void;
  onReject?: (id: string) => void;
  onCancel?: (id: string) => void;
  onAdvance?: (id: string) => void;
  onLogout?: () => void;
  /** Kick a backend scan for new price-hike claims (adds a "Scan now" button). */
  onScan?: () => void;
  /** Live subscriptions from the backend. When omitted, a demo seed is used. */
  subscriptions?: Sub[];
  /** Avenor's notifications (the bell). When provided, the bell shows real ones. */
  notifications?: Notif[];
  onMarkNotifRead?: (id: number) => void;
  onMarkAllNotifsRead?: () => void;
  /** Linked data sources for the Settings page. */
  connections?: Conn[];
  onToggleConnection?: (id: number, connected: boolean) => void;
}

const EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];
const IN_OUT: [number, number, number, number] = [0.65, 0, 0.35, 1];
const BACK: [number, number, number, number] = [0.22, 1, 0.36, 1];

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const money2 = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const moneyK = (n: number) => `$${(n / 1000).toFixed(1)}k`;
const num = (n: number) => Math.round(n).toLocaleString("en-US");
const pct = (n: number, d = 0) => `${(n * 100).toFixed(d)}%`;
const initialsOf = (name: string) =>
  name.replace(/&/g, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join("");
function relTime(min: number) {
  if (min < 1) return "just now";
  if (min < 60) return `${Math.round(min)} min ago`;
  if (min < 1440) return `${Math.round(min / 60)} h ago`;
  const d = Math.round(min / 1440);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

/* ── scope: all money / from subscriptions / from refunds ─────────────── */
type Scope = "all" | "online" | "store";
const SCOPES: { id: Scope; label: string }[] = [
  { id: "all", label: "Everything" },
  { id: "online", label: "Subscriptions" },
  { id: "store", label: "Refunds" },
];
const YEAR = 2026;
const MONTH = 9;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/* monthly money recovered ($k), by source */
const REV: Record<"online" | "store", Record<"cur" | "prev", number[]>> = {
  online: {
    cur: [1.1, 1.3, 1.7, 1.4, 1.9, 2.5, 2.2, 2.0, 2.4, 2.6, 2.8, 3.1],
    prev: [0.8, 1.0, 1.2, 1.2, 1.4, 1.9, 1.6, 1.5, 1.8, 1.9, 2.1, 2.7],
  },
  store: {
    cur: [0.8, 0.8, 0.9, 1.0, 1.0, 1.3, 1.3, 1.2, 1.3, 1.3, 1.5, 1.9],
    prev: [0.7, 0.7, 0.9, 0.8, 1.0, 1.1, 1.1, 1.0, 1.1, 1.2, 1.4, 1.7],
  },
};
function revenue(scope: Scope, year: "cur" | "prev"): number[] {
  if (scope !== "all") return REV[scope][year].slice();
  return REV.online[year].map((v, i) => +(v + (REV.store[year][i] ?? 0)).toFixed(1));
}
function axisMax(s: Scope) {
  const top = Math.max(...revenue(s, "cur"), ...revenue(s, "prev")) * 1.08;
  const step = [1, 2, 3, 4, 5].find((st) => st * 4 >= top) ?? 5;
  return step * 4;
}
/* avg refund per claim, used to turn money into a claim count in the tooltip */
const AOV: Record<Scope, number> = { all: 82, online: 71, store: 104 };
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAYPARTS = ["12 AM – 8 AM", "8 AM – 12 PM", "12 PM – 4 PM", "4 PM – 12 AM"];
const DAYPART_SHORT = ["12–8a", "8a–12p", "12–4p", "4p–12a"];
/* detections by day-part and weekday */
const HEAT: Record<"online" | "store", number[][]> = {
  online: [
    [18, 16, 17, 19, 21, 26, 24],
    [52, 48, 56, 51, 47, 69, 74],
    [61, 59, 64, 72, 66, 88, 91],
    [89, 82, 96, 91, 77, 64, 83],
  ],
  store: [
    [6, 5, 6, 6, 8, 19, 15],
    [9, 9, 10, 11, 13, 26, 22],
    [14, 13, 15, 16, 19, 30, 26],
    [7, 6, 8, 8, 12, 15, 9],
  ],
};
const heat = (s: Scope) => (s !== "all" ? HEAT[s] : HEAT.online.map((r, i) => r.map((v, j) => v + (HEAT.store[i]?.[j] ?? 0))));
interface Split { label: string; value: number }
function detectionSplit(s: Scope): { total: number; delta: number; label: string; parts: Split[] } {
  if (s === "store")
    return { total: 164, delta: 0.071, label: "Refund detections", parts: [{ label: "Service failures", value: 92 }, { label: "Duplicate charges", value: 48 }, { label: "Billing errors", value: 24 }] };
  if (s === "online")
    return { total: 612, delta: 0.142, label: "Subscription alerts", parts: [{ label: "Silent price hikes", value: 318 }, { label: "Forgotten trials", value: 214 }, { label: "Unused for 60+ days", value: 80 }] };
  return { total: 776, delta: 0.118, label: "Detections this month", parts: [{ label: "Price hikes", value: 318 }, { label: "Forgotten trials", value: 214 }, { label: "Refundable charges", value: 164 }, { label: "Unused", value: 80 }] };
}
const KPI: Record<Scope, { saved: number; savedD: number; recovered: number; recoveredD: number; subs: number; subsD: number; success: number; successD: number; score: number; scoreD: number; note: [string, string] }> = {
  all: { saved: 48320, savedD: 0.142, recovered: 12840, recoveredD: 0.21, subs: 38, subsD: 0.064, success: 0.86, successD: 0.03, score: 86, scoreD: 3, note: ["Ahead of plan", "Avenor caught 3 silent price hikes this month and recovered two refunds while you slept."] },
  online: { saved: 31140, savedD: 0.186, recovered: 7600, recoveredD: 0.18, subs: 38, subsD: 0.064, success: 0.91, successD: 0.06, score: 91, scoreD: 6, note: ["Subscriptions well guarded", "Two trials were about to auto-renew — both cancelled in time."] },
  store: { saved: 17180, savedD: 0.071, recovered: 5240, recoveredD: 0.09, subs: 12, subsD: 0.022, success: 0.74, successD: -0.02, score: 74, scoreD: -2, note: ["A few refunds pending", "Three merchants are slow to respond. Avenor is following up automatically."] },
};
const SUBS_TARGET: Record<Scope, number> = { all: 50, online: 50, store: 20 };
const EQ: Record<Scope, number[]> = {
  all: [0.42, 0.55, 0.5, 0.68, 0.61, 0.74, 0.58, 0.82, 0.7, 0.9],
  online: [0.35, 0.48, 0.44, 0.6, 0.56, 0.66, 0.5, 0.7, 0.62, 0.78],
  store: [0.6, 0.72, 0.66, 0.8, 0.7, 0.88, 0.76, 0.9, 0.84, 1],
};
const fillY = (v: number, max: number) => (1 - Math.min(1, v / max)) * 100;

/* =========================================================================
   Claims — Avenor's domain, shaped like the Django state machine.
   ========================================================================= */
type ClaimType = "PRICE_HIKE" | "REFUND" | "DUPLICATE" | "CANCELLATION";
type ClaimStatus = "DETECTED" | "POLICY_CHECKED" | "PENDING_APPROVAL" | "SUBMITTED" | "RESOLVED" | "REJECTED";
/* the happy path, in order — drives the stepper in the claim sheet */
const FLOW: ClaimStatus[] = ["DETECTED", "POLICY_CHECKED", "PENDING_APPROVAL", "SUBMITTED", "RESOLVED"];
const STATUS_LABEL: Record<ClaimStatus, string> = {
  DETECTED: "Detected", POLICY_CHECKED: "Policy checked", PENDING_APPROVAL: "Pending approval",
  SUBMITTED: "Submitted", RESOLVED: "Resolved", REJECTED: "Rejected",
};
const STATUS_DOT: Record<ClaimStatus, string> = {
  DETECTED: "var(--cb-faint)", POLICY_CHECKED: "var(--cb-sea)", PENDING_APPROVAL: "var(--cb-warn)",
  SUBMITTED: "var(--cb-primary)", RESOLVED: "var(--cb-up)", REJECTED: "var(--cb-down)",
};
const TYPE_LABEL: Record<ClaimType, string> = {
  PRICE_HIKE: "Price hike", REFUND: "Refund", DUPLICATE: "Duplicate charge", CANCELLATION: "Cancellation",
};
/* a claim is "open" (needs attention) until it reaches a terminal state */
const isOpen = (c: Claim) => c.status === "DETECTED" || c.status === "POLICY_CHECKED" || c.status === "PENDING_APPROVAL";

interface ClaimEvent { status: ClaimStatus; ago: number; by: string }
export interface Claim {
  id: string; backendId?: number; merchant: string; type: ClaimType; hue: number; amount: number;
  status: ClaimStatus; detected: number; citation: string; detail: string; history: ClaimEvent[];
  createdAt?: string; resolvedAt?: string | null;
}
const ACTORS: Record<ClaimStatus, string> = {
  DETECTED: "Detector agent", POLICY_CHECKED: "Policy verifier", PENDING_APPROVAL: "Avenor",
  SUBMITTED: "You", RESOLVED: "Merchant", REJECTED: "Policy verifier",
};
function seedClaim(id: string, merchant: string, type: ClaimType, hue: number, amount: number, detected: number, status: ClaimStatus, citation: string, detail: string): Claim {
  const path: ClaimStatus[] = status === "REJECTED" ? ["DETECTED", "POLICY_CHECKED", "REJECTED"] : FLOW.slice(0, FLOW.indexOf(status) + 1);
  const history: ClaimEvent[] = path.map((s, i) => ({
    status: s,
    ago: Math.max(1, detected - i * (detected / (path.length + 0.4))),
    by: ACTORS[s],
  }));
  return { id, merchant, type, hue, amount, status, detected, citation, detail, history };
}
const SEED_CLAIMS: Claim[] = [
  seedClaim("CLM-3012", "Netflix", "PRICE_HIKE", 358, 36, 35, "PENDING_APPROVAL",
    "Netflix may change plans and prices; members are notified at least 30 days before a price change takes effect.",
    "Standard plan rose from $15.49 to $18.49 (+$3.00/mo). Notice was not received 30 days prior."),
  seedClaim("CLM-3011", "IndiGo", "REFUND", 210, 60, 100, "PENDING_APPROVAL",
    "Flights delayed by more than 3 hours are eligible for a refund of up to 5000 rupees.",
    "Flight 6E-237 was delayed 3h 40m. Eligible for compensation under the delay clause."),
  seedClaim("CLM-3010", "Spotify", "CANCELLATION", 141, 10, 190, "DETECTED",
    "",
    "Premium unused for 68 days. Candidate for cancellation before the next renewal on the 14th."),
  seedClaim("CLM-3009", "Adobe", "PRICE_HIKE", 25, 48, 300, "POLICY_CHECKED",
    "Creative Cloud subscription fees may be adjusted; continued use after notice constitutes acceptance.",
    "Creative Cloud rose $4/mo. Checking whether 30-day notice was served."),
  seedClaim("CLM-3008", "Amazon Prime", "DUPLICATE", 150, 15, 420, "SUBMITTED",
    "Duplicate charges made in error are refunded to the original payment method within 5–7 business days.",
    "Charged twice for the annual plan on Mar 3. Duplicate submitted to Amazon."),
  seedClaim("CLM-3007", "Audible", "CANCELLATION", 200, 15, 560, "RESOLVED",
    "Unused credits are not refundable, but a membership may be cancelled at any time.",
    "Membership cancelled before renewal. $14.95/mo saved going forward."),
  seedClaim("CLM-3006", "Disney+", "PRICE_HIKE", 300, 24, 700, "RESOLVED",
    "Subscribers are notified of price changes by email before the new rate applies.",
    "Price hike reversed for one cycle after dispute. $2/mo credited."),
  seedClaim("CLM-3005", "NordVPN", "REFUND", 160, 60, 900, "SUBMITTED",
    "A 30-day money-back guarantee applies to all plans, no questions asked.",
    "Cancelled on day 12. Full refund requested under the money-back guarantee."),
  seedClaim("CLM-3004", "The Times", "PRICE_HIKE", 209, 18, 1150, "REJECTED",
    "Introductory rates automatically move to the standard rate after the promotional period.",
    "Rate increase was disclosed in the intro terms — not eligible for a claim."),
  seedClaim("CLM-3003", "Dropbox", "CANCELLATION", 45, 120, 1500, "RESOLVED",
    "Plans can be downgraded or cancelled at any time from account settings.",
    "Plus plan unused for 90 days. Cancelled; $11.99/mo saved."),
  seedClaim("CLM-3002", "YouTube Premium", "DUPLICATE", 10, 14, 1900, "RESOLVED",
    "Accidental duplicate charges are reversed once verified against the billing record.",
    "Billed on two accounts for the same household. One charge refunded."),
  seedClaim("CLM-3001", "Peloton", "CANCELLATION", 190, 44, 2400, "RESOLVED",
    "The All-Access Membership can be paused or cancelled; billing stops at the end of the cycle.",
    "Membership unused since January. Cancelled before the next bill."),
];
const avgRefund = (cs: Claim[]) => cs.reduce((s, c) => s + c.amount, 0) / Math.max(1, cs.length);

/* Map a backend claim (from the Django API) into the shape this UI renders.
   The backend doesn't store an event history or a prose description, so we
   synthesise them from the status + timestamps — enough for a faithful view. */
const hueFor = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360; return h; };
const DETAIL_FOR: Record<ClaimType, string> = {
  PRICE_HIKE: "A silent price increase was detected on this subscription.",
  REFUND: "A charge here looks refundable under the merchant's policy.",
  DUPLICATE: "This account was charged more than once for the same item.",
  CANCELLATION: "This subscription looks unused and is a candidate to cancel.",
};
export function claimFromBackend(b: BackendClaim): Claim {
  const amount = Math.round(parseFloat(b.estimated_refund) || 0);
  const detected = Math.max(1, Math.round((Date.now() - new Date(b.created_at).getTime()) / 60000));
  const path: ClaimStatus[] = b.status === "REJECTED" ? ["DETECTED", "POLICY_CHECKED", "REJECTED"] : FLOW.slice(0, FLOW.indexOf(b.status) + 1);
  const resolvedAgo = b.resolved_at ? Math.max(0, Math.round((Date.now() - new Date(b.resolved_at).getTime()) / 60000)) : 0;
  const history: ClaimEvent[] = path.map((s, i) => ({
    status: s,
    ago: i === path.length - 1 ? resolvedAgo : Math.max(resolvedAgo, detected - i * (detected / (path.length + 0.4))),
    by: ACTORS[s],
  }));
  let detail = DETAIL_FOR[b.claim_type];
  if (b.status === "RESOLVED" && b.merchant_reference) detail += ` Filed and accepted — reference ${b.merchant_reference}.`;
  return {
    id: `CLM-${String(b.id).padStart(4, "0")}`, backendId: b.id, merchant: b.merchant_name,
    type: b.claim_type, hue: hueFor(b.merchant_name), amount, status: b.status,
    detected, citation: b.policy_citation, detail, history,
    createdAt: b.created_at, resolvedAt: b.resolved_at,
  };
}

/* ── Subscriptions ────────────────────────────────────────────────────── */
type SubCycle = "WEEKLY" | "MONTHLY" | "YEARLY";
type SubStatus = "ACTIVE" | "PAUSED" | "CANCELLED";
export interface Sub { id: string; merchant: string; hue: number; amount: number; cycle: SubCycle; status: SubStatus }
const CYCLE_LABEL: Record<SubCycle, string> = { WEEKLY: "/ week", MONTHLY: "/ month", YEARLY: "/ year" };
const SUB_STATUS_LABEL: Record<SubStatus, string> = { ACTIVE: "Watching", PAUSED: "Paused", CANCELLED: "Cancelled" };
const SUB_STATUS_DOT: Record<SubStatus, string> = { ACTIVE: "var(--cb-up)", PAUSED: "var(--cb-warn)", CANCELLED: "var(--cb-faint)" };
export function subFromBackend(b: { id: number; merchant_name: string; current_amount: string; billing_cycle: SubCycle; status: SubStatus }): Sub {
  return { id: `SUB-${b.id}`, merchant: b.merchant_name, hue: hueFor(b.merchant_name), amount: parseFloat(b.current_amount) || 0, cycle: b.billing_cycle, status: b.status };
}
const SEED_SUBS: Sub[] = [
  { id: "s1", merchant: "Netflix", hue: hueFor("Netflix"), amount: 18.49, cycle: "MONTHLY", status: "ACTIVE" },
  { id: "s2", merchant: "Spotify", hue: hueFor("Spotify"), amount: 11.99, cycle: "MONTHLY", status: "ACTIVE" },
  { id: "s3", merchant: "Adobe", hue: hueFor("Adobe"), amount: 59.99, cycle: "MONTHLY", status: "ACTIVE" },
  { id: "s4", merchant: "Amazon Prime", hue: hueFor("Amazon Prime"), amount: 139, cycle: "YEARLY", status: "ACTIVE" },
  { id: "s5", merchant: "Disney+", hue: hueFor("Disney+"), amount: 13.99, cycle: "MONTHLY", status: "ACTIVE" },
  { id: "s6", merchant: "NordVPN", hue: hueFor("NordVPN"), amount: 4.99, cycle: "MONTHLY", status: "PAUSED" },
  { id: "s7", merchant: "Audible", hue: hueFor("Audible"), amount: 14.95, cycle: "MONTHLY", status: "CANCELLED" },
];
const monthly = (s: Sub) => s.cycle === "YEARLY" ? s.amount / 12 : s.cycle === "WEEKLY" ? s.amount * 4.33 : s.amount;

/* ── Notifications (the bell) ─────────────────────────────────────────── */
export type NotifKind = "hike" | "duplicate" | "pending" | "approved" | "rejected" | "cancelled" | "info";
export interface Notif {
  id: number; title: string; body: string; kind: NotifKind; read: boolean; at: string;
}
export function notifFromBackend(b: { id: number; title: string; body: string; kind: NotifKind; is_read: boolean; created_at: string }): Notif {
  return { id: b.id, title: b.title, body: b.body, kind: b.kind, read: b.is_read, at: b.created_at };
}
const NOTIF_ICON: Record<NotifKind, LucideIcon> = {
  hike: TriangleAlert, duplicate: ReceiptText, pending: ShieldCheck,
  approved: Check, rejected: X, cancelled: Ban, info: Info,
};
const NOTIF_TONE: Record<NotifKind, string> = {
  hike: "var(--cb-warn)", duplicate: "var(--cb-warn)", pending: "var(--cb-primary)",
  approved: "var(--cb-up)", rejected: "var(--cb-down)", cancelled: "var(--cb-faint)", info: "var(--cb-faint)",
};

/* ── Connections (linked data sources) ────────────────────────────────── */
export type ConnProvider = "bank" | "email";
export interface Conn {
  id: number; provider: ConnProvider; label: string; connected: boolean; lastSyncedAt: string | null;
}
export function connFromBackend(b: { id: number; provider: ConnProvider; label: string; connected: boolean; last_synced_at: string | null }): Conn {
  return { id: b.id, provider: b.provider, label: b.label, connected: b.connected, lastSyncedAt: b.last_synced_at };
}

/* Live KPI figures computed straight from the claims (+ watched-sub count).
   Scope maps: Subscriptions = price-hike/cancellation, Refunds = refund/duplicate. */
interface LiveKpi { saved: number; recovered: number; subs: number; success: number; score: number; captions: [string, string, string, string]; note: [string, string] }
function liveKpis(claims: Claim[], subsCount: number, scope: Scope): LiveKpi {
  const inScope = claims.filter((c) =>
    scope === "all" ? true :
    scope === "online" ? (c.type === "PRICE_HIKE" || c.type === "CANCELLATION") :
    (c.type === "REFUND" || c.type === "DUPLICATE"));
  const resolved = inScope.filter((c) => c.status === "RESOLVED");
  const rejected = inScope.filter((c) => c.status === "REJECTED");
  const pending = inScope.filter((c) => c.status === "PENDING_APPROVAL");
  const refundsResolved = resolved.filter((c) => c.type === "REFUND" || c.type === "DUPLICATE");
  const decided = resolved.length + rejected.length;
  const saved = resolved.reduce((s, c) => s + c.amount, 0);
  const recovered = refundsResolved.reduce((s, c) => s + c.amount, 0);
  const success = decided ? resolved.length / decided : 0;
  const score = Math.round(success * 100);
  return {
    saved, recovered, subs: subsCount, success, score,
    captions: [
      `${resolved.length} claim${resolved.length === 1 ? "" : "s"} resolved`,
      recovered > 0 ? `across ${refundsResolved.length} refund${refundsResolved.length === 1 ? "" : "s"}` : "no refunds yet",
      "being watched",
      decided ? `${resolved.length} approved · ${rejected.length} rejected` : "no decisions yet",
    ],
    note: pending.length
      ? ["Needs your attention", `${pending.length} claim${pending.length === 1 ? "" : "s"} ${pending.length === 1 ? "is" : "are"} waiting for your approval. Open the claims tab to review.`]
      : ["All caught up", "Nothing is waiting on you. Avenor keeps watching and will surface the next claim here."],
  };
}

interface Member { initials: string; name: string; hue: number }

const STYLE = `
.cb{
  --cb-bg:#e6ecef;--cb-mesh-a:#bcd9f2;--cb-mesh-b:#bfe6d6;--cb-mesh-c:#f6cfc7;
  --cb-glass:rgba(255,255,255,.5);--cb-glass-2:rgba(255,255,255,.66);--cb-glass-3:rgba(255,255,255,.86);--cb-rim:rgba(255,255,255,.82);
  --cb-float:#fbfcfd;--cb-surface:#fbfcfd;--cb-surface-2:rgba(255,255,255,.55);
  --cb-well:rgba(20,32,42,.06);--cb-line:rgba(20,32,42,.09);--cb-line-2:rgba(20,32,42,.16);
  --cb-shadow:0 1px 0 rgba(255,255,255,.7) inset,0 24px 48px -30px rgba(28,60,82,.3);
  --cb-shadow-lift:0 1px 2px rgba(20,32,42,.05),0 14px 30px -16px rgba(28,60,82,.3);
  --cb-shadow-pop:0 24px 60px -18px rgba(20,40,56,.34),0 2px 6px rgba(20,40,56,.08);
  --cb-text:#14202a;--cb-muted:#4c5a65;--cb-faint:#5f6d78;
  --cb-primary:#2a6f9a;--cb-primary-2:#8ec3ea;--cb-primary-ink:#1d5578;--cb-primary-soft:#d6e8f5;
  --cb-pill:#14202a;--cb-on-pill:#f3f7f8;--cb-dock:#14202a;--cb-on-dock:#f3f7f8;
  --cb-sky:#a9d2f1;--cb-mint:#a7e1ca;--cb-coral:#f6b4a3;--cb-lemon:#f1e08f;
  --cb-ocean:#1f4d6a;--cb-oc-1:#a9d2f1;--cb-oc-2:#a7e1ca;--cb-oc-3:#f1e08f;--cb-sat:1;
  --cb-c1:#2a6f9a;--cb-c2:#8ec3ea;--cb-c3:#2f9a7e;--cb-c4:#df7659;--cb-c5:#cf9426;
  --cb-hatch:rgba(42,111,154,.22);--cb-hatch-bg:rgba(42,111,154,.05);
  --cb-heat-0:#e3ebef;--cb-heat-1:#cbe1f0;--cb-heat-2:#98c5e5;--cb-heat-3:#5a9bc8;--cb-heat-4:#2a6f9a;
  --cb-up:#22735c;--cb-up-soft:#d5eee4;--cb-down:#b1412a;--cb-down-soft:#f8e1da;
  --cb-warn:#85580a;--cb-warn-soft:#f5ead2;--cb-sea:#1b6e78;--cb-sea-soft:#d3ecee;
  --background:var(--cb-bg);--foreground:var(--cb-text);--muted-foreground:var(--cb-muted);--border:var(--cb-line);--card:var(--cb-float);
  color-scheme:light;color:var(--cb-text);background:var(--cb-bg);
  font-family:'Urbanist','Avenir Next','Avenir','Segoe UI Variable Display','Segoe UI','Helvetica Neue',ui-sans-serif,system-ui,-apple-system,sans-serif;
  font-size:14px;font-weight:500;line-height:1.45;font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased;
}
.cb[data-theme="dark"]{
  --cb-bg:#0c1216;--cb-mesh-a:rgba(70,140,200,.32);--cb-mesh-b:rgba(46,160,128,.24);--cb-mesh-c:rgba(230,120,95,.15);
  --cb-glass:rgba(255,255,255,.05);--cb-glass-2:rgba(255,255,255,.085);--cb-glass-3:#1d272e;--cb-rim:rgba(255,255,255,.075);
  --cb-float:#1a242b;--cb-surface:#172129;--cb-surface-2:rgba(255,255,255,.06);
  --cb-well:rgba(255,255,255,.065);--cb-line:rgba(255,255,255,.085);--cb-line-2:rgba(255,255,255,.16);
  --cb-shadow:0 1px 0 rgba(255,255,255,.05) inset,0 24px 48px -30px rgba(0,0,0,.7);
  --cb-shadow-lift:0 1px 2px rgba(0,0,0,.3),0 14px 32px -16px rgba(0,0,0,.75);
  --cb-shadow-pop:0 24px 60px -18px rgba(0,0,0,.7),0 0 0 1px rgba(255,255,255,.08);
  --cb-text:#e8eef1;--cb-muted:#a7b3bb;--cb-faint:#8d9aa3;
  --cb-primary:#79b6e3;--cb-primary-2:#a9d2f1;--cb-primary-ink:#a9d2f1;--cb-primary-soft:rgba(121,182,227,.15);
  --cb-pill:#e8eef1;--cb-on-pill:#0f171c;--cb-dock:rgba(255,255,255,.08);--cb-on-dock:#e8eef1;--cb-ocean:#24597a;
  --cb-c1:#79b6e3;--cb-c2:#b8daf3;--cb-c3:#5fcaa8;--cb-c4:#f09a82;--cb-c5:#e7b552;
  --cb-hatch:rgba(140,195,235,.26);--cb-hatch-bg:rgba(140,195,235,.06);
  --cb-heat-0:#172128;--cb-heat-1:#1d3a50;--cb-heat-2:#27597b;--cb-heat-3:#3e83b4;--cb-heat-4:#8ec3ea;
  --cb-up:#6fd3b0;--cb-up-soft:rgba(111,211,176,.13);--cb-down:#f2937c;--cb-down-soft:rgba(242,147,124,.13);
  --cb-warn:#e8bd62;--cb-warn-soft:rgba(232,189,98,.13);--cb-sea:#6ccbd3;--cb-sea-soft:rgba(108,203,211,.13);
  color-scheme:dark;
}
.cb[data-palette="ocean"]{
  --cb-bg:#e4ebf0;--cb-mesh-a:#b4d3ef;--cb-mesh-b:#b6e2e6;--cb-mesh-c:#cfe0f3;
  --cb-primary:#1f6aa6;--cb-primary-2:#8ec6ef;--cb-primary-ink:#164f7e;--cb-primary-soft:#d2e6f6;
  --cb-sky:#9fcbef;--cb-mint:#9fdce0;--cb-lemon:#cfe3f5;--cb-coral:#8fc6d6;
  --cb-ocean:#163f5f;--cb-oc-1:#9fcbef;--cb-oc-2:#9fdce0;--cb-oc-3:#ffffff;
  --cb-c1:#1f6aa6;--cb-c2:#8ec6ef;--cb-c3:#2f9a8e;--cb-c4:#5fa7d6;--cb-c5:#3f86c0;
  --cb-heat-0:#e3ebf1;--cb-heat-1:#c6def0;--cb-heat-2:#8fc0e8;--cb-heat-3:#4d8fc5;--cb-heat-4:#1f6aa6;
}
.cb[data-palette="ocean"][data-theme="dark"]{
  --cb-bg:#0a1118;--cb-mesh-a:rgba(60,130,200,.34);--cb-mesh-b:rgba(40,160,170,.24);--cb-mesh-c:rgba(90,140,210,.16);
  --cb-ocean:#1e4c70;
}
@layer components{
.cb *,.cb *::before,.cb *::after{box-sizing:border-box}
.cb button{cursor:pointer}
.cb :focus-visible{outline:2px solid var(--cb-text);outline-offset:2px}
.cb ::selection{background:var(--cb-sky);color:#14202a}
.cb-muted{color:var(--cb-muted)}.cb-faint{color:var(--cb-faint)}
.cb-pane{position:relative;min-width:0;border-radius:22px;background:var(--cb-glass);box-shadow:inset 0 0 0 1px var(--cb-rim),var(--cb-shadow)}
.cb-float{background:var(--cb-float);box-shadow:var(--cb-shadow-pop),inset 0 0 0 1px var(--cb-line)}
.cb-well{background:var(--cb-well)}
.cb-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;height:40px;padding:0 16px;border-radius:999px;background:var(--cb-glass-2);box-shadow:inset 0 0 0 1px var(--cb-line-2);font-weight:600;font-size:13.5px;white-space:nowrap;transition:background-color .2s,color .2s}
.cb-btn:hover{background:var(--cb-glass-3)}
.cb-btn-ink{background:var(--cb-pill);color:var(--cb-on-pill);box-shadow:none}
.cb-btn-ink:hover{background:color-mix(in srgb,var(--cb-pill) 84%,var(--cb-primary))}
.cb-btn-ghost{background:transparent;box-shadow:none;color:var(--cb-muted)}
.cb-btn-ghost:hover{background:var(--cb-well);color:var(--cb-text)}
.cb-btn-up{background:var(--cb-up);color:#fff;box-shadow:none}
.cb-btn-up:hover{filter:brightness(1.05)}
.cb-btn-sm{height:34px;padding:0 13px;font-size:12.5px}
.cb-input{width:100%;height:40px;padding:0 14px;border:0;border-radius:14px;background:var(--cb-glass-2);box-shadow:inset 0 0 0 1px var(--cb-line-2);color:var(--cb-text);font:inherit;transition:box-shadow .2s}
.cb-input::placeholder{color:var(--cb-faint)}
.cb-input:focus{outline:none;box-shadow:inset 0 0 0 1.5px var(--cb-text)}
.cb-av{display:inline-grid;place-items:center;flex:none;border-radius:50%;font-weight:700;letter-spacing:.02em;
  background:hsl(var(--h) calc(62% * var(--cb-sat)) 88%);color:hsl(var(--h) calc(45% * var(--cb-sat)) 24%)}
.cb[data-theme="dark"] .cb-av{background:hsl(var(--h) calc(32% * var(--cb-sat)) 28%);color:hsl(var(--h) calc(80% * var(--cb-sat)) 88%)}
.cb-thumb{display:inline-grid;place-items:center;flex:none;font-weight:700;
  background:hsl(var(--h) calc(52% * var(--cb-sat)) 85%);color:hsl(var(--h) calc(42% * var(--cb-sat)) 24%)}
.cb[data-theme="dark"] .cb-thumb{background:hsl(var(--h) calc(30% * var(--cb-sat)) 28%);color:hsl(var(--h) calc(75% * var(--cb-sat)) 88%)}
.cb-delta{display:inline-flex;align-items:center;gap:2px;height:20px;padding:0 7px 0 5px;border-radius:999px;background:var(--cb-up-soft);color:var(--cb-up);font-size:11px;font-weight:700}
.cb-delta.is-down{background:var(--cb-down-soft);color:var(--cb-down)}
.cb-delta.is-down svg{transform:rotate(180deg)}
.cb-tile{
  --cb-text:#14202a;--cb-muted:rgba(20,32,42,.76);--cb-faint:rgba(20,32,42,.7);
  --cb-well:rgba(20,32,42,.08);--cb-line:rgba(20,32,42,.12);--cb-line-2:rgba(20,32,42,.2);
  --cb-surface:rgba(255,255,255,.7);--cb-up:#1b5e4a;--cb-up-soft:rgba(255,255,255,.55);--cb-down:#8f3220;--cb-down-soft:rgba(255,255,255,.55);
  --cb-primary:#14202a;--cb-primary-ink:#14202a;--cb-c1:#14202a;--cb-c2:rgba(20,32,42,.32);--cb-c3:#14202a;--cb-rim:rgba(255,255,255,.4);
  color:var(--cb-text);border-radius:22px;
}
.cb-sky{background:var(--cb-sky)}.cb-mint{background:var(--cb-mint)}.cb-lemon{background:var(--cb-lemon)}.cb-coral{background:var(--cb-coral)}
.cb-ocean{
  --cb-text:#f3f7f8;--cb-muted:rgba(243,247,248,.78);--cb-faint:rgba(243,247,248,.7);
  --cb-well:rgba(255,255,255,.12);--cb-line:rgba(255,255,255,.14);--cb-line-2:rgba(255,255,255,.24);
  --cb-surface:var(--cb-ocean);--cb-up:#8fe3c4;--cb-up-soft:rgba(143,227,196,.16);--cb-down:#ffb3a1;--cb-down-soft:rgba(255,179,161,.16);
  --cb-primary:#f3f7f8;--cb-primary-ink:#f3f7f8;--cb-c1:var(--cb-oc-1);--cb-c2:var(--cb-oc-2);--cb-c4:var(--cb-oc-3);--cb-rim:rgba(255,255,255,.1);
  color:var(--cb-text);background:var(--cb-ocean);border-radius:22px;
}
.cb-hatch{background:repeating-linear-gradient(-45deg,var(--cb-hatch) 0 2px,transparent 2px 7px),var(--cb-hatch-bg)}
.cb-hatch-fc{border:1.5px dashed color-mix(in srgb,var(--cb-primary) 50%,transparent);background:repeating-linear-gradient(-45deg,color-mix(in srgb,var(--cb-hatch) 55%,transparent) 0 2px,transparent 2px 7px)}
.cb-lens{background:linear-gradient(180deg,var(--cb-primary-2),var(--cb-primary) 40%,var(--cb-primary-ink));box-shadow:inset 0 1px 0 rgba(255,255,255,.35)}
.cb-lens.is-fc{background:repeating-linear-gradient(-45deg,rgba(255,255,255,.28) 0 2px,transparent 2px 7px),linear-gradient(180deg,var(--cb-primary-2),var(--cb-primary))}
.cb-tip{background:var(--cb-pill);color:var(--cb-on-pill);box-shadow:var(--cb-shadow-pop)}
.cb-tip .is-up{color:#5ee6b4}.cb-tip .is-down{color:#ff9ea2}
.cb[data-theme="dark"] .cb-tip .is-up{color:#08775a}.cb[data-theme="dark"] .cb-tip .is-down{color:#c22d34}
.cb-mesh i{position:absolute;border-radius:50%;filter:blur(60px);opacity:.95}
.cb-mesh i:nth-child(1){width:62vmax;height:62vmax;left:-18vmax;top:-24vmax;background:radial-gradient(closest-side,var(--cb-mesh-a),transparent);animation:cb-drift-a 26s ease-in-out infinite alternate}
.cb-mesh i:nth-child(2){width:70vmax;height:70vmax;right:-24vmax;bottom:-30vmax;background:radial-gradient(closest-side,var(--cb-mesh-b),transparent);animation:cb-drift-b 32s ease-in-out infinite alternate}
.cb-mesh i:nth-child(3){width:46vmax;height:46vmax;right:8vmax;top:-16vmax;background:radial-gradient(closest-side,var(--cb-mesh-c),transparent);animation:cb-drift-c 22s ease-in-out infinite alternate}
@keyframes cb-drift-a{to{transform:translate3d(8vmax,6vmax,0) scale(1.08)}}
@keyframes cb-drift-b{to{transform:translate3d(-7vmax,-5vmax,0) scale(1.1)}}
@keyframes cb-drift-c{to{transform:translate3d(-6vmax,7vmax,0) scale(.92)}}
.cb-ping::after{content:'';position:absolute;inset:-4px;border-radius:50%;border:1.5px solid currentColor;opacity:0;animation:cb-ping 2.2s cubic-bezier(.2,.6,.3,1) infinite}
@keyframes cb-ping{0%{transform:scale(.4);opacity:.9}80%,100%{transform:scale(1.5);opacity:0}}
.cb-dock-btn{position:relative;display:grid;place-items:center;width:44px;height:44px;border-radius:50%;opacity:.74;transition:opacity .2s,background-color .2s}
.cb-dock-btn:hover,.cb-dock-btn:focus-visible,.cb-dock-btn[aria-current="page"],.cb-dock-btn[aria-expanded="true"]{opacity:1;background:rgba(255,255,255,.13)}
.cb-dock-btn:focus-visible{outline-color:var(--cb-on-dock)}
.cb-dock-btn[aria-current="page"]::after{content:'';position:absolute;right:3px;top:50%;width:5px;height:5px;margin-top:-2.5px;border-radius:50%;background:var(--cb-mint)}
.cb-tipr{position:absolute;left:calc(100% + 14px);top:50%;translate:0 -50%;padding:6px 10px;border-radius:10px;background:var(--cb-float);color:var(--cb-text);box-shadow:var(--cb-shadow-pop);font-size:12.5px;font-weight:600;white-space:nowrap;pointer-events:none;opacity:0;transition:opacity .18s}
.cb-dock-btn:hover .cb-tipr,.cb-dock-btn:focus-visible .cb-tipr{opacity:1}
@media (max-width:1023.98px){
  .cb-dock-btn[aria-current="page"]::after{right:auto;left:50%;top:auto;bottom:3px;margin:0 0 0 -2.5px}
  .cb-tipr{display:none}
}
.cb-scroll{scrollbar-width:thin;scrollbar-color:var(--cb-line-2) transparent}
.cb-noscroll{scrollbar-width:none}.cb-noscroll::-webkit-scrollbar{display:none}
.cb-row{transition:background-color .15s}
.cb-row:hover{background:var(--cb-surface-2)}
@media (prefers-reduced-motion:reduce){.cb-mesh i,.cb-ping::after{animation:none}}
}
::view-transition-old(root),::view-transition-new(root){animation:none;mix-blend-mode:normal}
`;

/* Avenor shield mark */
function Logo({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M12 2.3 L20.3 5.4 L20.3 11 C20.3 16.1 16.7 20.2 12 21.8 C7.3 20.2 3.7 16.1 3.7 11 L3.7 5.4 Z" fill="currentColor" opacity="0.16" />
      <path d="M12 2.3 L20.3 5.4 L20.3 11 C20.3 16.1 16.7 20.2 12 21.8 C7.3 20.2 3.7 16.1 3.7 11 L3.7 5.4 Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M8.9 16 L12 7.7 L15.1 16 M10 13.5 L14 13.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Avatar({ m, size = 36, ring = false }: { m: Member; size?: number; ring?: boolean }) {
  return (
    <span
      className="cb-av"
      style={{ ["--h" as string]: String(m.hue), width: size, height: size, fontSize: size <= 28 ? 11 : 12, boxShadow: ring ? "0 0 0 2px var(--cb-bg)" : undefined } as CSSProperties}
      aria-hidden="true"
    >
      {m.initials}
    </span>
  );
}

function Count({ value, format, duration = 1.2, delay = 0, className }: { value: number; format: (n: number) => string; duration?: number; delay?: number; className?: string }) {
  const reduce = useReducedMotion();
  const mv = useMotionValue(0);
  const text = useTransform(mv, (v) => format(v));
  useEffect(() => {
    if (reduce) { mv.set(value); return; }
    const c = animate(mv, value, { duration, delay, ease: [0.33, 1, 0.68, 1] });
    return () => c.stop();
  }, [value, duration, delay, reduce, mv]);
  return <motion.span className={className}>{text}</motion.span>;
}

function Delta({ v, points = false }: { v: number; points?: boolean }) {
  const down = v < 0;
  const txt = points ? `${Math.abs(v * 100).toFixed(1)} pt` : `${Math.abs(v * 100).toFixed(1)}%`;
  return (
    <span className={`cb-delta ${down ? "is-down" : ""}`}>
      <ArrowUp size={12} strokeWidth={2.4} aria-hidden="true" />
      <span className="sr-only">{down ? "down " : "up "}</span>
      {txt}
    </span>
  );
}

function InfoDot({ text }: { text: string }) {
  return (
    <span className="cb-faint inline-grid place-items-center rounded-full" tabIndex={0} role="note" aria-label={text} title={text}>
      <Info size={14} aria-hidden="true" />
    </span>
  );
}

function Segmented<T extends string>({ items, value, onChange, label, small = false, tabs = false, counts }: {
  items: { id: T; label: string }[]; value: T; onChange: (v: T) => void; label: string; small?: boolean; tabs?: boolean; counts?: Partial<Record<T, number>>;
}) {
  const i = Math.max(0, items.findIndex((x) => x.id === value));
  const onKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const n = (i + (e.key === "ArrowRight" ? 1 : items.length - 1)) % items.length;
    const next = items[n];
    if (!next) return;
    onChange(next.id);
    const btn = e.currentTarget.querySelectorAll("button")[n];
    btn?.focus();
  };
  return (
    <div
      role={tabs ? "tablist" : "group"}
      aria-label={label}
      onKeyDown={onKey}
      className="cb-well relative inline-grid auto-cols-fr grid-flow-col rounded-full p-[3px]"
    >
      <span className="pointer-events-none absolute inset-y-[3px] left-[3px]" style={{ width: `calc((100% - 6px) / ${items.length})` }} aria-hidden="true">
        <motion.span
          className="block h-full rounded-full bg-[var(--cb-glass-3)] shadow-[0_2px_8px_rgba(20,40,56,.1)] [.cb[data-theme=dark]_&]:bg-white/15"
          initial={false}
          animate={{ x: `${i * 100}%` }}
          transition={{ duration: 0.5, ease: EXPO }}
        />
      </span>
      {items.map((it) => {
        const on = it.id === value;
        const n = counts?.[it.id];
        return (
          <button
            key={it.id}
            type="button"
            role={tabs ? "tab" : undefined}
            aria-selected={tabs ? on : undefined}
            aria-pressed={tabs ? undefined : on}
            tabIndex={tabs && !on ? -1 : 0}
            onClick={() => onChange(it.id)}
            className={`relative z-[1] inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full font-semibold transition-colors ${small ? "h-7 px-[11px] text-xs" : "h-8 px-3.5 text-[12.5px]"} ${on ? "" : "cb-muted hover:text-[var(--cb-text)]"}`}
          >
            {it.label}
            {n !== undefined && (
              <span className={`min-w-5 rounded-full px-1.5 text-center text-[11px] font-semibold leading-[18px] transition-colors ${on ? "bg-[var(--cb-primary-soft)] text-[var(--cb-primary-ink)]" : "cb-well cb-faint"}`}>{n}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

interface PillItem<T extends string> {
  id: T;
  label: string;
  count?: number;
  attrs?: ButtonHTMLAttributes<HTMLButtonElement>;
  current?: boolean;
}

function PillTabs<T extends string>({ items, value, onSelect, label, variant }: {
  items: PillItem<T>[]; value: T | null; onSelect: (v: T) => void; label: string; variant: "ink" | "glass";
}) {
  const track = useRef<HTMLDivElement>(null);
  const l = useMotionValue(0);
  const r = useMotionValue(0);
  const t = useMotionValue(0);
  const b = useMotionValue(0);
  const op = useMotionValue(0);
  const clip = useTransform([l, r, t, b], ([a, c, d, e]) => `inset(${d}px ${c}px ${e}px ${a}px round 999px)`);
  const prev = useRef<[number, number] | null>(null);
  const reduce = useReducedMotion();
  const place = useCallback((animated: boolean) => {
    const box = track.current;
    if (!box) return;
    const el = value ? box.querySelector<HTMLElement>(`[data-tab="${value}"]`) : null;
    if (!el || !el.offsetWidth) { animate(op, 0, { duration: 0.2 }); prev.current = null; return; }
    const W = box.scrollWidth, H = box.offsetHeight;
    const L0 = el.offsetLeft, R0 = W - (el.offsetLeft + el.offsetWidth);
    t.set(el.offsetTop); b.set(H - (el.offsetTop + el.offsetHeight));
    const p = prev.current;
    prev.current = [L0, R0];
    if (!animated || reduce || !p) { l.set(L0); r.set(R0); animate(op, 1, { duration: p || !animated ? 0 : 0.25 }); return; }
    animate(op, 1, { duration: 0.2 });
    const right = L0 > p[0];
    animate(l, L0, { duration: right ? 0.55 : 0.36, ease: right ? IN_OUT : [0.22, 1, 0.36, 1] });
    animate(r, R0, { duration: right ? 0.36 : 0.55, ease: right ? [0.22, 1, 0.36, 1] : IN_OUT });
  }, [value, reduce, l, r, t, b, op]);
  useLayoutEffect(() => { place(true); }, [place]);
  useEffect(() => {
    const box = track.current;
    if (!box) return;
    const ro = new ResizeObserver(() => place(false));
    ro.observe(box);
    return () => ro.disconnect();
  }, [place]);
  const ink = variant === "ink";
  const labelRow = (copy: boolean) =>
    items.map((it) => {
      const on = it.id === value;
      const inner = (
        <>
          {it.label}
          {it.count ? (
            <span className={`min-w-5 rounded-full px-1.5 text-center text-[11px] font-bold leading-4 ${copy ? (ink ? "bg-white/20 [.cb[data-theme=dark]_&]:bg-black/15" : "cb-well") : "cb-well"}`}>{it.count}</span>
          ) : null}
        </>
      );
      const cls = `inline-flex items-center gap-1.5 whitespace-nowrap rounded-full font-semibold ${ink ? "px-4 py-2.5 text-[13.5px]" : "px-[15px] py-2 text-[13.5px]"}`;
      return copy ? (
        <span key={it.id} className={cls}>{inner}</span>
      ) : (
        <button
          key={it.id}
          type="button"
          data-tab={it.id}
          aria-current={(it.current ?? on) ? "page" : undefined}
          {...it.attrs}
          onClick={() => onSelect(it.id)}
          className={`${cls} relative z-[1] transition-colors ${ink ? (on ? "" : "hover:bg-[var(--cb-well)]") : on ? "" : "cb-muted hover:text-[var(--cb-text)]"}`}
        >
          {inner}
        </button>
      );
    });
  return (
    <nav aria-label={label} className={`cb-noscroll min-w-0 max-w-full overflow-x-auto rounded-full ${ink ? "bg-[var(--cb-glass)] shadow-[inset_0_0_0_1px_var(--cb-rim)]" : "bg-[var(--cb-glass)] shadow-[inset_0_0_0_1px_var(--cb-rim),var(--cb-shadow)] backdrop-blur-md"}`}>
      <div ref={track} className="relative flex w-max gap-0.5 p-1">
        {labelRow(false)}
        <motion.span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 z-[2] flex gap-0.5 p-1 ${ink ? "bg-[var(--cb-pill)] text-[var(--cb-on-pill)]" : "bg-[var(--cb-glass-3)] [.cb[data-theme=dark]_&]:bg-white/15"}`}
          style={{ clipPath: clip, opacity: op }}
        >
          {labelRow(true)}
        </motion.span>
      </div>
    </nav>
  );
}

function RiseTitle({ text }: { text: string }) {
  const words = text.split(" ");
  let n = 0;
  return (
    <h1 aria-label={text} className="whitespace-nowrap text-[28px] font-semibold leading-[1.04] tracking-[-0.025em] lg:text-[clamp(28px,2.4vw,38px)]">
      {words.map((w, wi) => (
        <span key={`${text}-${wi}`} aria-hidden="true">
          <span className="inline-block overflow-hidden pb-[.08em] align-top -mb-[.08em]">
            {[...w].map((c, ci) => {
              const d = n++ * 0.02;
              return (
                <motion.span key={ci} className="inline-block" initial={{ y: "110%" }} animate={{ y: 0 }} transition={{ duration: 0.8, ease: EXPO, delay: d }}>
                  {c}
                </motion.span>
              );
            })}
          </span>
          {wi < words.length - 1 ? " " : null}
        </span>
      ))}
    </h1>
  );
}

function Odometer({ value }: { value: number }) {
  const s = num(value);
  return (
    <span className="inline-flex h-[1.3em] overflow-hidden leading-[1.3]" aria-hidden="true">
      {[...s].map((ch, i) =>
        /\d/.test(ch) ? (
          <span key={s.length - i} className="inline-block h-[1.3em] w-[.6em] overflow-hidden text-center">
            <motion.span className="flex flex-col" initial={false} animate={{ y: `${-Number(ch) * 1.3}em` }} transition={{ duration: 0.9, ease: EXPO }}>
              {"0123456789".split("").map((d) => <span key={d} className="h-[1.3em]">{d}</span>)}
            </motion.span>
          </span>
        ) : (
          <span key={`s${s.length - i}`}>{ch}</span>
        ),
      )}
    </span>
  );
}

function Land({ i = 0, className = "", children, as = "section", label }: { i?: number; className?: string; children: ReactNode; as?: "section" | "div"; label?: string }) {
  const Comp = as === "section" ? motion.section : motion.div;
  return (
    <Comp
      aria-label={label}
      className={className}
      initial={{ opacity: 0, y: 26, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.9, ease: EXPO, delay: 0.05 + i * 0.07 }}
    >
      {children}
    </Comp>
  );
}

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => { if (e) setSize({ w: e.contentRect.width, h: e.contentRect.height }); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

function KpiTile({ i, tone, label, tip, value, format, delta, points, caption, more, onMore, children }: {
  i: number; tone: "sky" | "mint" | "lemon" | "coral"; label: string; tip: string; value: number; format: (n: number) => string; delta: number; points?: boolean; caption?: string; more: string; onMore: () => void; children: ReactNode;
}) {
  return (
    <motion.article
      className={`cb-tile cb-${tone} grid min-w-0 gap-3 px-5 pb-4 pt-[18px] max-sm:gap-2 max-sm:p-3.5`}
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1], delay: 0.27 + i * 0.08 }}
      whileHover={{ y: -3, transition: { duration: 0.45, ease: [0.22, 1, 0.36, 1] } }}
    >
      <h2 className="cb-muted flex items-center gap-1.5 text-[12.5px] font-semibold">{label} <InfoDot text={tip} /></h2>
      <div className="flex items-end justify-between gap-3">
        <div className="grid min-w-0 gap-2">
          <p className="whitespace-nowrap text-[26px] font-semibold leading-[1.1] tracking-[-0.025em] max-sm:text-[22px]">
            <Count value={value} format={format} duration={1.3} delay={0.45} />
          </p>
          {caption !== undefined
            ? <p className="cb-faint text-[12.5px]">{caption}</p>
            : <p className="cb-faint flex flex-wrap items-center gap-1.5 text-[12.5px]"><Delta v={delta} points={points} /><span className="max-sm:hidden">vs last month</span></p>}
        </div>
        <div className="flex h-11 w-[84px] flex-none items-end justify-end max-sm:hidden" aria-hidden="true">{children}</div>
      </div>
      <button type="button" onClick={onMore} className="cb-muted inline-flex w-full items-center gap-1.5 border-t border-dashed border-[var(--cb-line-2)] pt-2.5 text-left text-[12.5px] font-semibold underline decoration-[var(--cb-line-2)] underline-offset-[3px] hover:decoration-current max-sm:text-xs">
        {more}
      </button>
    </motion.article>
  );
}

function MiniBars({ values, delay }: { values: number[]; delay: number }) {
  const max = Math.max(...values);
  return (
    <span className="flex h-[42px] items-stretch gap-[5px]">
      {values.map((v, i) => (
        <span key={i} className="cb-well relative w-[13px] overflow-hidden rounded-[5px]">
          <motion.span
            className="absolute inset-0 rounded-[5px]"
            style={{ background: i === values.length - 1 ? "var(--cb-primary)" : "var(--cb-c2)" }}
            initial={{ y: "100%" }}
            animate={{ y: `${fillY(v * 0.92, max)}%` }}
            transition={{ duration: 1, ease: EXPO, delay: delay + i * 0.08 }}
          />
        </span>
      ))}
    </span>
  );
}

function Spark({ scope, delay }: { scope: Scope; delay: number }) {
  const id = useId().replace(/:/g, "");
  const r = revenue(scope, "cur");
  const pts = Array.from({ length: 8 }, (_, i) => r[(MONTH - 7 + i + 12) % 12] ?? 0);
  const lo = Math.min(...pts) * 0.9, hi = Math.max(...pts);
  const xy = pts.map((v, i) => [4 + i * (76 / 7), 34 - ((v - lo) / (hi - lo || 1)) * 28] as const);
  const line = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const end = xy[xy.length - 1] ?? [80, 20];
  return (
    <svg viewBox="0 0 84 40" className="h-10 w-[84px] overflow-visible" key={scope}>
      <defs>
        <linearGradient id={`${id}g`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" style={{ stopColor: "var(--cb-c1)", stopOpacity: 0.28 }} />
          <stop offset="1" style={{ stopColor: "var(--cb-c1)", stopOpacity: 0 }} />
        </linearGradient>
      </defs>
      <motion.path d={`${line} L80 40 L4 40 Z`} fill={`url(#${id}g)`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8, delay: delay + 0.6 }} />
      <motion.path d={line} fill="none" stroke="var(--cb-c1)" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.3, ease: IN_OUT, delay }} />
      <motion.circle cx={end[0]} cy={end[1]} r={3.2} fill="var(--cb-surface)" stroke="var(--cb-c1)" strokeWidth={2.2} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ duration: 0.5, ease: BACK, delay: delay + 1.15 }} />
    </svg>
  );
}

function MiniRing({ share, delay }: { share: number; delay: number }) {
  return (
    <span className="relative h-[46px] w-[46px]">
      <svg viewBox="0 0 44 44" className="h-full w-full -rotate-90">
        <circle cx="22" cy="22" r="17" fill="none" strokeWidth={5} stroke="var(--cb-well)" />
        <motion.circle cx="22" cy="22" r="17" fill="none" strokeWidth={5} stroke="var(--cb-c3)" strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: share }} transition={{ duration: 1.4, ease: IN_OUT, delay }} />
      </svg>
      <b className="absolute inset-0 grid place-items-center text-[11px] font-semibold"><Count value={share * 100} format={(n) => `${Math.round(n)}%`} duration={1.4} delay={delay} /></b>
    </span>
  );
}

function Equaliser({ values, delay }: { values: number[]; delay: number }) {
  return (
    <span className="flex h-[42px] items-stretch gap-[3px]">
      {values.map((v, i) => (
        <span key={i} className="cb-well relative w-[5px] overflow-hidden rounded-[3px]">
          <motion.span
            className="absolute inset-0 rounded-[3px]"
            style={{ background: i === values.length - 1 ? "var(--cb-primary)" : "var(--cb-c2)" }}
            initial={{ y: "100%" }}
            animate={{ y: `${fillY(v, 1)}%` }}
            transition={{ duration: 0.9, ease: EXPO, delay: delay + i * 0.04 }}
          />
        </span>
      ))}
    </span>
  );
}

const TICKS = 31;
const GAUGE_ARC = "M30 125 A90 90 0 0 1 210 125";
const TICK_LINES = Array.from({ length: TICKS }, (_, i) => {
  const a = Math.PI - (i / (TICKS - 1)) * Math.PI;
  const r1 = 104, r2 = i % 5 === 0 ? 113 : 109;
  return { x1: 120 + r1 * Math.cos(a), y1: 125 - r1 * Math.sin(a), x2: 120 + r2 * Math.cos(a), y2: 125 - r2 * Math.sin(a) };
});

function Gauge({ score, scoreD, showDelta = true }: { score: number; scoreD: number; showDelta?: boolean }) {
  const id = useId().replace(/:/g, "");
  const reduce = useReducedMotion();
  const v = useMotionValue(0);
  const first = useRef(true);
  useEffect(() => {
    if (reduce) { v.set(score); return; }
    const c = animate(v, score, { duration: 1.7, delay: first.current ? 0.45 : 0, ease: IN_OUT });
    first.current = false;
    return () => c.stop();
  }, [score, reduce, v]);
  const len = useTransform(v, (x) => x / 100);
  const kx = useTransform(v, (x) => 120 + 90 * Math.cos(Math.PI - (x / 100) * Math.PI));
  const ky = useTransform(v, (x) => 125 - 90 * Math.sin(Math.PI - (x / 100) * Math.PI));
  const txt = useTransform(v, (x) => String(Math.round(x)));
  const [lit, setLit] = useState(-1);
  useMotionValueEvent(v, "change", (x) => {
    const n = x > 0.5 ? Math.round((x / 100) * (TICKS - 1)) : -1;
    setLit((p) => (p === n ? p : n));
  });
  return (
    <div className="relative mx-auto mt-0.5 w-full max-w-[290px]">
      <svg viewBox="0 0 240 136" className="block h-auto w-full overflow-visible" role="img" aria-label={`Recovery score ${score} of 100`}>
        <defs>
          <linearGradient id={`${id}g`} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" style={{ stopColor: "var(--cb-c2)" }} />
            <stop offset=".55" style={{ stopColor: "var(--cb-c1)" }} />
            <stop offset="1" style={{ stopColor: "var(--cb-c4)" }} />
          </linearGradient>
        </defs>
        <g>
          {TICK_LINES.map((t, i) => (
            <line key={i} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} stroke="var(--cb-primary)" strokeWidth={2} strokeLinecap="round" style={{ opacity: i <= lit ? 0.85 : 0.14, transition: "opacity .25s" }} />
          ))}
        </g>
        <path d={GAUGE_ARC} fill="none" stroke="var(--cb-well)" strokeWidth={16} strokeLinecap="round" />
        <motion.path d={GAUGE_ARC} fill="none" stroke={`url(#${id}g)`} strokeWidth={16} strokeLinecap="round" style={{ pathLength: len }} />
        <motion.circle r={10} cx={kx} cy={ky} fill="var(--cb-surface)" stroke="var(--cb-primary)" strokeWidth={3} />
        <motion.circle r={4} cx={kx} cy={ky} fill="var(--cb-primary)" />
      </svg>
      <div className="absolute inset-x-0 bottom-0 grid justify-items-center gap-0.5">
        <p className="flex items-center gap-1.5">
          <motion.b className="text-[34px] font-semibold leading-none tracking-[-0.035em]">{txt}</motion.b>
          {showDelta && <span className={`cb-delta ${scoreD < 0 ? "is-down" : ""}`}><ArrowUp size={12} strokeWidth={2.4} aria-hidden="true" />{scoreD >= 0 ? "+" : "−"}{Math.abs(scoreD)}</span>}
        </p>
        <small className="cb-faint text-xs">of 100 points</small>
      </div>
    </div>
  );
}

function niceAxisK(maxK: number): number {
  const t = Math.max(maxK * 1.12, 0.4);
  const steps = [0.4, 0.8, 1.2, 2, 4, 8, 12, 20, 40, 80, 120, 200];
  return steps.find((s) => s >= t) ?? Math.ceil(t / 4) * 4;
}
function RecoveryChart({ scope, series, live = false }: { scope: Scope; series?: { cur: number[]; prev: number[] }; live?: boolean }) {
  const nowMonth = new Date().getMonth();
  const [year, setYear] = useState<"cur" | "prev">("cur");
  const [pinned, setPinned] = useState(live ? nowMonth : MONTH);
  const [shown, setShown] = useState(live ? nowMonth : MONTH);
  const [capKey, setCapKey] = useState(0);
  const [entered, setEntered] = useState(false);
  const [plotRef, plot] = useSize<HTMLDivElement>();
  const colsRef = useRef<HTMLDivElement>(null);
  const btns = useRef<(HTMLButtonElement | null)[]>([]);
  const reduce = useReducedMotion();
  useEffect(() => { const t = window.setTimeout(() => setEntered(true), reduce ? 0 : 1500); return () => window.clearTimeout(t); }, [reduce]);
  const rev = (yr: "cur" | "prev") => series ? series[yr] : revenue(scope, yr);
  const data = rev(year), prev = rev("prev"), cur = rev("cur");
  const max = series ? niceAxisK(Math.max(...cur, ...prev, 0)) : axisMax(scope);
  const isFc = (i: number) => !live && year === "cur" && i > MONTH;
  const smallAxis = max <= 4;
  const done = data.filter((_, i) => !isFc(i));
  const avg = done.reduce((a, b) => a + b, 0) / done.length;
  const total = done.reduce((a, b) => a + b, 0) * 1000;
  const yr = year === "cur" ? YEAR : YEAR - 1;
  const v = data[shown] ?? 0;
  const yoy = year === "cur" ? ((cur[shown] ?? 0) - (prev[shown] ?? 1)) / (prev[shown] ?? 1) : null;
  const H = plot.h || 238;
  const barTop = (H * fillY(v, max)) / 100;
  const tipY = Math.max(-10, barTop - 96 - 14);
  const nearest = (x: number) => {
    const box = colsRef.current?.getBoundingClientRect();
    if (!box || !box.width) return shown;
    return Math.max(0, Math.min(11, Math.floor(((x - box.left) / box.width) * 12)));
  };
  const onKey = (i: number) => (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    const n = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? 11 : -1;
    if (n < 0 || n > 11) return;
    e.preventDefault();
    setPinned(n); setShown(n);
    btns.current[n]?.focus();
  };
  const glide = entered ? { duration: 0.55, ease: EXPO } : { duration: 0.7, ease: EXPO, delay: 1.5 };
  return (
    <>
      <header className="mb-3.5 flex min-h-8 flex-wrap items-center gap-x-2.5 gap-y-1">
        <h2 className="flex items-center gap-1.5 text-[15px] font-semibold">Money recovered <InfoDot text={live ? "Refunds recovered each month, from your resolved claims." : `Refunds and savings Avenor recovered each month. November and December ${YEAR} are projected.`} /></h2>
        <span className="cb-faint text-[12.5px] max-sm:order-3 max-sm:w-full">{money(total)} {year === "cur" ? "so far this year" : `in ${YEAR - 1}`}</span>
        <div className="ml-auto">
          <Segmented small label="Year" items={[{ id: "prev", label: String(YEAR - 1) }, { id: "cur", label: String(YEAR) }]} value={year} onChange={(y) => setYear(y as "cur" | "prev")} />
        </div>
      </header>
      <div className="relative pb-7">
        <div ref={plotRef} className="relative h-[238px] max-sm:h-[210px]">
          <div className="absolute inset-0 flex flex-col justify-between" aria-hidden="true">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="relative h-0 pl-11 max-sm:pl-[38px]">
                <motion.i className="block origin-left border-t border-dashed border-[var(--cb-line-2)]" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 1.1, ease: EXPO, delay: 0.55 + i * 0.06 }} />
                <span className="cb-faint absolute left-0 -top-2 w-9 text-right text-[11px] max-sm:w-8">
                  <Count value={max * (1 - i / 4)} format={(n) => (n < 0.001 ? "$0" : smallAxis ? `$${n.toFixed(1)}k` : `$${Math.round(n)}k`)} duration={0.9} />
                </span>
              </div>
            ))}
          </div>
          <motion.div
            className="pointer-events-none absolute left-11 right-0 top-0 z-[2] h-0 border-t-[1.5px] border-dashed border-[var(--cb-c4)] max-sm:left-[38px]"
            initial={{ opacity: 0, y: H }}
            animate={{ opacity: 1, y: H * (1 - avg / max) }}
            transition={{ duration: 1, ease: EXPO, delay: entered ? 0.15 : 1.3 }}
            aria-hidden="true"
          >
            <span className="absolute -top-[21px] right-0 rounded-md bg-[var(--cb-sea-soft)] px-[7px] py-px text-[11px] font-semibold text-[var(--cb-sea)]">avg {moneyK(avg * 1000)}</span>
          </motion.div>
          <div
            ref={colsRef}
            role="group"
            aria-label={`Monthly money recovered, ${yr}. Use the arrow keys to read each month.`}
            className="absolute inset-y-0 left-11 right-0 grid grid-cols-12 max-sm:left-[38px]"
            onPointerMove={(e) => { if (e.pointerType === "mouse") { const i = nearest(e.clientX); if (i !== shown) setShown(i); } }}
            onPointerLeave={(e) => { if (e.pointerType === "mouse") setShown(pinned); }}
            onClick={(e) => { const i = nearest(e.clientX); setPinned(i); setShown(i); setCapKey((k) => k + 1); }}
          >
            <motion.div
              className="pointer-events-none absolute inset-y-0 left-0 z-[1] flex justify-center"
              style={{ width: "calc(100% / 12)" }}
              initial={{ x: "0%", opacity: 0 }}
              animate={{ x: `${shown * 100}%`, opacity: 1 }}
              transition={{ x: glide, opacity: { duration: 0.3, delay: entered ? 0 : 1.4 } }}
              aria-hidden="true"
            >
              <span className="relative h-full w-[min(30px,66%)] overflow-hidden rounded-full">
                <motion.span
                  className={`cb-lens absolute inset-0 rounded-full ${isFc(shown) ? "is-fc" : ""}`}
                  initial={{ y: "100%" }}
                  animate={{ y: `${fillY(v, max)}%` }}
                  transition={entered ? { duration: 0.6, ease: EXPO } : { duration: 0.8, ease: EXPO, delay: 1.5 }}
                >
                  <motion.span key={capKey} className="absolute left-1/2 top-[7px] -ml-[5px] h-2.5 w-2.5 rounded-full bg-white shadow-[0_0_0_4px_rgba(255,255,255,.3)]" initial={{ scale: capKey ? 1.8 : 1 }} animate={{ scale: 1 }} transition={{ duration: 0.6, ease: BACK }} />
                </motion.span>
              </span>
            </motion.div>
            {MONTHS.map((m, i) => (
              <button
                key={m}
                ref={(el) => { btns.current[i] = el; }}
                type="button"
                tabIndex={i === pinned ? 0 : -1}
                aria-label={`${m} ${yr}: ${moneyK((data[i] ?? 0) * 1000)}${isFc(i) ? " projected" : ""}`}
                onFocus={() => setShown(i)}
                onBlur={() => setShown(pinned)}
                onKeyDown={onKey(i)}
                className="group relative flex h-full justify-center rounded-[10px] focus-visible:outline-offset-[-2px]"
              >
                <span className="relative h-full w-[min(30px,66%)] overflow-hidden rounded-full">
                  <motion.span
                    className={`absolute inset-0 rounded-full ${isFc(i) ? "cb-hatch-fc" : "cb-hatch"}`}
                    initial={{ y: "100%" }}
                    animate={{ y: `${fillY(data[i] ?? 0, max)}%` }}
                    transition={{ duration: entered ? 0.77 : 1.1, ease: EXPO, delay: (entered ? 0.05 : 0.55) + i * (entered ? 0.03 : 0.045) }}
                  />
                </span>
                <motion.span
                  className={`absolute -bottom-[25px] text-[11px] transition-colors ${i === shown ? "font-semibold" : "cb-faint"}`}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.5, delay: 0.5 + i * 0.03 }}
                >
                  {m}
                </motion.span>
              </button>
            ))}
            <motion.div
              className="pointer-events-none absolute left-0 top-0 z-[3]"
              style={{ width: "calc(100% / 12)" }}
              initial={{ x: "0%", y: tipY, opacity: 0, scale: 0.9 }}
              animate={{ x: `${shown * 100}%`, y: tipY, opacity: 1, scale: 1 }}
              transition={{ x: glide, y: glide, opacity: { duration: 0.4, delay: entered ? 0 : 1.95 }, scale: { duration: 0.5, ease: BACK, delay: entered ? 0 : 1.95 } }}
              aria-hidden="true"
            >
              <motion.div
                className="cb-tip absolute left-1/2 top-0 min-w-[164px] rounded-xl px-3 py-2.5 text-xs"
                initial={false}
                animate={{ x: `-${10 + (shown / 11) * 80}%` }}
                transition={glide}
              >
                <p className="mb-[7px] flex items-center justify-between gap-2 font-semibold">
                  <span>{MONTHS[shown]} {yr}</span>
                  {isFc(shown) && <em className="rounded-[5px] bg-[rgba(142,195,234,.25)] px-1.5 py-px text-[11px] not-italic">Projected</em>}
                </p>
                <dl className="m-0 grid gap-1">
                  <div className="flex justify-between gap-[18px]"><dt className="opacity-70">Recovered</dt><dd className="m-0 font-semibold"><Count value={v * 1000} format={money} duration={0.6} /></dd></div>
                  <div className="flex justify-between gap-[18px]"><dt className="opacity-70">Claims</dt><dd className="m-0 font-semibold"><Count value={(v * 1000) / AOV[scope]} format={num} duration={0.6} /></dd></div>
                  <div className="flex justify-between gap-[18px]">
                    <dt className="opacity-70">vs last year</dt>
                    <dd className={`m-0 font-semibold ${yoy === null ? "" : yoy >= 0 ? "is-up" : "is-down"}`}>{yoy === null ? "—" : `${yoy >= 0 ? "+" : "−"}${Math.abs(yoy * 100).toFixed(1)}%`}</dd>
                  </div>
                </dl>
              </motion.div>
            </motion.div>
          </div>
        </div>
        <p className="sr-only" aria-live="polite">{MONTHS[shown]} {yr}: {money(v * 1000)} recovered{isFc(shown) ? " (projected)" : ""}.</p>
      </div>
    </>
  );
}

function Heatmap({ scope, grid }: { scope: Scope; grid?: number[][] }) {
  const h = grid ?? heat(scope);
  const max = Math.max(...h.flat(), 1);
  const level = (v: number) => (v <= 0 ? 0 : Math.max(1, Math.ceil((v / max) * 4)));
  const [hot, setHot] = useState<{ r: number; c: number; x: number; y: number } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useEffect(() => { first.current = false; }, []);
  const busiest = h.flatMap((row, r) => row.map((v, c) => ({ v, r, c }))).sort((a, b) => b.v - a.v)[0];
  const show = (r: number, c: number, el: HTMLElement) => {
    const card = cardRef.current?.getBoundingClientRect();
    const rc = el.getBoundingClientRect();
    if (!card) return;
    setHot({ r, c, x: rc.left - card.left + rc.width / 2, y: rc.top - card.top });
  };
  return (
    <div ref={cardRef} className="relative">
      <header className="mb-3.5 flex min-h-8 items-center gap-2.5">
        <h2 className="flex items-center gap-1.5 text-[15px] font-semibold">Detections by time <InfoDot text="When Avenor spots price hikes and refundable charges, last 4 weeks." /></h2>
        <div className="cb-faint ml-auto flex items-center gap-1 text-[11px]" aria-hidden="true">
          <span className="mx-[3px]">0</span>
          {[0, 1, 2, 3, 4].map((l) => <i key={l} className={`h-3.5 w-3.5 rounded ${l >= 3 ? "max-sm:hidden" : ""}`} style={{ background: `var(--cb-heat-${l})` }} />)}
          <span className="mx-[3px]">{max >= 1000 ? `${Math.round(max / 1000)}k+` : max}</span>
        </div>
      </header>
      <div className="grid grid-cols-[98px_repeat(7,minmax(0,1fr))] items-center gap-[7px] max-md:grid-cols-[50px_repeat(7,minmax(0,1fr))] max-md:gap-[5px]" role="img" aria-label={busiest ? `Busiest: ${DAYS[busiest.c]} ${DAYPARTS[busiest.r]} with ${num(busiest.v)} detections.` : "Detections by time"} onPointerLeave={() => setHot(null)}>
        <span />
        {DAYS.map((d) => <span key={d} className="cb-faint text-center text-[11px]">{d}</span>)}
        {h.map((row, r) => (
          <div key={r} className="contents">
            <span className="cb-faint whitespace-nowrap text-[11px]"><span className="max-md:hidden">{DAYPARTS[r]}</span><span className="md:hidden">{DAYPART_SHORT[r]}</span></span>
            {row.map((v, c) => {
              const dist = Math.hypot(r - 1.5, c - 3);
              return (
                <span key={c} className="h-8 max-md:h-[26px]" onPointerEnter={(e) => show(r, c, e.currentTarget)}>
                  <motion.i
                    key={`${scope}`}
                    className="block h-full rounded-[10px] max-md:rounded-[7px]"
                    style={{ background: `var(--cb-heat-${level(v)})`, boxShadow: hot && hot.r === r && hot.c === c ? "0 0 0 2px var(--cb-surface), 0 0 0 3.5px var(--cb-primary)" : undefined, transition: "background-color .35s, box-shadow .2s" }}
                    initial={first.current ? { scale: 0.3, opacity: 0 } : { scale: 0.55, opacity: 0.4 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={first.current ? { duration: 0.7, ease: BACK, delay: 0.6 + (r * 7 + c) * 0.027 } : { duration: 0.6, ease: BACK, delay: 0.1 + dist * 0.06 }}
                  />
                </span>
              );
            })}
          </div>
        ))}
      </div>
      <AnimatePresence>
        {hot && (
          <motion.div
            className="cb-tip pointer-events-none absolute left-0 top-0 z-[3] grid gap-px whitespace-nowrap rounded-[10px] px-[11px] py-[7px] text-xs"
            initial={{ opacity: 0, scale: 0.94, x: hot.x, y: hot.y - 52 }}
            animate={{ opacity: 1, scale: 1, x: hot.x, y: hot.y - 52 }}
            exit={{ opacity: 0, scale: 0.94 }}
            transition={{ x: { duration: 0.35, ease: [0.22, 1, 0.36, 1] }, y: { duration: 0.35, ease: [0.22, 1, 0.36, 1] }, default: { duration: 0.25, ease: BACK } }}
            style={{ translateX: "-50%" }}
            aria-hidden="true"
          >
            <b className="font-semibold">{num(h[hot.r]?.[hot.c] ?? 0)} detections</b>
            <span className="opacity-70">{DAYS[hot.c]}, {DAYPARTS[hot.r]}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const GAP = 1.4;
function Donut({ scope, live }: { scope: Scope; live?: { total: number; delta: number; label: string; parts: Split[] } }) {
  const v = live ?? detectionSplit(scope);
  const [focus, setFocus] = useState(-1);
  const first = useRef(true);
  useEffect(() => { first.current = false; }, []);
  let acc = 0;
  const segs = v.parts.map((p) => { const s = { start: acc, len: (p.value / v.total) * 100 }; acc += s.len; return s; });
  const big = v.parts.reduce((b, p, j) => (p.value > (v.parts[b]?.value ?? 0) ? j : b), 0);
  const k = focus < 0 ? big : focus;
  const p = v.parts[k];
  return (
    <>
      <header className="mb-3.5 flex min-h-8 items-center"><h2 className="flex items-center gap-1.5 text-[15px] font-semibold">{v.label} <InfoDot text="What Avenor flagged this month, by type." /></h2></header>
      <div className="grid grid-cols-[minmax(0,1fr)_168px] items-center gap-[18px] max-sm:grid-cols-1">
        <div className="min-w-0">
          <p className="text-[26px] font-semibold leading-[1.1] tracking-[-0.025em]"><Count value={v.total} format={num} duration={1.3} delay={first.current ? 0.8 : 0.1} /></p>
          <p className="cb-faint mt-1.5 flex items-center gap-1.5 text-[12.5px]">vs last month <Delta v={v.delta} /></p>
          <ul className="m-0 mt-3.5 grid list-none gap-0.5 p-0">
            {v.parts.map((part, i) => (
              <li key={i}>
                <button
                  type="button"
                  aria-pressed={focus === i}
                  aria-label={`${part.label}: ${num(part.value)} (${Math.round((part.value / v.total) * 100)}%)`}
                  onPointerEnter={() => setFocus(i)}
                  onPointerLeave={() => setFocus(-1)}
                  onFocus={() => setFocus(i)}
                  onBlur={() => setFocus(-1)}
                  onClick={() => setFocus((f) => (f === i ? -1 : i))}
                  className={`-ml-2 flex w-full items-center gap-[9px] rounded-[9px] px-2 py-1.5 transition-[background-color,opacity] duration-200 hover:bg-[var(--cb-well)] ${focus >= 0 && focus !== i ? "opacity-40" : ""}`}
                >
                  <i className="h-2.5 w-2.5 flex-none rounded-[3px]" style={{ background: `var(--cb-c${i + 1})` }} />
                  <motion.span key={`${scope}-${part.label}`} className="cb-muted flex-1 text-left text-[12.5px]" initial={first.current ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, delay: 0.1 + i * 0.05 }}>{part.label}</motion.span>
                  <b className="text-[12.5px] font-semibold"><Count value={part.value} format={num} duration={1.1} delay={first.current ? 0.8 : 0.1} /></b>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="relative aspect-square w-[168px] max-sm:row-start-1 max-sm:w-40 max-sm:justify-self-center">
          <svg viewBox="0 0 160 160" className="block h-full w-full overflow-visible" role="img" aria-label={`${v.label} by type`}>
            <circle cx="80" cy="80" r="62" fill="none" stroke="var(--cb-well)" strokeWidth={20} />
            {segs.map((s, i) => (
              <motion.circle
                key={i}
                cx="80" cy="80" r="62" fill="none" strokeWidth={20}
                stroke={`var(--cb-c${i + 1})`}
                className="cursor-pointer"
                onPointerEnter={() => setFocus(i)}
                onPointerLeave={() => setFocus(-1)}
                initial={{ pathLength: 0, rotate: -90 }}
                animate={{ pathLength: Math.max(0, s.len - GAP) / 100, rotate: -90 + (s.start + GAP / 2) * 3.6, opacity: focus < 0 || focus === i ? 1 : 0.32, scale: focus === i ? 1.06 : 1 }}
                transition={{ pathLength: { duration: first.current ? 1.1 : 0.9, ease: IN_OUT, delay: first.current ? 0.7 + i * 0.18 : 0.1 }, rotate: { duration: first.current ? 1.1 : 0.9, ease: IN_OUT, delay: first.current ? 0.7 + i * 0.18 : 0.1 }, default: { duration: 0.45, ease: [0.22, 1, 0.36, 1] } }}
                style={{ originX: "50%", originY: "50%" }}
              />
            ))}
          </svg>
          <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
            <b className="text-[26px] font-semibold leading-[1.1] tracking-[-0.03em]"><Count value={p ? (p.value / v.total) * 100 : 0} format={(n) => `${Math.round(n)}%`} duration={0.6} /></b>
            <small className="cb-faint text-xs">{p?.label}</small>
          </div>
        </div>
      </div>
    </>
  );
}

const scopeType = (c: Claim, scope: Scope) =>
  scope === "all" ? true :
  scope === "online" ? (c.type === "PRICE_HIKE" || c.type === "CANCELLATION") :
  (c.type === "REFUND" || c.type === "DUPLICATE");

/* Live trend aggregates, derived straight from the claims' timestamps. */
function monthlyRecoveredK(claims: Claim[], scope: Scope, year: number): number[] {
  const arr = new Array(12).fill(0);
  for (const c of claims) {
    if (c.status !== "RESOLVED" || !c.resolvedAt || !scopeType(c, scope)) continue;
    const d = new Date(c.resolvedAt);
    if (d.getFullYear() === year) arr[d.getMonth()] += c.amount / 1000;
  }
  return arr.map((v) => +v.toFixed(3));
}
function detectionsGrid(claims: Claim[], scope: Scope): number[][] {
  const grid = Array.from({ length: 4 }, () => new Array(7).fill(0));
  for (const c of claims) {
    if (!c.createdAt || !scopeType(c, scope)) continue;
    const d = new Date(c.createdAt);
    const wd = (d.getDay() + 6) % 7;                       // Mon=0 … Sun=6
    const h = d.getHours();
    const part = h < 8 ? 0 : h < 12 ? 1 : h < 16 ? 2 : 3;  // 4 dayparts
    grid[part][wd] += 1;
  }
  return grid;
}

function DashboardView({ brandName, onGo, toast, liveClaims, subsCount }: { brandName: string; onGo: (v: View) => void; toast: (t: string) => void; liveClaims?: Claim[]; subsCount?: number }) {
  const [scope, setScope] = useState<Scope>("all");
  const [exported, setExported] = useState(false);
  const live = liveClaims !== undefined;
  const lk = live ? liveKpis(liveClaims, subsCount ?? 0, scope) : null;
  const k = KPI[scope];
  const r = revenue(scope, "cur");
  const last3 = [r[MONTH - 2] ?? 0, r[MONTH - 1] ?? 0, r[MONTH] ?? 0];
  // Live "claims by type" split for the donut.
  const liveSplit = live ? (() => {
    const inScope = liveClaims.filter((c) => scopeType(c, scope));
    const defs: [ClaimType, string][] = [["PRICE_HIKE", "Price hikes"], ["REFUND", "Refunds"], ["DUPLICATE", "Duplicate charges"], ["CANCELLATION", "Cancellations"]];
    const parts = defs.map(([t, label]) => ({ label, value: inScope.filter((c) => c.type === t).length })).filter((p) => p.value > 0);
    const total = parts.reduce((s, p) => s + p.value, 0);
    return { total, delta: 0, label: "Claims by type", parts: parts.length ? parts : [{ label: "No claims yet", value: 1 }] };
  })() : undefined;
  const doExport = () => {
    const label = { all: "everything", online: "subscriptions", store: "refunds" }[scope];
    const saved = live ? lk!.saved : k.saved, recovered = live ? lk!.recovered : k.recovered;
    const subs = live ? lk!.subs : k.subs, success = live ? lk!.success : k.success, score = live ? lk!.score : k.score;
    const rows: (string | number)[][] = [
      [brandName, `Dashboard export (${label})`], [],
      ["Key figure", "Value"], ["Saved this year", Math.round(saved)], ["Refunds recovered", Math.round(recovered)], ["Active subscriptions", subs], ["Success rate", pct(success, 0)], ["Recovery score", score], [],
      ["Month", `Recovered ${YEAR} (USD)`], ...MONTHS.map((m, i) => [m + (i > MONTH ? " (projected)" : ""), Math.round((r[i] ?? 0) * 1000)]),
    ];
    const csv = rows.map((row) => row.map((c) => (/[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : String(c))).join(",")).join("\n");
    try {
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      const a = document.createElement("a");
      a.href = url; a.download = `avenor-${label}-${YEAR}.csv`; a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { /* a sandboxed preview may block downloads: the toast still confirms */ }
    setExported(true);
    window.setTimeout(() => setExported(false), 1600);
    toast(`Exported avenor-${label}-${YEAR}.csv`);
  };
  return (
    <div className="flex flex-col gap-4">
      <motion.div className="flex flex-wrap items-center justify-between gap-2.5" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.15 }}>
        <div className="max-sm:flex-1 max-sm:[&>div]:w-full">
          <Segmented tabs label="Money source" items={SCOPES} value={scope} onChange={setScope} />
        </div>
        <p className="cb-faint flex items-center gap-1.5 text-[12.5px] max-md:hidden"><Clock size={15} aria-hidden="true" />October {YEAR}, month to date</p>
        <div className="flex gap-2 max-sm:w-full">
          <button type="button" className="cb-btn max-sm:flex-1" onClick={() => onGo("claims")}><ReceiptText size={16} aria-hidden="true" />Open claims</button>
          <button type="button" className="cb-btn cb-btn-ink max-sm:flex-1" onClick={doExport}>
            <motion.span key={String(exported)} initial={{ scale: 0.72 }} animate={{ scale: 1 }} transition={{ duration: 0.55, ease: BACK }} className="inline-flex">
              {exported ? <Check size={16} aria-hidden="true" /> : <Download size={16} aria-hidden="true" />}
            </motion.span>
            Export
          </button>
        </div>
      </motion.div>

      <div className="@container" role="tabpanel" aria-label={SCOPES.find((s) => s.id === scope)?.label}>
        <div className="grid grid-cols-12 gap-4 max-sm:gap-3">
          <section aria-label="Key figures" className="col-span-12 grid grid-cols-2 gap-4 max-sm:gap-2.5 @[760px]:grid-cols-4">
            <KpiTile i={0} tone="sky" label="Saved this year" tip="Money kept in your pocket: refunds recovered plus cancelled subscriptions you no longer pay." value={live ? lk!.saved : k.saved} format={money} delta={k.savedD} caption={live ? lk!.captions[0] : undefined} more="See claims" onMore={() => onGo("claims")}>
              <MiniBars values={last3} delay={0.45} />
            </KpiTile>
            <KpiTile i={1} tone="mint" label="Refunds recovered" tip="Cash refunded back to you from merchants this month." value={live ? lk!.recovered : k.recovered} format={money} delta={k.recoveredD} caption={live ? lk!.captions[1] : undefined} more="See claims" onMore={() => onGo("claims")}>
              <Spark scope={scope} delay={0.45} />
            </KpiTile>
            <KpiTile i={2} tone="lemon" label="Active subscriptions" tip="Subscriptions Avenor is watching for silent price hikes." value={live ? lk!.subs : k.subs} format={num} delta={k.subsD} caption={live ? lk!.captions[2] : undefined} more={live ? "See subscriptions" : "See claims"} onMore={() => onGo(live ? "subscriptions" : "claims")}>
              <MiniRing share={Math.min(1, (live ? lk!.subs : k.subs) / SUBS_TARGET[scope])} delay={0.45} />
            </KpiTile>
            <KpiTile i={3} tone="coral" label="Success rate" tip="Share of filed claims that merchants approved." value={live ? lk!.success : k.success} format={(n) => pct(n, 0)} delta={k.successD} points caption={live ? lk!.captions[3] : undefined} more="See claims" onMore={() => onGo("claims")}>
              <Equaliser values={EQ[scope]} delay={0.45} />
            </KpiTile>
          </section>

          <Land i={1} className="cb-ocean col-span-12 flex flex-col p-5 max-sm:p-4 @[700px]:grid @[700px]:grid-cols-2 @[700px]:items-center @[700px]:gap-x-6 @[1100px]:col-span-4 @[1100px]:flex" label="Recovery score">
            <header className="mb-3.5 flex min-h-8 items-center @[700px]:col-span-2"><h2 className="flex items-center gap-1.5 text-[15px] font-semibold">Recovery score <InfoDot text="A score out of 100 from how much Avenor caught, filed and recovered versus what slipped through." /></h2></header>
            <Gauge score={live ? lk!.score : k.score} scoreD={k.scoreD} showDelta={!live} />
            <div className="flex flex-col @[1100px]:contents">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={(live ? lk!.note : k.note)[0]} className="mt-4 grid gap-1" aria-live="polite" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6, transition: { duration: 0.2 } }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}>
                  <h3 className="text-sm font-semibold">{(live ? lk!.note : k.note)[0]}</h3>
                  <p className="cb-muted text-[12.5px]">{(live ? lk!.note : k.note)[1]}</p>
                </motion.div>
              </AnimatePresence>
              <button type="button" onClick={() => onGo("claims")} className="mt-auto inline-flex items-center gap-1.5 self-start pt-3.5 text-[12.5px] font-semibold underline decoration-[var(--cb-line-2)] underline-offset-[3px] hover:decoration-current">
                Review pending claims <ArrowRight size={14} aria-hidden="true" />
              </button>
            </div>
          </Land>

          <Land i={2} className="cb-pane col-span-12 p-5 max-sm:p-4 @[1100px]:col-span-8" label="Money recovered">
            <RecoveryChart scope={scope} live={live} series={live ? { cur: monthlyRecoveredK(liveClaims!, scope, YEAR), prev: monthlyRecoveredK(liveClaims!, scope, YEAR - 1) } : undefined} />
          </Land>

          <Land i={3} className="cb-pane col-span-12 p-5 max-sm:p-4 @[1100px]:col-span-7" label="Detections by time">
            <Heatmap scope={scope} grid={live ? detectionsGrid(liveClaims!, scope) : undefined} />
          </Land>

          <Land i={4} className="cb-pane col-span-12 p-5 max-sm:p-4 @[1100px]:col-span-5" label={live ? "Claims by type" : "Detections by type"}>
            <Donut scope={scope} live={liveSplit} />
          </Land>
        </div>
      </div>
    </div>
  );
}

/* =========================================================================
   Claims view + sheet
   ========================================================================= */
type ClaimTab = "all" | ClaimStatus;
const CLAIM_TABS: { id: ClaimTab; label: string }[] = [
  { id: "all", label: "All" }, { id: "DETECTED", label: "Detected" }, { id: "POLICY_CHECKED", label: "Policy checked" },
  { id: "PENDING_APPROVAL", label: "Pending" }, { id: "SUBMITTED", label: "Submitted" }, { id: "RESOLVED", label: "Resolved" },
];
const TYPE_FILTERS: ("all" | ClaimType)[] = ["all", "PRICE_HIKE", "REFUND", "DUPLICATE", "CANCELLATION"];
const TYPE_FILTER_LABEL: Record<"all" | ClaimType, string> = { all: "All types", ...TYPE_LABEL };

function StatusDot({ s }: { s: ClaimStatus }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[12.5px] font-medium">
      <span className="h-2 w-2 rounded-full" style={{ background: STATUS_DOT[s] }} aria-hidden="true" />
      {STATUS_LABEL[s]}
    </span>
  );
}

function ClaimsView({ claims, onOpen, onScan }: { claims: Claim[]; onOpen: (id: string) => void; onScan?: () => void }) {
  const [tab, setTab] = useState<ClaimTab>("all");
  const [ty, setTy] = useState<"all" | ClaimType>("all");
  const [q, setQ] = useState("");
  const [scanning, setScanning] = useState(false);
  const runScan = () => {
    if (scanning || !onScan) return;
    setScanning(true);
    onScan();
    // The scan runs in the background and new claims arrive via polling; keep the
    // button in its "working" state long enough to cover that window.
    window.setTimeout(() => setScanning(false), 6000);
  };
  const counts = useMemo(() => {
    const c: Partial<Record<ClaimTab, number>> = { all: claims.length };
    (["DETECTED", "POLICY_CHECKED", "PENDING_APPROVAL", "SUBMITTED", "RESOLVED"] as ClaimStatus[]).forEach((s) => { c[s] = claims.filter((x) => x.status === s).length; });
    return c;
  }, [claims]);
  const shown = claims.filter((c) =>
    (tab === "all" || c.status === tab) && (ty === "all" || c.type === ty) &&
    (!q.trim() || `${c.id} ${c.merchant} ${TYPE_LABEL[c.type]}`.toLowerCase().includes(q.trim().toLowerCase())));
  const pending = claims.filter((c) => c.status === "PENDING_APPROVAL");
  const resolved = claims.filter((c) => c.status === "RESOLVED");
  const openAmt = claims.filter(isOpen).reduce((s, c) => s + c.amount, 0);
  const stats = [
    { label: "Pending your approval", value: pending.length, f: num, meta: `${money(pending.reduce((s, c) => s + c.amount, 0))} awaiting a decision` },
    { label: "Open claims", value: claims.filter(isOpen).length, f: num, meta: `${money(openAmt)} in flight` },
    { label: "Resolved this month", value: resolved.length, f: num, meta: `${money(resolved.reduce((s, c) => s + c.amount, 0))} recovered` },
    { label: "Average claim", value: avgRefund(claims), f: money2, meta: "Across all merchants" },
  ];
  return (
    <div className="flex flex-col gap-4">
      <section aria-label="Claim figures" className="grid grid-cols-2 gap-4 max-sm:gap-2.5 xl:grid-cols-4">
        {stats.map((s, i) => (
          <motion.div
            key={s.label}
            className={`${i === 0 ? "cb-tile cb-sky" : "cb-pane"} grid min-w-0 content-start gap-1.5 rounded-[22px] px-5 py-[18px] max-sm:p-4`}
            initial={{ opacity: 0, y: 26, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.9, ease: EXPO, delay: 0.1 + i * 0.07 }}
          >
            <p className="cb-muted text-[12.5px] font-semibold">{s.label}</p>
            <p className="text-[26px] font-semibold leading-[1.1] tracking-[-0.025em] max-sm:text-[22px]"><Count value={s.value} format={s.f} duration={1.1} delay={0.3} /></p>
            <p className="cb-faint truncate text-[12.5px]">{s.meta}</p>
          </motion.div>
        ))}
      </section>

      <motion.div className="grid gap-3" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.3 }}>
        <div className="cb-noscroll -m-[3px] overflow-x-auto p-[3px]">
          <div className="min-w-max">
            <Segmented tabs label="Claim status" items={CLAIM_TABS} value={tab} onChange={setTab} counts={counts} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Claim type">
            {TYPE_FILTERS.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={ty === id}
                onClick={() => setTy(id)}
                className={`h-8 rounded-full px-[13px] text-[12.5px] font-semibold transition-colors ${ty === id ? "bg-[var(--cb-pill)] text-[var(--cb-on-pill)]" : "cb-muted bg-[var(--cb-glass-2)] shadow-[inset_0_0_0_1px_var(--cb-line)] hover:text-[var(--cb-text)]"}`}
              >
                {TYPE_FILTER_LABEL[id]}
              </button>
            ))}
          </div>
          <label className="relative ml-auto min-w-0 flex-[1_1_200px] sm:max-w-[300px]">
            <span className="sr-only">Search claims</span>
            <Search size={16} className="cb-faint pointer-events-none absolute left-[13px] top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input className="cb-input rounded-full pl-9 max-md:text-base" placeholder="Claim, merchant or type" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          {onScan && (
            <button type="button" onClick={runScan} disabled={scanning} className="cb-btn cb-btn-ink cb-btn-sm disabled:opacity-80 disabled:cursor-progress" title="Pull your bank statement and check for price hikes & duplicate charges">
              {scanning ? <><Loader2 size={15} className="animate-spin" aria-hidden="true" />Syncing…</> : <><Radar size={15} aria-hidden="true" />Sync bank</>}
            </button>
          )}
        </div>
      </motion.div>

      <Land i={4} className="cb-pane overflow-hidden" label="Claims">
        <div className="cb-scroll overflow-x-auto">
          <table className="w-full border-collapse text-[13.5px]">
            <thead>
              <tr className="cb-muted bg-[var(--cb-surface-2)] text-left text-xs">
                <th scope="col" className="whitespace-nowrap border-b border-[var(--cb-line)] py-2.5 pl-5 pr-3.5 font-semibold max-sm:pl-4">Claim</th>
                <th scope="col" className="whitespace-nowrap border-b border-[var(--cb-line)] px-3.5 py-2.5 font-semibold">Merchant</th>
                <th scope="col" className="whitespace-nowrap border-b border-[var(--cb-line)] px-3.5 py-2.5 font-semibold max-md:hidden">Detected</th>
                <th scope="col" className="whitespace-nowrap border-b border-[var(--cb-line)] px-3.5 py-2.5 font-semibold max-lg:hidden">Type</th>
                <th scope="col" className="whitespace-nowrap border-b border-[var(--cb-line)] px-3.5 py-2.5 text-right font-semibold">Amount</th>
                <th scope="col" className="whitespace-nowrap border-b border-[var(--cb-line)] py-2.5 pl-3.5 pr-5 font-semibold max-sm:hidden">Status</th>
              </tr>
            </thead>
            <tbody key={`${tab}-${ty}`}>
              {shown.map((c, i) => (
                <motion.tr
                  key={c.id}
                  tabIndex={0}
                  aria-label={`Claim ${c.id}, ${c.merchant}, ${STATUS_LABEL[c.status]}`}
                  onClick={() => onOpen(c.id)}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(c.id); } }}
                  className="cb-row cursor-pointer border-b border-[var(--cb-line)] last:border-b-0 focus-visible:outline-offset-[-2px]"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1], delay: Math.min(i, 10) * 0.035 + 0.1 }}
                >
                  <td className="h-[52px] whitespace-nowrap py-1.5 pl-5 pr-3.5 font-semibold tracking-[.01em] max-sm:pl-4">{c.id}</td>
                  <td className="whitespace-nowrap px-3.5 py-1.5">
                    <span className="flex items-center gap-2.5 leading-[1.3]">
                      <span className="cb-thumb h-8 w-8 rounded-[10px] text-[12px]" style={{ ["--h" as string]: String(c.hue) } as CSSProperties} aria-hidden="true">{initialsOf(c.merchant)}</span>
                      <span className="min-w-0"><b className="block font-semibold">{c.merchant}</b><small className="cb-faint block text-xs md:hidden">{TYPE_LABEL[c.type]}</small></span>
                    </span>
                  </td>
                  <td className="cb-muted whitespace-nowrap px-3.5 py-1.5 max-md:hidden">{relTime(c.detected)}</td>
                  <td className="whitespace-nowrap px-3.5 py-1.5 max-lg:hidden"><span className="cb-muted">{TYPE_LABEL[c.type]}</span></td>
                  <td className="whitespace-nowrap px-3.5 py-1.5 text-right font-semibold">{money(c.amount)}<span className="block text-left sm:hidden"><StatusDot s={c.status} /></span></td>
                  <td className="whitespace-nowrap py-1.5 pl-3.5 pr-5 max-sm:hidden"><StatusDot s={c.status} /></td>
                </motion.tr>
              ))}
            </tbody>
          </table>
          {!shown.length && (
            claims.length === 0 ? (
              <div className="grid place-items-center gap-2.5 px-4 py-16 text-center">
                <span className="grid h-14 w-14 place-items-center rounded-2xl bg-[var(--cb-primary-soft)] text-[var(--cb-primary-ink)]"><Radar size={26} aria-hidden="true" /></span>
                <b className="text-[16px] font-semibold">Avenor is on watch</b>
                <p className="cb-muted max-w-[22rem] text-[13.5px] leading-[1.5]">No claims yet. As soon as a price hike, forgotten trial or refundable charge turns up, it&apos;ll appear here for you to approve.</p>
              </div>
            ) : (
              <div className="cb-muted grid place-items-center gap-1.5 px-4 py-14 text-center">
                <b className="font-semibold text-[var(--cb-text)]">No claims here</b>
                <span>Try another status or clear the search.</span>
              </div>
            )
          )}
        </div>
      </Land>
    </div>
  );
}

function Sheet({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!open) return;
    back.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const t = window.setTimeout(() => closeRef.current?.focus(), 60);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { window.clearTimeout(t); window.removeEventListener("keydown", onKey); back.current?.focus(); };
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[70]">
          <motion.div className="absolute inset-0 bg-[rgba(14,24,32,.28)] backdrop-blur-[6px] [.cb[data-theme=dark]_&]:bg-black/60" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }} onClick={onClose} />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={typeof title === "string" ? title : "Details"}
            className="cb-float absolute bottom-3 right-3 top-3 flex w-[min(460px,calc(100vw-24px))] flex-col overflow-hidden rounded-[28px] max-sm:inset-0 max-sm:w-full max-sm:rounded-none"
            initial={{ x: "105%" }}
            animate={{ x: 0 }}
            exit={{ x: "105%" }}
            transition={{ duration: 0.55, ease: EXPO }}
          >
            <div className="flex items-center gap-2.5 border-b border-[var(--cb-line)] px-[22px] py-5">
              <h2 className="text-[22px] font-bold tracking-[-0.02em]">{title}</h2>
              <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="cb-muted ml-auto grid h-9 w-9 place-items-center rounded-full transition-colors hover:bg-[var(--cb-well)] hover:text-[var(--cb-text)]"><X size={18} aria-hidden="true" /></button>
            </div>
            <div className="cb-scroll grid flex-1 content-start gap-[18px] overflow-y-auto p-[22px]">{children}</div>
            {footer && <div className="flex items-center justify-end gap-2 border-t border-[var(--cb-line)] px-[22px] py-3.5 max-sm:pb-[max(14px,env(safe-area-inset-bottom))]">{footer}</div>}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

function ClaimSheet({ claim, onClose, onApprove, onReject, onCancel, onAdvance }: { claim: Claim | null; onClose: () => void; onApprove: (id: string) => void; onReject: (id: string) => void; onCancel: (id: string) => void; onAdvance: (id: string) => void }) {
  const [held, setHeld] = useState<Claim | null>(claim);
  useEffect(() => { if (claim) setHeld(claim); }, [claim]);
  const c = claim ?? held;
  const rejected = c?.status === "REJECTED";
  const reach = c ? (rejected ? 1 : FLOW.indexOf(c.status)) : 0;

  // Which action is in flight, so its button can show a spinner. The verdict
  // (and the executor) run on the backend and can take tens of seconds, so the
  // button must clearly read as "working" rather than look dead.
  const [pending, setPending] = useState<null | "approve" | "reject" | "cancel" | "advance">(null);
  // The action landed once the claim's status changes (polling picks it up) — or
  // a different claim opened. Either way, stop spinning.
  useEffect(() => { setPending(null); }, [c?.status, c?.id]);
  // Failsafe: if the backend stalls or the verdict fails (claim stays put),
  // re-enable the button after a while so it can be retried.
  useEffect(() => {
    if (!pending) return;
    const t = setTimeout(() => setPending(null), 90000);
    return () => clearTimeout(t);
  }, [pending]);
  const act = (kind: "approve" | "reject" | "cancel" | "advance", fn: (id: string) => void) => {
    if (!c || pending) return;
    setPending(kind);
    fn(c.id);
  };
  const busy = pending !== null;
  const spin = <Loader2 size={16} className="animate-spin" aria-hidden="true" />;

  let footer: ReactNode = null;
  if (c) {
    if (c.status === "PENDING_APPROVAL") {
      footer = (
        <>
          <button type="button" className="cb-btn cb-btn-ghost cb-btn-sm disabled:opacity-60 disabled:pointer-events-none" disabled={busy} onClick={() => act("reject", onReject)}>
            {pending === "reject" ? <>{spin}Rejecting…</> : "Reject"}
          </button>
          {c.type === "PRICE_HIKE" && (
            <button type="button" className="cb-btn cb-btn-sm disabled:opacity-60 disabled:pointer-events-none" style={{ color: "var(--cb-down)", borderColor: "color-mix(in srgb, var(--cb-down) 40%, transparent)" }} disabled={busy} onClick={() => act("cancel", onCancel)}>
              {pending === "cancel" ? <>{spin}Cancelling…</> : <><Ban size={16} aria-hidden="true" />Cancel subscription</>}
            </button>
          )}
          <button type="button" className="cb-btn cb-btn-up disabled:opacity-80 disabled:cursor-progress" disabled={busy} onClick={() => act("approve", onApprove)}>
            {pending === "approve" ? <>{spin}Filing…</> : <><Check size={16} aria-hidden="true" />{c.type === "PRICE_HIKE" ? "Dispute" : "Approve & file"}</>}
          </button>
        </>
      );
    } else if (c.status === "DETECTED" || c.status === "POLICY_CHECKED") {
      const label = c.status === "DETECTED" ? "Run policy check" : "Send for approval";
      const busyLabel = c.status === "DETECTED" ? "Checking policy…" : "Working…";
      footer = (
        <button type="button" className="cb-btn cb-btn-ink disabled:opacity-80 disabled:cursor-progress" disabled={busy} onClick={() => act("advance", onAdvance)}>
          {pending === "advance" ? <>{spin}{busyLabel}</> : label}
        </button>
      );
    } else if (c.status === "SUBMITTED") {
      // The executor files with the merchant on its own — this is informational.
      footer = (
        <button type="button" className="cb-btn cb-btn-ink disabled:opacity-80 disabled:cursor-progress" disabled aria-live="polite">
          {spin}Filing with the merchant…
        </button>
      );
    } else {
      footer = <button type="button" className="cb-btn cb-btn-ink" onClick={onClose}>Done</button>;
    }
  }
  return (
    <Sheet open={!!claim} onClose={onClose} title={c ? `Claim ${c.id}` : "Claim"} footer={footer}>
      {c && (
        <>
          <div className="cb-faint flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
            <StatusDot s={c.status} /><span>Detected {relTime(c.detected)}</span>
            <span className="inline-flex items-center gap-1.5">{TYPE_LABEL[c.type]}</span>
          </div>

          <div className="flex items-center gap-3">
            <span className="cb-thumb h-11 w-11 rounded-[13px] text-[14px]" style={{ ["--h" as string]: String(c.hue) } as CSSProperties} aria-hidden="true">{initialsOf(c.merchant)}</span>
            <div className="min-w-0">
              <b className="block text-[17px] font-bold tracking-[-0.01em]">{c.merchant}</b>
              <span className="cb-faint text-[12.5px]">Estimated value <b className="text-[var(--cb-text)]">{money(c.amount)}</b></span>
            </div>
          </div>

          {rejected ? (
            <div className="flex items-start gap-2.5 rounded-[14px] bg-[var(--cb-down-soft)] p-3.5 text-[13px]" style={{ color: "var(--cb-down)" }}>
              <TriangleAlert size={16} className="mt-px flex-none" aria-hidden="true" />
              <span><b className="font-semibold">Not eligible.</b> The policy did not support this claim, so Avenor did not file it.</span>
            </div>
          ) : (
            <ol className="relative m-0 grid list-none grid-cols-5 p-0" aria-label={`Progress: ${STATUS_LABEL[c.status]}`}>
              <span className="cb-well absolute left-[10%] right-[10%] top-[13px] h-[3px] rounded-full" aria-hidden="true">
                <motion.span className="block h-full origin-left rounded-full bg-[var(--cb-primary)]" initial={{ scaleX: 0 }} animate={{ scaleX: Math.max(0, reach) / 4 }} transition={{ duration: 0.8, ease: EXPO, delay: 0.25 }} />
              </span>
              {FLOW.map((s, i) => {
                const done = i <= reach;
                return (
                  <li key={s} className="relative grid justify-items-center gap-1.5 text-center" aria-current={i === reach ? "step" : undefined}>
                    <motion.span
                      className={`grid h-7 w-7 place-items-center rounded-full text-[11px] font-bold ${done ? "bg-[var(--cb-pill)] text-[var(--cb-on-pill)]" : "bg-[var(--cb-surface)] shadow-[inset_0_0_0_1.5px_var(--cb-line-2)] cb-faint"}`}
                      initial={false}
                      animate={{ scale: i === reach ? [0.7, 1.12, 1] : 1 }}
                      transition={{ duration: 0.6, ease: BACK, delay: 0.25 + i * 0.08 }}
                    >
                      {done ? <Check size={14} strokeWidth={2.6} aria-hidden="true" /> : i + 1}
                    </motion.span>
                    <span className={`text-[10.5px] leading-tight ${i === reach ? "font-semibold" : "cb-faint"}`}>{STATUS_LABEL[s]}</span>
                  </li>
                );
              })}
            </ol>
          )}

          <section className="grid gap-2.5 border-t border-[var(--cb-line)] pt-[18px]" aria-label="What happened">
            <h3 className="text-[15px] font-semibold">What Avenor found</h3>
            <p className="cb-muted text-[13px] leading-[1.5]">{c.detail}</p>
          </section>

          {c.citation ? (
            <section className="grid gap-2.5" aria-label="Policy citation">
              <h3 className="flex items-center gap-1.5 text-[15px] font-semibold"><ShieldCheck size={16} aria-hidden="true" className="text-[var(--cb-primary-ink)]" />Grounded in policy</h3>
              <blockquote className="cb-well rounded-[14px] border-l-[3px] border-[var(--cb-primary)] p-3.5 text-[13px] italic leading-[1.5]">“{c.citation}”</blockquote>
              <p className="cb-faint text-[12px]">Avenor only files a claim the merchant&apos;s own policy supports — and shows you the exact clause.</p>
            </section>
          ) : (
            <section className="grid gap-2.5" aria-label="Policy citation">
              <h3 className="flex items-center gap-1.5 text-[15px] font-semibold"><ShieldCheck size={16} aria-hidden="true" className="text-[var(--cb-faint)]" />Policy check pending</h3>
              <p className="cb-faint text-[13px]">Avenor hasn&apos;t verified this against the merchant&apos;s policy yet. Run the policy check to see the grounding clause.</p>
            </section>
          )}

          <section className="grid gap-3 border-t border-[var(--cb-line)] pt-[18px]" aria-label="Activity">
            <h3 className="text-[15px] font-semibold">Activity</h3>
            <ol className="m-0 grid list-none gap-3 p-0">
              <AnimatePresence initial={false}>
                {[...c.history].reverse().map((h) => (
                  <motion.li key={h.status} layout className="flex gap-3" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}>
                    <span className="mt-1.5 h-2 w-2 flex-none rounded-full" style={{ background: STATUS_DOT[h.status] }} aria-hidden="true" />
                    <span className="grid"><b className="text-[13.5px] font-semibold">{STATUS_LABEL[h.status]}</b><small className="cb-faint text-xs">{relTime(h.ago)} · {h.by}</small></span>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ol>
          </section>
        </>
      )}
    </Sheet>
  );
}

/* =========================================================================
   Subscriptions view
   ========================================================================= */
function SubscriptionsView({ subs }: { subs: Sub[] }) {
  const [q, setQ] = useState("");
  const active = subs.filter((s) => s.status === "ACTIVE");
  const monthlyTotal = active.reduce((s, x) => s + monthly(x), 0);
  const shown = subs.filter((s) => !q.trim() || s.merchant.toLowerCase().includes(q.trim().toLowerCase()));
  const stats = [
    { label: "Watching", value: active.length, f: num, meta: "subscriptions monitored" },
    { label: "Monthly outlay", value: monthlyTotal, f: money2, meta: "across active plans" },
    { label: "Yearly outlay", value: monthlyTotal * 12, f: money, meta: "what they cost you a year" },
  ];
  return (
    <div className="flex flex-col gap-4">
      <section aria-label="Subscription figures" className="grid grid-cols-2 gap-4 max-sm:gap-2.5 sm:grid-cols-3">
        {stats.map((s, i) => (
          <motion.div
            key={s.label}
            className={`${i === 0 ? "cb-tile cb-mint" : "cb-pane"} grid min-w-0 content-start gap-1.5 rounded-[22px] px-5 py-[18px] max-sm:p-4`}
            initial={{ opacity: 0, y: 26, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.9, ease: EXPO, delay: 0.1 + i * 0.07 }}
          >
            <p className="cb-muted text-[12.5px] font-semibold">{s.label}</p>
            <p className="text-[26px] font-semibold leading-[1.1] tracking-[-0.025em] max-sm:text-[22px]"><Count value={s.value} format={s.f} duration={1.1} delay={0.3} /></p>
            <p className="cb-faint truncate text-[12.5px]">{s.meta}</p>
          </motion.div>
        ))}
      </section>

      <motion.label className="relative max-w-[320px]" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.3 }}>
        <span className="sr-only">Search subscriptions</span>
        <Search size={16} className="cb-faint pointer-events-none absolute left-[13px] top-1/2 -translate-y-1/2" aria-hidden="true" />
        <input className="cb-input rounded-full pl-9 max-md:text-base" placeholder="Search merchant" value={q} onChange={(e) => setQ(e.target.value)} />
      </motion.label>

      <Land i={2} className="cb-pane overflow-hidden" label="Subscriptions">
        <div className="cb-scroll overflow-x-auto">
          <table className="w-full border-collapse text-[13.5px]">
            <thead>
              <tr className="cb-muted bg-[var(--cb-surface-2)] text-left text-xs">
                <th scope="col" className="whitespace-nowrap border-b border-[var(--cb-line)] py-2.5 pl-5 pr-3.5 font-semibold max-sm:pl-4">Merchant</th>
                <th scope="col" className="whitespace-nowrap border-b border-[var(--cb-line)] px-3.5 py-2.5 text-right font-semibold">Price</th>
                <th scope="col" className="whitespace-nowrap border-b border-[var(--cb-line)] px-3.5 py-2.5 font-semibold max-sm:hidden">Per month</th>
                <th scope="col" className="whitespace-nowrap border-b border-[var(--cb-line)] py-2.5 pl-3.5 pr-5 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody key={q}>
              {shown.map((s, i) => (
                <motion.tr key={s.id} className="border-b border-[var(--cb-line)] last:border-b-0" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1], delay: Math.min(i, 10) * 0.035 + 0.1 }}>
                  <td className="h-[52px] whitespace-nowrap py-1.5 pl-5 pr-3.5 max-sm:pl-4">
                    <span className="flex items-center gap-2.5">
                      <span className="cb-thumb h-8 w-8 rounded-[10px] text-[12px]" style={{ ["--h" as string]: String(s.hue) } as CSSProperties} aria-hidden="true">{initialsOf(s.merchant)}</span>
                      <b className="font-semibold">{s.merchant}</b>
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3.5 py-1.5 text-right font-semibold">{money2(s.amount)}<span className="cb-faint font-normal"> {CYCLE_LABEL[s.cycle]}</span></td>
                  <td className="cb-muted whitespace-nowrap px-3.5 py-1.5 max-sm:hidden">{money2(monthly(s))}</td>
                  <td className="whitespace-nowrap py-1.5 pl-3.5 pr-5">
                    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[12.5px] font-medium">
                      <span className="h-2 w-2 rounded-full" style={{ background: SUB_STATUS_DOT[s.status] }} aria-hidden="true" />{SUB_STATUS_LABEL[s.status]}
                    </span>
                  </td>
                </motion.tr>
              ))}
            </tbody>
          </table>
          {!shown.length && (
            <div className="grid place-items-center gap-2.5 px-4 py-16 text-center">
              <span className="grid h-14 w-14 place-items-center rounded-2xl bg-[var(--cb-primary-soft)] text-[var(--cb-primary-ink)]"><Wallet size={26} aria-hidden="true" /></span>
              <b className="text-[16px] font-semibold">{subs.length ? "No matches" : "No subscriptions yet"}</b>
              <p className="cb-muted max-w-[22rem] text-[13.5px] leading-[1.5]">{subs.length ? "Try a different merchant name." : "Connect a bank or inbox feed and Avenor will start watching your subscriptions for silent price hikes."}</p>
            </div>
          )}
        </div>
      </Land>
    </div>
  );
}

const agoMin = (iso: string) => Math.max(0, (Date.now() - Date.parse(iso)) / 60000);

/* =========================================================================
   Settings — connected data sources, account, appearance. Real state: the
   connection cards reflect the backend, and disconnecting stops that feed.
   ========================================================================= */
const CONN_META: Record<ConnProvider, { icon: LucideIcon; name: string; blurb: string }> = {
  bank: { icon: Landmark, name: "Bank", blurb: "Reads your statement to find charges, hikes and duplicates." },
  email: { icon: Mail, name: "Email", blurb: "Reads receipts & notices to find subscriptions and free trials." },
};

function SettingsView({ connections, onToggleConnection, onSync, syncing, userName, theme, onToggleTheme, onLogout }: {
  connections: Conn[]; onToggleConnection?: (id: number, connected: boolean) => void;
  onSync?: () => void; syncing?: boolean; userName: string;
  theme: AvenorTheme; onToggleTheme: () => void; onLogout?: () => void;
}) {
  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="cb-muted text-[12.5px] font-semibold">Connections</p>
            <p className="text-[15px] tracking-[-0.01em]">The sources Avenor watches on your behalf.</p>
          </div>
          {onSync && (
            <button type="button" onClick={onSync} disabled={syncing} className="cb-btn cb-btn-ink cb-btn-sm disabled:opacity-80 disabled:cursor-progress">
              {syncing ? <><Loader2 size={15} className="animate-spin" aria-hidden="true" />Syncing…</> : <><RefreshCw size={15} aria-hidden="true" />Sync all</>}
            </button>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {connections.map((c, i) => {
            const meta = CONN_META[c.provider];
            return (
              <Land key={c.id} i={i + 1} className="cb-pane flex flex-col gap-3 p-4" label={meta.name}>
                <div className="flex items-start gap-3">
                  <span className="cb-well grid h-10 w-10 flex-none place-items-center rounded-[13px] text-[var(--cb-primary)]"><meta.icon size={19} aria-hidden="true" /></span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <b className="text-[14.5px] font-semibold">{meta.name}</b>
                      <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold" style={{ color: c.connected ? "var(--cb-up)" : "var(--cb-faint)" }}>
                        <span className="h-1.5 w-1.5 rounded-full" style={{ background: c.connected ? "var(--cb-up)" : "var(--cb-faint)" }} aria-hidden="true" />
                        {c.connected ? "Connected" : "Disconnected"}
                      </span>
                    </div>
                    <p className="cb-muted truncate text-[12.5px]">{c.label}</p>
                  </div>
                </div>
                <p className="cb-faint text-[12px] leading-[1.5]">{meta.blurb}</p>
                <div className="mt-auto flex items-center justify-between gap-2 pt-1">
                  <small className="cb-faint text-xs">{c.connected ? (c.lastSyncedAt ? `Synced ${relTime(agoMin(c.lastSyncedAt))}` : "Not synced yet") : "Paused"}</small>
                  <button type="button" onClick={() => onToggleConnection?.(c.id, !c.connected)} className={`cb-btn cb-btn-sm ${c.connected ? "cb-btn-ghost" : "cb-btn-ink"}`}>
                    {c.connected ? "Disconnect" : "Connect"}
                  </button>
                </div>
              </Land>
            );
          })}
          {!connections.length && (
            <div className="cb-pane grid place-items-center gap-1 p-8 text-center sm:col-span-2">
              <p className="text-[14px] font-semibold">No sources linked yet</p>
              <p className="cb-muted text-[12.5px]">Run a sync and Avenor will link your bank and email automatically.</p>
            </div>
          )}
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2">
        <Land i={3} className="cb-pane flex items-center justify-between gap-3 p-4" label="Account">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar m={{ initials: initialsOf(userName) || "AM", name: userName, hue: 206 }} size={38} ring />
            <div className="min-w-0">
              <b className="block truncate text-[14.5px] font-semibold">{userName}</b>
              <small className="cb-faint text-xs">Signed in</small>
            </div>
          </div>
          {onLogout && (
            <button type="button" onClick={onLogout} className="cb-btn cb-btn-ghost cb-btn-sm"><LogOut size={15} aria-hidden="true" />Log out</button>
          )}
        </Land>
        <Land i={4} className="cb-pane flex items-center justify-between gap-3 p-4" label="Appearance">
          <div className="min-w-0">
            <b className="block text-[14.5px] font-semibold">Theme</b>
            <small className="cb-faint text-xs">{theme === "dark" ? "Dark" : "Light"} mode</small>
          </div>
          <button type="button" onClick={onToggleTheme} className="cb-btn cb-btn-ghost cb-btn-sm">
            {theme === "dark" ? <><Sun size={15} aria-hidden="true" />Light</> : <><Moon size={15} aria-hidden="true" />Dark</>}
          </button>
        </Land>
      </section>
    </div>
  );
}

type View = "dashboard" | "claims" | "subscriptions" | "settings";

interface NavItem { id: View; label: string; icon: LucideIcon }
const PAGES: Record<View, NavItem> = {
  dashboard: { id: "dashboard", label: "Dashboard", icon: LayoutGrid },
  claims: { id: "claims", label: "Claims", icon: ReceiptText },
  subscriptions: { id: "subscriptions", label: "Subscriptions", icon: Wallet },
  settings: { id: "settings", label: "Settings", icon: Settings },
};
const TITLES: Record<View, string> = { dashboard: "Dashboard", claims: "Claims", subscriptions: "Subscriptions", settings: "Settings" };

export default function AvenorDashboard({
  brandName: brandProp = "Avenor",
  userName: userProp = "Alex Morgan",
  palette: paletteProp = "ocean",
  theme: themeProp = "light",
  className = "",
  claims: claimsProp,
  onApprove,
  onReject,
  onCancel,
  onAdvance,
  onLogout,
  onScan,
  subscriptions: subsProp,
  notifications: notifProp,
  onMarkNotifRead,
  onMarkAllNotifsRead,
  connections: connProp,
  onToggleConnection,
}: AvenorDashboardProps) {
  const controlled = claimsProp !== undefined;
  const subs = subsProp ?? SEED_SUBS;
  const notifs = notifProp ?? [];
  const conns = connProp ?? [];
  const watchedCount = subs.filter((s) => s.status === "ACTIVE").length;
  const rootRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const [theme, setTheme] = useState<AvenorTheme>(themeProp);
  const [palette] = useState<AvenorPalette>(paletteProp);
  const [userName] = useState(userProp);
  const [brandName] = useState(brandProp);
  const [view, setView] = useState<View>("dashboard");
  const [localClaims, setClaims] = useState<Claim[]>(SEED_CLAIMS);
  const claims = controlled ? claimsProp : localClaims;
  const [openClaim, setOpenClaim] = useState<string | null>(null);
  const [bell, setBell] = useState(false);
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  const [live, setLive] = useState(controlled ? watchedCount : 38);

  const team: Member[] = useMemo(() => [
    { initials: initialsOf(userName) || "AM", name: userName, hue: 206 },
    { initials: "JO", name: "Jordan Okafor", hue: 162 },
    { initials: "AP", name: "Ana Petrova", hue: 12 },
  ], [userName]);

  useEffect(() => {
    // Live mode: the "watched" counter reflects active subscriptions.
    if (controlled) { setLive(watchedCount); return; }
    let seed = 172;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const t = window.setInterval(() => setLive((n) => Math.max(34, Math.min(44, n + Math.round((rand() - 0.5) * 2)))), 3200);
    return () => window.clearInterval(t);
  }, [controlled, watchedCount]);

  const toast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, text }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2800);
  }, []);

  const go = useCallback((v: View) => {
    setView(v);
    setBell(false);
    mainRef.current?.scrollTo({ top: 0 });
  }, []);

  const toggleTheme = () => setTheme((t) => (t === "dark" ? "light" : "dark"));

  const setStatus = useCallback((id: string, next: ClaimStatus, by: string, note?: string) => {
    setClaims((cs) => cs.map((c) => (c.id === id ? { ...c, status: next, history: [...c.history, { status: next, ago: 0, by }] } : c)));
    if (note) window.setTimeout(() => toast(note), 0);
  }, [toast]);

  const approve = (id: string) => {
    if (controlled) { toast("Approved — filing with the merchant…"); onApprove?.(id); return; }
    // Demo: mirror the backend — approve -> SUBMITTED, then executor resolves it.
    setStatus(id, "SUBMITTED", "You", "Approved — filing with the merchant…");
    window.setTimeout(() => setStatus(id, "RESOLVED", "Merchant", "Resolved — the merchant accepted the claim."), 1400);
    setOpenClaim(null);
  };
  const reject = (id: string) => {
    if (controlled) { toast("Claim rejected."); onReject?.(id); return; }
    setStatus(id, "REJECTED", "You", "Claim rejected."); setOpenClaim(null);
  };
  const cancel = (id: string) => {
    if (controlled) { toast("Cancelling the subscription…"); onCancel?.(id); return; }
    setStatus(id, "REJECTED", "You", "Cancelled the subscription instead of disputing."); setOpenClaim(null);
  };
  const scan = () => { toast("Syncing your bank statement…"); onScan?.(); };
  const [syncing, setSyncing] = useState(false);
  const syncAll = () => { setSyncing(true); scan(); window.setTimeout(() => setSyncing(false), 6500); };
  const advance = (id: string) => {
    if (controlled) { toast("Running the policy check…"); onAdvance?.(id); return; }
    const c = localClaims.find((x) => x.id === id);
    if (!c) return;
    const next = FLOW[FLOW.indexOf(c.status) + 1];
    if (!next) return;
    setStatus(id, next, next === "RESOLVED" ? "Merchant" : "Avenor", `Moved to ${STATUS_LABEL[next].toLowerCase()}.`);
  };

  useEffect(() => {
    if (!bell) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setBell(false); };
    const onDown = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest("[data-cb-bell]")) setBell(false); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("pointerdown", onDown); };
  }, [bell]);

  const pendingN = claims.filter((c) => c.status === "PENDING_APPROVAL").length;
  const me = team[0];
  const unreadN = notifs.filter((n) => !n.read).length;

  const TABS: View[] = ["dashboard", "claims", "subscriptions", "settings"];
  const curTab = TABS.includes(view) ? view : null;
  const tabItems: PillItem<View>[] = TABS.map((id) => ({ id, label: PAGES[id].label, count: id === "claims" ? pendingN : undefined }));

  return (
    <MotionConfig reducedMotion="user">
      <div
        ref={rootRef}
        data-theme={theme}
        data-palette={palette}
        className={`cb relative isolate w-full min-w-0 overflow-x-clip lg:h-[100dvh] lg:overflow-hidden ${className}`}
      >
        <style>{STYLE}</style>
        <div className="cb-mesh pointer-events-none fixed inset-0 -z-10 overflow-hidden lg:absolute" aria-hidden="true"><i /><i /><i /></div>

        <div className="relative mx-auto flex w-full max-w-[100rem] flex-col lg:h-full">
          <div className="fixed inset-x-0 bottom-[max(12px,env(safe-area-inset-bottom))] z-40 flex justify-center lg:absolute lg:inset-x-auto lg:bottom-0 lg:left-5 lg:top-0 lg:items-center">
            <motion.nav
              aria-label="Primary"
              data-cb-bell=""
              className="relative flex gap-1 rounded-full bg-[var(--cb-dock)] p-1.5 text-[var(--cb-on-dock)] shadow-[0_20px_40px_-18px_rgba(10,20,30,.5)] lg:flex-col lg:p-2 [.cb[data-theme=dark]_&]:shadow-[inset_0_0_0_1px_var(--cb-line),0_20px_40px_-18px_rgba(0,0,0,.6)] [.cb[data-theme=dark]_&]:backdrop-blur-[18px]"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.7, ease: EXPO, delay: 0.1 }}
            >
              <button type="button" onClick={() => go("dashboard")} aria-current={view === "dashboard" ? "page" : undefined} aria-label="Dashboard" className="cb-dock-btn"><Logo className="h-[18px] w-[18px]" /></button>
              <button type="button" onClick={() => go("claims")} aria-current={view === "claims" ? "page" : undefined} aria-label={`Claims, ${pendingN} pending`} className="cb-dock-btn">
                <ReceiptText size={18} aria-hidden="true" />
                {pendingN > 0 && <span className="absolute right-px top-0.5 h-[18px] min-w-[18px] rounded-full bg-[var(--cb-coral)] px-[5px] text-center text-[11px] font-bold leading-[18px] text-[#14202a]">{pendingN}</span>}
              </button>
              <button type="button" onClick={() => go("subscriptions")} aria-current={view === "subscriptions" ? "page" : undefined} aria-label="Subscriptions" className="cb-dock-btn"><Wallet size={18} aria-hidden="true" /><span className="cb-tipr">Subscriptions</span></button>
              <button type="button" onClick={() => go("settings")} aria-current={view === "settings" ? "page" : undefined} aria-label="Settings" className="cb-dock-btn"><Settings size={18} aria-hidden="true" /></button>
              <span className="mx-1 my-2.5 w-px bg-white/15 lg:mx-2.5 lg:my-1 lg:h-px lg:w-auto" aria-hidden="true" />
              <button type="button" onClick={() => setBell((b) => !b)} aria-label="Notifications" aria-expanded={bell} aria-haspopup="dialog" className="cb-dock-btn">
                <Bell size={18} aria-hidden="true" />
                {unreadN > 0 && <span className="absolute right-[11px] top-[10px] h-2 w-2 rounded-full bg-[var(--cb-down)] shadow-[0_0_0_2px_var(--cb-dock)]" aria-hidden="true" />}
                <span className="cb-tipr">Notifications</span>
              </button>
              <button type="button" onClick={toggleTheme} aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"} className="cb-dock-btn">
                <motion.span key={theme} className="inline-flex" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.45, ease: BACK }}>
                  {theme === "dark" ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
                </motion.span>
                <span className="cb-tipr">Theme</span>
              </button>

              <AnimatePresence>
                {bell && (
                  <div className="absolute bottom-[calc(100%+10px)] left-1/2 w-[min(360px,calc(100vw-24px))] -translate-x-1/2 lg:bottom-auto lg:left-[calc(100%+14px)] lg:top-1/2 lg:translate-x-0 lg:-translate-y-1/2">
                    <motion.div
                      role="dialog"
                      aria-label="Notifications"
                      className="cb-float overflow-hidden rounded-[22px] text-[var(--cb-text)]"
                      initial={{ opacity: 0, scale: 0.95, y: 8 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.97, y: 4, transition: { duration: 0.15 } }}
                      transition={{ duration: 0.35, ease: BACK }}
                    >
                      <div className="flex items-center justify-between border-b border-[var(--cb-line)] px-4 py-3.5">
                        <b className="text-sm font-bold">Notifications</b>
                        {unreadN > 0 && (
                          <button type="button" className="text-[12.5px] font-semibold text-[var(--cb-primary-ink)] hover:underline" onClick={() => onMarkAllNotifsRead?.()}>Mark all read</button>
                        )}
                      </div>
                      <ul className="m-0 max-h-[min(60vh,420px)] list-none overflow-y-auto p-0">
                        {notifs.map((n, i) => {
                          const Icon = NOTIF_ICON[n.kind] ?? Info;
                          const on = !n.read;
                          return (
                            <motion.li key={n.id} className={`border-b border-[var(--cb-line)] transition-colors last:border-b-0 ${on ? "bg-[color-mix(in_srgb,var(--cb-primary-soft)_55%,transparent)]" : ""}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 + Math.min(i, 8) * 0.04, duration: 0.4 }}>
                              <button type="button" onClick={() => { if (!n.read) onMarkNotifRead?.(n.id); }} className="flex w-full gap-[11px] px-4 py-3 text-left">
                                <span className="cb-well grid h-8 w-8 flex-none place-items-center rounded-full" style={{ color: NOTIF_TONE[n.kind] }}><Icon size={16} aria-hidden="true" /></span>
                                <span className="min-w-0 flex-1">
                                  <p className={`text-[13.5px] ${on ? "font-semibold" : ""}`}>{n.title}</p>
                                  {n.body && <p className="cb-muted mt-0.5 text-[12.5px] leading-[1.45]">{n.body}</p>}
                                  <small className="cb-faint text-xs">{relTime(agoMin(n.at))}{on ? " · new" : ""}</small>
                                </span>
                              </button>
                            </motion.li>
                          );
                        })}
                      </ul>
                      {!notifs.length && (
                        <div className="grid place-items-center gap-2 px-6 py-10 text-center">
                          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-[var(--cb-primary-soft)] text-[var(--cb-primary-ink)]"><Bell size={20} aria-hidden="true" /></span>
                          <b className="text-[14px] font-semibold">You&apos;re all caught up</b>
                          <p className="cb-muted max-w-[16rem] text-[12.5px] leading-[1.5]">Avenor will ping you here when it spots an overcharge or needs a decision.</p>
                        </div>
                      )}
                    </motion.div>
                  </div>
                )}
              </AnimatePresence>
            </motion.nav>
          </div>

          <motion.header
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3.5 px-4 pb-3 pt-4 sm:px-6 lg:grid-cols-[auto_1fr_auto] lg:gap-5 lg:pb-5 lg:pl-[104px] lg:pr-7 lg:pt-[22px]"
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, ease: EXPO }}
          >
            <button type="button" onClick={() => go("dashboard")} className="inline-flex min-w-0 items-center gap-2.5 rounded-[14px] text-left" aria-label={`${brandName}: dashboard`}>
              <span className="grid h-10 w-10 flex-none place-items-center rounded-[13px] bg-[var(--cb-pill)] text-[var(--cb-on-pill)]"><Logo className="h-5 w-5" /></span>
              <span className="grid min-w-0 leading-[1.2]">
                <b className="truncate text-[17px] font-bold tracking-[-0.02em] max-md:text-[15px]">{brandName}</b>
                <small className="cb-muted whitespace-nowrap text-xs max-xl:hidden">Subscriptions &amp; refunds, on autopilot</small>
              </span>
            </button>
            <div className="relative hidden min-w-0 justify-self-center lg:block">
              <PillTabs<View> variant="ink" label="Primary" value={curTab} onSelect={(v) => go(v)} items={tabItems} />
            </div>
            <div className="flex items-center gap-2.5 justify-self-end">
              <div className="flex px-1 max-xl:hidden" aria-label="Household members" role="img">
                {team.map((m, i) => <span key={m.initials} className="relative -ml-1.5 first:ml-0" style={{ zIndex: 4 - i }}><Avatar m={m} size={28} ring /></span>)}
              </div>
              {me && (onLogout ? (
                <button type="button" onClick={onLogout} title={`Sign out (${me.name})`} className="grid h-11 w-11 place-items-center rounded-full bg-[var(--cb-glass-2)] p-0.5 shadow-[inset_0_0_0_1px_var(--cb-rim)] transition-colors hover:bg-[var(--cb-glass-3)]"><Avatar m={me} size={38} /><span className="sr-only">Signed in as {me.name}. Sign out.</span></button>
              ) : (
                <span className="grid h-11 w-11 place-items-center rounded-full bg-[var(--cb-glass-2)] p-0.5 shadow-[inset_0_0_0_1px_var(--cb-rim)]" title={me.name}><Avatar m={me} size={38} /><span className="sr-only">Signed in as {me.name}</span></span>
              ))}
            </div>
          </motion.header>

          <main ref={mainRef} className="cb-scroll min-w-0 flex-1 px-4 pb-[120px] sm:px-6 lg:overflow-y-auto lg:pb-10 lg:pl-[104px] lg:pr-7">
            <div className="mb-5 flex min-h-12 flex-wrap items-center gap-x-[clamp(20px,2.4vw,36px)] gap-y-3 max-md:mb-4">
              <RiseTitle key={view} text={TITLES[view]} />
              <div className="ml-auto inline-flex h-[34px] items-center gap-[7px] rounded-full bg-[var(--cb-mint)] pl-3 pr-[13px] text-[13.5px] font-semibold text-[#14202a]" title="Subscriptions Avenor is watching right now">
                <span className="cb-ping relative h-[7px] w-[7px] rounded-full bg-current" aria-hidden="true" />
                <Odometer value={live} />
                <span className="sr-only">{num(live)} subscriptions watched</span>
                <span className="font-medium max-md:hidden">watched</span>
              </div>
            </div>

            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={view} exit={{ opacity: 0, y: -8, transition: { duration: 0.2 } }}>
                {view === "dashboard" && <DashboardView brandName={brandName} onGo={go} toast={toast} liveClaims={controlled ? claims : undefined} subsCount={watchedCount} />}
                {view === "claims" && <ClaimsView claims={claims} onOpen={setOpenClaim} onScan={onScan ? scan : undefined} />}
                {view === "subscriptions" && <SubscriptionsView subs={subs} />}
                {view === "settings" && (
                  <SettingsView
                    connections={conns}
                    onToggleConnection={onToggleConnection}
                    onSync={onScan ? syncAll : undefined}
                    syncing={syncing}
                    userName={userName}
                    theme={theme}
                    onToggleTheme={toggleTheme}
                    onLogout={onLogout}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </main>
        </div>

        <ClaimSheet claim={claims.find((c) => c.id === openClaim) ?? null} onClose={() => setOpenClaim(null)} onApprove={approve} onReject={reject} onCancel={cancel} onAdvance={advance} />

        <div className="pointer-events-none fixed inset-x-3 bottom-[92px] z-[90] grid justify-items-center gap-2 lg:bottom-[18px]" role="status" aria-live="polite">
          <AnimatePresence>
            {toasts.map((t) => (
              <motion.div
                key={t.id}
                layout
                className="pointer-events-auto flex max-w-[min(400px,calc(100vw-36px))] items-center gap-2.5 rounded-full bg-[var(--cb-pill)] py-2.5 pl-2.5 pr-4 text-[13.5px] font-semibold text-[var(--cb-on-pill)] shadow-[var(--cb-shadow-pop)]"
                initial={{ opacity: 0, y: 16, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.98, transition: { duration: 0.2 } }}
                transition={{ duration: 0.45, ease: BACK }}
              >
                <span className="grid h-[26px] w-[26px] flex-none place-items-center rounded-full bg-[var(--cb-mint)] text-[#14202a] shadow-[inset_0_0_0_1px_rgba(0,0,0,.08)]"><Check size={14} strokeWidth={2.4} aria-hidden="true" /></span>
                {t.text}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </div>
    </MotionConfig>
  );
}
