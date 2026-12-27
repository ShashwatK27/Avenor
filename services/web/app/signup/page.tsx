"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2 } from "lucide-react";
import { register, tokens } from "@/lib/api";

function Shield({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M12 2.3 L20.3 5.4 L20.3 11 C20.3 16.1 16.7 20.2 12 21.8 C7.3 20.2 3.7 16.1 3.7 11 L3.7 5.4 Z" fill="currentColor" opacity="0.16" />
      <path d="M12 2.3 L20.3 5.4 L20.3 11 C20.3 16.1 16.7 20.2 12 21.8 C7.3 20.2 3.7 16.1 3.7 11 L3.7 5.4 Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M8.9 16 L12 7.7 L15.1 16 M10 13.5 L14 13.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const field = "h-12 rounded-[14px] px-4 text-[15px] outline-none transition-shadow";
const fieldStyle = { background: "rgba(255,255,255,.72)", boxShadow: "inset 0 0 0 1px rgba(20,32,42,.16)" } as const;

export default function SignupPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (tokens.isAuthed) router.replace("/dashboard"); }, [router]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await register(username.trim(), password, email.trim());
      localStorage.setItem("avenor.user", username.trim());
      router.replace("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create your account.");
      setBusy(false);
    }
  };

  return (
    <div
      className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden px-5 py-10"
      style={{ background: "#e4ebf0", fontFamily: "'Urbanist','Avenir Next',ui-sans-serif,system-ui,sans-serif", color: "#14202a" }}
    >
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <i className="absolute -left-40 -top-48 h-[62vmax] w-[62vmax] rounded-full opacity-90 blur-[60px]" style={{ background: "radial-gradient(closest-side,#b4d3ef,transparent)" }} />
        <i className="absolute -right-48 top-24 h-[66vmax] w-[66vmax] rounded-full opacity-90 blur-[60px]" style={{ background: "radial-gradient(closest-side,#b6e2e6,transparent)" }} />
      </div>

      <div className="relative w-full max-w-[400px]">
        <div className="mb-6 flex items-center justify-center gap-2.5">
          <span className="grid h-11 w-11 place-items-center rounded-[13px] bg-[#14202a] text-[#f3f7f8]"><Shield className="h-5 w-5" /></span>
          <b className="text-[22px] font-bold tracking-[-0.02em]">Avenor</b>
        </div>

        <div
          className="rounded-[24px] p-7 sm:p-8"
          style={{ background: "#fbfcfd", boxShadow: "0 24px 60px -18px rgba(20,40,56,.34),0 2px 6px rgba(20,40,56,.08),inset 0 0 0 1px rgba(20,32,42,.1)" }}
        >
          <h1 className="text-[22px] font-semibold tracking-[-0.02em]">Create your account</h1>
          <p className="mt-1 text-[14px]" style={{ color: "#4c5a65" }}>Start guarding your subscriptions in a minute.</p>

          <form onSubmit={submit} className="mt-6 grid gap-4">
            <label className="grid gap-1.5">
              <span className="text-[13px] font-semibold" style={{ color: "#4c5a65" }}>Username</span>
              <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required className={field} style={fieldStyle}
                onFocus={(e) => (e.currentTarget.style.boxShadow = "inset 0 0 0 1.5px #14202a")}
                onBlur={(e) => (e.currentTarget.style.boxShadow = "inset 0 0 0 1px rgba(20,32,42,.16)")} />
            </label>
            <label className="grid gap-1.5">
              <span className="text-[13px] font-semibold" style={{ color: "#4c5a65" }}>Email <span className="font-normal" style={{ color: "#8795a0" }}>(optional)</span></span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className={field} style={fieldStyle}
                onFocus={(e) => (e.currentTarget.style.boxShadow = "inset 0 0 0 1.5px #14202a")}
                onBlur={(e) => (e.currentTarget.style.boxShadow = "inset 0 0 0 1px rgba(20,32,42,.16)")} />
            </label>
            <label className="grid gap-1.5">
              <span className="text-[13px] font-semibold" style={{ color: "#4c5a65" }}>Password</span>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required minLength={8} className={field} style={fieldStyle}
                onFocus={(e) => (e.currentTarget.style.boxShadow = "inset 0 0 0 1.5px #14202a")}
                onBlur={(e) => (e.currentTarget.style.boxShadow = "inset 0 0 0 1px rgba(20,32,42,.16)")} />
              <span className="text-[12px]" style={{ color: "#8795a0" }}>At least 8 characters.</span>
            </label>

            {error && (
              <p className="rounded-[12px] px-3.5 py-2.5 text-[13px] font-medium" style={{ background: "#f8e1da", color: "#b1412a" }}>{error}</p>
            )}

            <button type="submit" disabled={busy}
              className="mt-1 inline-flex h-12 items-center justify-center gap-2 rounded-full text-[15px] font-semibold text-[#f3f7f8] transition-[background-color,opacity] disabled:opacity-70"
              style={{ background: "#14202a" }}>
              {busy ? <Loader2 size={17} className="animate-spin" aria-hidden="true" /> : null}
              {busy ? "Creating account…" : "Create account"}
              {!busy && <ArrowRight size={17} aria-hidden="true" />}
            </button>
          </form>

          <p className="mt-5 text-center text-[13px]" style={{ color: "#4c5a65" }}>
            Already have an account? <Link href="/login" className="font-semibold underline-offset-2 hover:underline" style={{ color: "#164f7e" }}>Sign in</Link>
          </p>
        </div>

        <p className="mt-5 text-center text-[13px]">
          <Link href="/" className="font-semibold underline-offset-2 hover:underline" style={{ color: "#164f7e" }}>← Back to home</Link>
        </p>
      </div>
    </div>
  );
}
