"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import AvenorDashboard, { claimFromBackend, connFromBackend, notifFromBackend, subFromBackend, type Claim, type Conn, type Notif, type Sub } from "@/components/ui/avenor-dashboard";
import { approveClaim, cancelClaim, fetchClaims, fetchConnections, fetchNotifications, fetchSubscriptions, logout, markAllNotifsRead, markNotifRead, rejectClaim, setConnection, syncBank, tokens, verifyClaim } from "@/lib/api";

export default function DashboardPage() {
  const router = useRouter();
  const [claims, setClaims] = useState<Claim[] | null>(null);
  const [subs, setSubs] = useState<Sub[]>([]);
  const [notifs, setNotifs] = useState<Notif[]>([]);
  const [conns, setConns] = useState<Conn[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [userName, setUserName] = useState("there");
  const alive = useRef(true);

  const load = useCallback(async () => {
    try {
      const [claimData, subData, notifData, connData] = await Promise.all([
        fetchClaims(),
        fetchSubscriptions().catch(() => []),
        fetchNotifications().catch(() => []),
        fetchConnections().catch(() => []),
      ]);
      if (!alive.current) return;
      setClaims(claimData.map(claimFromBackend));
      setSubs(subData.map(subFromBackend));
      setNotifs(notifData.map(notifFromBackend));
      setConns(connData.map(connFromBackend));
      setError(null);
    } catch (e) {
      if (!alive.current) return;
      if (e && typeof e === "object" && "status" in e && (e as { status: number }).status === 401) {
        tokens.clear();
        router.replace("/login");
        return;
      }
      setError(e instanceof Error ? e.message : "Something went wrong.");
    }
  }, [router]);

  // Auth guard + first load + light polling so async worker transitions
  // (verify finishing, the executor resolving a submitted claim) appear live.
  useEffect(() => {
    alive.current = true;
    if (!tokens.isAuthed) { router.replace("/login"); return; }
    setUserName(localStorage.getItem("avenor.user") || "there");
    load();
    const t = window.setInterval(() => { if (!document.hidden) load(); }, 5000);
    return () => { alive.current = false; window.clearInterval(t); };
  }, [load, router]);

  const findBackendId = useCallback((id: string) => claims?.find((c) => c.id === id)?.backendId, [claims]);
  // Optimistic: flip the row's status instantly, then let the API + poll confirm.
  const optimistic = useCallback((id: string, status: Claim["status"]) => {
    setClaims((cs) => cs?.map((c) => (c.id === id ? { ...c, status } : c)) ?? cs);
  }, []);

  const onApprove = useCallback(async (id: string) => {
    const bid = findBackendId(id);
    if (bid == null) return;
    optimistic(id, "SUBMITTED");
    try { await approveClaim(bid); } catch { /* polling will reconcile */ }
    load();
    // The executor files with the merchant right after; catch the resolution.
    window.setTimeout(load, 1500);
  }, [findBackendId, load, optimistic]);

  const onReject = useCallback(async (id: string) => {
    const bid = findBackendId(id);
    if (bid == null) return;
    optimistic(id, "REJECTED");
    try { await rejectClaim(bid); } catch { /* ignore */ }
    load();
  }, [findBackendId, load, optimistic]);

  const onCancel = useCallback(async (id: string) => {
    const bid = findBackendId(id);
    if (bid == null) return;
    optimistic(id, "REJECTED");  // the hike claim closes; a cancellation record appears
    try { await cancelClaim(bid); } catch { /* polling reconciles */ }
    load();
    window.setTimeout(load, 1500);
  }, [findBackendId, load, optimistic]);

  const onAdvance = useCallback(async (id: string) => {
    const bid = findBackendId(id);
    if (bid == null) return;
    // Only DETECTED claims can be verified; the worker runs the policy check
    // (RAG + Gemini) and advances to pending/ rejected. Polling shows the result.
    try { await verifyClaim(bid); } catch { /* ignore */ }
    load();
  }, [findBackendId, load]);

  const onScan = useCallback(async () => {
    // Pull + extract the bank statement, then detect + verify — all in the worker.
    try { await syncBank(); } catch { /* ignore */ }
    load();
    window.setTimeout(load, 2500);
    window.setTimeout(load, 6000);
  }, [load]);

  const onMarkNotifRead = useCallback(async (id: number) => {
    setNotifs((ns) => ns.map((n) => (n.id === id ? { ...n, read: true } : n)));  // optimistic
    try { await markNotifRead(id); } catch { /* polling reconciles */ }
  }, []);

  const onMarkAllNotifsRead = useCallback(async () => {
    setNotifs((ns) => ns.map((n) => ({ ...n, read: true })));
    try { await markAllNotifsRead(); } catch { /* ignore */ }
  }, []);

  const onToggleConnection = useCallback(async (id: number, connected: boolean) => {
    setConns((cs) => cs.map((c) => (c.id === id ? { ...c, connected } : c)));  // optimistic
    try { await setConnection(id, connected); } catch { /* polling reconciles */ }
    load();
  }, [load]);

  const onLogout = useCallback(() => { logout(); router.replace("/login"); }, [router]);

  if (claims === null) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[#e4ebf0] text-[#4c5a65]">
        <div className="flex items-center gap-3 text-[15px] font-semibold">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#1f6aa6] border-t-transparent" />
          {error ? error : "Loading your claims…"}
        </div>
      </div>
    );
  }

  return (
    <AvenorDashboard
      userName={userName}
      claims={claims}
      subscriptions={subs}
      notifications={notifs}
      connections={conns}
      onToggleConnection={onToggleConnection}
      onApprove={onApprove}
      onReject={onReject}
      onCancel={onCancel}
      onAdvance={onAdvance}
      onScan={onScan}
      onMarkNotifRead={onMarkNotifRead}
      onMarkAllNotifsRead={onMarkAllNotifsRead}
      onLogout={onLogout}
    />
  );
}
