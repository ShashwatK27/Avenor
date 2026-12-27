"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import AvenorDashboard, { claimFromBackend, type Claim } from "@/components/ui/avenor-dashboard";
import { approveClaim, fetchClaims, logout, rejectClaim, tokens, verifyClaim } from "@/lib/api";

export default function DashboardPage() {
  const router = useRouter();
  const [claims, setClaims] = useState<Claim[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [userName, setUserName] = useState("there");
  const alive = useRef(true);

  const load = useCallback(async () => {
    try {
      const data = await fetchClaims();
      if (!alive.current) return;
      setClaims(data.map(claimFromBackend));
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

  const onApprove = useCallback(async (id: string) => {
    const bid = findBackendId(id);
    if (bid == null) return;
    try { await approveClaim(bid); } catch { /* polling will reconcile */ }
    load();
    // The executor files with the merchant right after; catch the resolution.
    window.setTimeout(load, 1500);
  }, [findBackendId, load]);

  const onReject = useCallback(async (id: string) => {
    const bid = findBackendId(id);
    if (bid == null) return;
    try { await rejectClaim(bid); } catch { /* ignore */ }
    load();
  }, [findBackendId, load]);

  const onAdvance = useCallback(async (id: string) => {
    const bid = findBackendId(id);
    if (bid == null) return;
    // Only DETECTED claims can be verified; the worker runs the policy check
    // (RAG + Gemini) and advances to pending/ rejected. Polling shows the result.
    try { await verifyClaim(bid); } catch { /* ignore */ }
    load();
  }, [findBackendId, load]);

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
      onApprove={onApprove}
      onReject={onReject}
      onAdvance={onAdvance}
      onLogout={onLogout}
    />
  );
}
