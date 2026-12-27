"use client";
/**
 * Avenor — landing page.
 *
 * Kite-style fintech landing (clean light look, gradient mesh, pill buttons,
 * rounded glass cards), sharing the exact design language of the Avenor
 * dashboard: same shield mark, ocean-blue palette, Urbanist type and mesh.
 */

import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import {
  ArrowRight,
  BellRing,
  Check,
  Clock,
  Radar,
  ReceiptText,
  ShieldCheck,
  Sparkles,
  Wallet,
  type LucideIcon,
} from "lucide-react";

const EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

function Logo({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M12 2.3 L20.3 5.4 L20.3 11 C20.3 16.1 16.7 20.2 12 21.8 C7.3 20.2 3.7 16.1 3.7 11 L3.7 5.4 Z" fill="currentColor" opacity="0.16" />
      <path d="M12 2.3 L20.3 5.4 L20.3 11 C20.3 16.1 16.7 20.2 12 21.8 C7.3 20.2 3.7 16.1 3.7 11 L3.7 5.4 Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M8.9 16 L12 7.7 L15.1 16 M10 13.5 L14 13.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const STYLE = `
.av{
  --av-bg:#e4ebf0;--av-mesh-a:#b4d3ef;--av-mesh-b:#b6e2e6;--av-mesh-c:#cfe0f3;
  --av-ink:#14202a;--av-muted:#4c5a65;--av-faint:#5f6d78;
  --av-primary:#1f6aa6;--av-primary-ink:#164f7e;--av-primary-2:#8ec6ef;--av-primary-soft:#d2e6f6;
  --av-glass:rgba(255,255,255,.55);--av-glass-2:rgba(255,255,255,.72);--av-rim:rgba(255,255,255,.85);
  --av-float:#fbfcfd;--av-line:rgba(20,32,42,.1);--av-line-2:rgba(20,32,42,.16);--av-well:rgba(20,32,42,.05);
  --av-ocean:#163f5f;--av-mint:#9fdce0;--av-sky:#9fcbef;
  --av-shadow:0 1px 0 rgba(255,255,255,.7) inset,0 24px 48px -30px rgba(28,60,82,.3);
  --av-shadow-pop:0 24px 60px -18px rgba(20,40,56,.34),0 2px 6px rgba(20,40,56,.08);
  --av-up:#1b6e78;--av-up-soft:#d3ecee;--av-warn:#85580a;--av-warn-soft:#f5ead2;
  color-scheme:light;color:var(--av-ink);background:var(--av-bg);
  font-family:'Urbanist','Avenir Next','Avenir','Segoe UI Variable Display','Segoe UI','Helvetica Neue',ui-sans-serif,system-ui,-apple-system,sans-serif;
  font-size:16px;font-weight:500;line-height:1.5;-webkit-font-smoothing:antialiased;
}
.av *,.av *::before,.av *::after{box-sizing:border-box}
.av :focus-visible{outline:2px solid var(--av-ink);outline-offset:2px;border-radius:6px}
.av ::selection{background:var(--av-sky);color:#14202a}
.av-mesh i{position:absolute;border-radius:50%;filter:blur(60px);opacity:.9}
.av-mesh i:nth-child(1){width:60vmax;height:60vmax;left:-20vmax;top:-26vmax;background:radial-gradient(closest-side,var(--av-mesh-a),transparent)}
.av-mesh i:nth-child(2){width:66vmax;height:66vmax;right:-24vmax;top:6vmax;background:radial-gradient(closest-side,var(--av-mesh-b),transparent)}
.av-mesh i:nth-child(3){width:48vmax;height:48vmax;left:30vmax;top:46vmax;background:radial-gradient(closest-side,var(--av-mesh-c),transparent)}
.av-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:48px;padding:0 22px;border-radius:999px;font-weight:600;font-size:15px;white-space:nowrap;transition:background-color .2s,box-shadow .2s,transform .2s}
.av-btn:hover{transform:translateY(-1px)}
.av-btn-ink{background:var(--av-ink);color:#f3f7f8}
.av-btn-ink:hover{background:color-mix(in srgb,var(--av-ink) 84%,var(--av-primary))}
.av-btn-glass{background:var(--av-glass-2);box-shadow:inset 0 0 0 1px var(--av-line-2)}
.av-btn-glass:hover{background:#fff}
.av-btn-sm{height:42px;padding:0 18px;font-size:14px}
.av-chip{display:inline-flex;align-items:center;gap:8px;height:32px;padding:0 14px;border-radius:999px;background:var(--av-glass-2);box-shadow:inset 0 0 0 1px var(--av-rim);font-size:13px;font-weight:600;color:var(--av-muted)}
.av-card{border-radius:24px;background:var(--av-glass);box-shadow:inset 0 0 0 1px var(--av-rim),var(--av-shadow)}
.av-float{border-radius:24px;background:var(--av-float);box-shadow:var(--av-shadow-pop),inset 0 0 0 1px var(--av-line)}
.av-thumb{display:inline-grid;place-items:center;flex:none;border-radius:12px;font-weight:700}
@media (prefers-reduced-motion:reduce){.av-btn:hover{transform:none}}
`;

interface Feature { icon: LucideIcon; title: string; body: string }
const FEATURES: Feature[] = [
  { icon: Radar, title: "Always watching", body: "Avenor connects to your inbox and bank feed to spot silent price hikes, trials about to renew, and subscriptions you forgot you had." },
  { icon: ShieldCheck, title: "Grounded in policy", body: "Before filing anything, it reads the merchant's own terms and proves your claim with the exact clause — never a guess." },
  { icon: ReceiptText, title: "Claims on autopilot", body: "Eligible refunds and cancellations are drafted, filed and chased for you, end to end, with a clear status at every step." },
  { icon: Wallet, title: "Money back, visibly", body: "Watch refunds land and renewals stop. A live recovery score shows exactly what Avenor saved you this year." },
];

interface Step { n: string; icon: LucideIcon; title: string; body: string; tone: string }
const STEPS: Step[] = [
  { n: "01", icon: BellRing, title: "Detect", body: "A charge changes or a trial is ending. Avenor catches it the moment it happens.", tone: "var(--av-sky)" },
  { n: "02", icon: ShieldCheck, title: "Verify", body: "It checks the merchant's policy and decides if you're actually owed something.", tone: "var(--av-mint)" },
  { n: "03", icon: Check, title: "Approve", body: "You get one tap: Approve or skip. Nothing is filed without your say-so.", tone: "var(--av-primary-soft)" },
  { n: "04", icon: Wallet, title: "Recover", body: "Avenor files with the merchant and follows up until the money is back.", tone: "var(--av-warn-soft)" },
];

function Reveal({ children, delay = 0, className = "" }: { children: React.ReactNode; delay?: number; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y: 22 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.8, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  );
}

export default function AvenorLanding() {
  return (
    <div className="av relative isolate min-h-[100dvh] w-full overflow-x-clip">
      <style>{STYLE}</style>
      <div className="av-mesh pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true"><i /><i /><i /></div>

      {/* Nav */}
      <header className="mx-auto flex w-full max-w-[72rem] items-center gap-4 px-5 py-5 sm:px-8">
        <Link href="/" className="inline-flex items-center gap-2.5" aria-label="Avenor home">
          <span className="grid h-10 w-10 place-items-center rounded-[13px] bg-[var(--av-ink)] text-[#f3f7f8]"><Logo className="h-5 w-5" /></span>
          <b className="text-[19px] font-bold tracking-[-0.02em]">Avenor</b>
        </Link>
        <nav className="ml-auto hidden items-center gap-1 md:flex" aria-label="Primary">
          <a href="#how" className="rounded-full px-3.5 py-2 text-[14.5px] font-semibold text-[var(--av-muted)] transition-colors hover:text-[var(--av-ink)]">How it works</a>
          <a href="#features" className="rounded-full px-3.5 py-2 text-[14.5px] font-semibold text-[var(--av-muted)] transition-colors hover:text-[var(--av-ink)]">Features</a>
          <a href="#trust" className="rounded-full px-3.5 py-2 text-[14.5px] font-semibold text-[var(--av-muted)] transition-colors hover:text-[var(--av-ink)]">Why Avenor</a>
        </nav>
        <Link href="/dashboard" className="av-btn av-btn-ink av-btn-sm ml-auto md:ml-2">Open dashboard<ArrowRight size={16} aria-hidden="true" /></Link>
      </header>

      {/* Hero */}
      <section className="mx-auto grid w-full max-w-[72rem] items-center gap-12 px-5 pb-10 pt-8 sm:px-8 lg:grid-cols-[1.05fr_0.95fr] lg:pb-20 lg:pt-14">
        <div>
          <Reveal>
            <span className="av-chip"><Sparkles size={15} aria-hidden="true" className="text-[var(--av-primary)]" />Your money, on guard</span>
          </Reveal>
          <Reveal delay={0.06}>
            <h1 className="mt-5 text-[clamp(38px,6vw,62px)] font-semibold leading-[1.02] tracking-[-0.03em]">
              Stop paying for<br />price hikes you<br />never agreed to.
            </h1>
          </Reveal>
          <Reveal delay={0.12}>
            <p className="mt-5 max-w-[30rem] text-[17px] leading-[1.6] text-[var(--av-muted)]">
              Avenor watches your subscriptions and charges, catches the silent increases, forgotten trials and refundable fees — then files the claim for you, proven against the merchant&apos;s own policy.
            </p>
          </Reveal>
          <Reveal delay={0.18}>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/dashboard" className="av-btn av-btn-ink">Open the dashboard<ArrowRight size={17} aria-hidden="true" /></Link>
              <a href="#how" className="av-btn av-btn-glass">See how it works</a>
            </div>
          </Reveal>
          <Reveal delay={0.24}>
            <p className="mt-6 flex items-center gap-2 text-[13.5px] text-[var(--av-faint)]">
              <ShieldCheck size={16} aria-hidden="true" className="text-[var(--av-up)]" />
              Nothing is ever filed without your approval.
            </p>
          </Reveal>
        </div>

        {/* Hero visual — the signature approval moment, in the dashboard's language */}
        <Reveal delay={0.2}>
          <div className="relative mx-auto w-full max-w-[420px]">
            <div className="av-float relative z-10 p-5">
              <div className="flex items-center gap-2.5">
                <span className="av-thumb h-10 w-10 bg-[#e3453510] text-[#c23b2e]" style={{ background: "#f6ddd8", color: "#b1412a" }}>NF</span>
                <div className="min-w-0">
                  <b className="block text-[15px] font-bold tracking-[-0.01em]">Netflix</b>
                  <span className="text-[12.5px] text-[var(--av-faint)]">Price hike · detected 35 min ago</span>
                </div>
                <span className="ml-auto inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--av-warn-soft)] px-2.5 py-1 text-[12px] font-bold text-[var(--av-warn)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />Pending approval
                </span>
              </div>
              <p className="mt-4 text-[14px] leading-[1.5] text-[var(--av-muted)]">
                Your Standard plan rose <b className="text-[var(--av-ink)]">$15.49 → $18.49</b>. Notice wasn&apos;t sent 30 days before the change.
              </p>
              <blockquote className="mt-3.5 rounded-[14px] border-l-[3px] border-[var(--av-primary)] bg-[var(--av-well)] p-3 text-[12.5px] italic leading-[1.5] text-[var(--av-muted)]">
                <ShieldCheck size={13} aria-hidden="true" className="mr-1 inline align-[-2px] text-[var(--av-primary-ink)]" />
                “Members are notified at least 30 days before a price change takes effect.”
              </blockquote>
              <div className="mt-4 flex items-center gap-2">
                <button type="button" className="h-10 flex-1 rounded-full text-[14px] font-semibold text-[var(--av-muted)] transition-colors hover:bg-[var(--av-well)]">Skip</button>
                <button type="button" className="inline-flex h-10 flex-[1.4] items-center justify-center gap-2 rounded-full bg-[var(--av-up)] text-[14px] font-semibold text-white">
                  <Check size={16} aria-hidden="true" />Approve &amp; file
                </button>
              </div>
            </div>
            {/* floating recovered-chip */}
            <motion.div
              className="av-card absolute -bottom-6 -left-5 z-20 flex items-center gap-2.5 px-4 py-3"
              initial={{ opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.7, ease: EASE, delay: 0.5 }}
            >
              <span className="grid h-9 w-9 place-items-center rounded-full bg-[var(--av-up-soft)] text-[var(--av-up)]"><Wallet size={17} aria-hidden="true" /></span>
              <div className="leading-tight">
                <b className="block text-[15px] font-bold tracking-[-0.01em]">$12,840</b>
                <span className="text-[11.5px] text-[var(--av-faint)]">recovered this year</span>
              </div>
            </motion.div>
            <motion.div
              className="av-card absolute -right-4 -top-5 z-0 flex items-center gap-2 px-3.5 py-2.5"
              initial={{ opacity: 0, y: -12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.7, ease: EASE, delay: 0.6 }}
            >
              <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full rounded-full bg-[var(--av-primary)] opacity-60" /><span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--av-primary)]" /></span>
              <span className="text-[12.5px] font-semibold">38 subscriptions watched</span>
            </motion.div>
          </div>
        </Reveal>
      </section>

      {/* Trust band */}
      <section id="trust" className="mx-auto w-full max-w-[72rem] px-5 py-8 sm:px-8">
        <Reveal>
          <div className="av-card grid grid-cols-2 gap-6 px-6 py-7 sm:px-10 lg:grid-cols-4">
            {[
              { k: "$1.2B+", v: "lost to forgotten subscriptions each year" },
              { k: "3 in 5", v: "price hikes arrive with no clear heads-up" },
              { k: "86%", v: "of Avenor-filed claims get approved" },
              { k: "< 1 min", v: "from detection to a decision you can make" },
            ].map((s, i) => (
              <div key={i} className="min-w-0">
                <p className="text-[clamp(26px,3vw,34px)] font-semibold leading-none tracking-[-0.03em] text-[var(--av-primary-ink)]">{s.k}</p>
                <p className="mt-2 text-[13.5px] leading-[1.45] text-[var(--av-muted)]">{s.v}</p>
              </div>
            ))}
          </div>
        </Reveal>
      </section>

      {/* How it works */}
      <section id="how" className="mx-auto w-full max-w-[72rem] px-5 py-16 sm:px-8 lg:py-24">
        <Reveal>
          <span className="av-chip">How it works</span>
          <h2 className="mt-4 max-w-[26rem] text-[clamp(28px,4vw,42px)] font-semibold leading-[1.08] tracking-[-0.03em]">Four steps, and you only touch one.</h2>
        </Reveal>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s, i) => (
            <Reveal key={s.n} delay={i * 0.08}>
              <div className="av-card h-full p-6">
                <div className="flex items-center justify-between">
                  <span className="grid h-11 w-11 place-items-center rounded-[14px] text-[var(--av-ink)]" style={{ background: s.tone }}><s.icon size={20} aria-hidden="true" /></span>
                  <span className="text-[13px] font-bold text-[var(--av-faint)]">{s.n}</span>
                </div>
                <h3 className="mt-4 text-[18px] font-semibold tracking-[-0.01em]">{s.title}</h3>
                <p className="mt-2 text-[14px] leading-[1.55] text-[var(--av-muted)]">{s.body}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Features */}
      <section id="features" className="mx-auto w-full max-w-[72rem] px-5 py-16 sm:px-8 lg:py-24">
        <div className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:items-start">
          <Reveal>
            <span className="av-chip">What you get</span>
            <h2 className="mt-4 text-[clamp(28px,4vw,42px)] font-semibold leading-[1.08] tracking-[-0.03em]">A quiet agent that only speaks up when there&apos;s money to save.</h2>
            <p className="mt-4 max-w-[26rem] text-[16px] leading-[1.6] text-[var(--av-muted)]">No spreadsheets, no cancelling marathons, no reading the fine print. Avenor does the watching and the paperwork — you keep the final word.</p>
            <Link href="/dashboard" className="av-btn av-btn-ink av-btn-sm mt-7">See your dashboard<ArrowRight size={16} aria-hidden="true" /></Link>
          </Reveal>
          <div className="grid gap-4 sm:grid-cols-2">
            {FEATURES.map((f, i) => (
              <Reveal key={f.title} delay={i * 0.07}>
                <div className="av-card h-full p-6">
                  <span className="grid h-11 w-11 place-items-center rounded-[14px] bg-[var(--av-primary-soft)] text-[var(--av-primary-ink)]"><f.icon size={20} aria-hidden="true" /></span>
                  <h3 className="mt-4 text-[17px] font-semibold tracking-[-0.01em]">{f.title}</h3>
                  <p className="mt-2 text-[14px] leading-[1.55] text-[var(--av-muted)]">{f.body}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* Policy highlight */}
      <section className="mx-auto w-full max-w-[72rem] px-5 py-8 sm:px-8">
        <Reveal>
          <div className="av-float grid gap-8 overflow-hidden p-8 sm:p-12 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
            <div>
              <span className="av-chip"><ShieldCheck size={15} aria-hidden="true" className="text-[var(--av-primary)]" />Proof, not guesswork</span>
              <h2 className="mt-4 text-[clamp(24px,3.4vw,36px)] font-semibold leading-[1.1] tracking-[-0.03em]">Every claim is backed by the merchant&apos;s own words.</h2>
              <p className="mt-4 max-w-[30rem] text-[15.5px] leading-[1.6] text-[var(--av-muted)]">
                Avenor reads the actual terms of service and refund policy, finds the clause that applies to your situation, and shows it to you before anything is filed. If the policy doesn&apos;t support a claim, Avenor won&apos;t raise one.
              </p>
            </div>
            <div className="grid gap-3">
              {[
                { t: "Delay refund · IndiGo", c: "“Flights delayed more than 3 hours are eligible for a refund.”" },
                { t: "Duplicate charge · Amazon", c: "“Duplicate charges are refunded within 5–7 business days.”" },
                { t: "Money-back · NordVPN", c: "“A 30-day money-back guarantee applies to all plans.”" },
              ].map((x, i) => (
                <motion.div
                  key={i}
                  className="av-card flex items-start gap-3 p-3.5"
                  initial={{ opacity: 0, x: 16 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.6, ease: EASE, delay: 0.1 + i * 0.1 }}
                >
                  <span className="grid h-8 w-8 flex-none place-items-center rounded-full bg-[var(--av-up-soft)] text-[var(--av-up)]"><ShieldCheck size={15} aria-hidden="true" /></span>
                  <div className="min-w-0">
                    <b className="block text-[13px] font-semibold">{x.t}</b>
                    <span className="text-[12.5px] italic leading-[1.4] text-[var(--av-muted)]">{x.c}</span>
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
        </Reveal>
      </section>

      {/* Final CTA */}
      <section className="mx-auto w-full max-w-[72rem] px-5 py-16 sm:px-8 lg:py-24">
        <Reveal>
          <div className="relative overflow-hidden rounded-[28px] bg-[var(--av-ocean)] px-8 py-14 text-center text-[#f3f7f8] shadow-[var(--av-shadow-pop)] sm:px-12">
            <span className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-[var(--av-primary)] opacity-40 blur-3xl" aria-hidden="true" />
            <span className="pointer-events-none absolute -bottom-24 -left-10 h-64 w-64 rounded-full bg-[var(--av-mint)] opacity-30 blur-3xl" aria-hidden="true" />
            <div className="relative mx-auto max-w-[34rem]">
              <span className="inline-flex items-center gap-2 rounded-full bg-white/12 px-3.5 py-1.5 text-[13px] font-semibold"><Clock size={14} aria-hidden="true" />Takes two minutes to set up</span>
              <h2 className="mt-5 text-[clamp(28px,4vw,44px)] font-semibold leading-[1.06] tracking-[-0.03em]">Let Avenor guard your money.</h2>
              <p className="mx-auto mt-4 max-w-[26rem] text-[16px] leading-[1.6] text-white/80">Connect once, approve with a tap, and watch the refunds come back. You stay in control the whole way.</p>
              <div className="mt-8 flex flex-wrap justify-center gap-3">
                <Link href="/dashboard" className="av-btn bg-white text-[var(--av-ink)] hover:bg-white/90">Open the dashboard<ArrowRight size={17} aria-hidden="true" /></Link>
                <a href="#how" className="av-btn bg-white/12 text-white hover:bg-white/20">See how it works</a>
              </div>
            </div>
          </div>
        </Reveal>
      </section>

      {/* Footer */}
      <footer className="mx-auto w-full max-w-[72rem] px-5 pb-12 pt-4 sm:px-8">
        <div className="flex flex-col items-center justify-between gap-4 border-t border-[var(--av-line)] pt-7 sm:flex-row">
          <Link href="/" className="inline-flex items-center gap-2.5" aria-label="Avenor home">
            <span className="grid h-9 w-9 place-items-center rounded-[11px] bg-[var(--av-ink)] text-[#f3f7f8]"><Logo className="h-[18px] w-[18px]" /></span>
            <b className="text-[17px] font-bold tracking-[-0.02em]">Avenor</b>
          </Link>
          <p className="text-[13px] text-[var(--av-faint)]">Subscriptions &amp; refunds, on autopilot.</p>
          <nav className="flex items-center gap-5 text-[13.5px] font-semibold text-[var(--av-muted)]" aria-label="Footer">
            <a href="#how" className="transition-colors hover:text-[var(--av-ink)]">How it works</a>
            <a href="#features" className="transition-colors hover:text-[var(--av-ink)]">Features</a>
            <Link href="/dashboard" className="transition-colors hover:text-[var(--av-ink)]">Dashboard</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
