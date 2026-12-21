"use client";
import { upcomingBatch } from "@/lib/batch-schedule";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Menu,
  Moon,
  QrCode,
  ShieldCheck,
  Sun,
  X,
} from "lucide-react";
import { programmes, courses, type Programme } from "@/lib/pfsa-data";
import { type AppStore } from "@/lib/pfsa-store";

import { BatchReminder } from "./batch-reminder";
import {NativeEnrollmentPage} from "./native-enrollment";
import {Workshops,WorkshopTeaser} from './workshops';
import { ProgramEntitlements } from "./program-entitlements";
import {
  accessDelivery,
  enrollmentFee,
  policyUpdated,
  programFaqs,
  privacySections,
  termsSections,
  refundSections,
  type PolicySection,
} from "@/lib/program-policy";

type Page =
  | "enroll"
  | "workshops"
  | "home"
  | "internships"
  | "courses"
  | "verify"
  | "login"
  | "register"
  | "student"
  | "admin-login"
  | "admin"
  | "faq"
  | "contact"
  | "privacy"
  | "terms"
  | "refund";
const read = (): AppStore => ({
  version: 1,
  users: [],
  programmes,
  courses,
  applications: [],
  submissions: [],
  payments: [],
  documents: [],
  support: [],
  resources: [],
  batchDate: "2026-11-17",
});
function useStore() {
  const [store, setStore] = useState<AppStore | null>(null);
  useEffect(() => {
    const sync = () => setStore(read());
    sync();
    window.addEventListener("pfsa-store-changed", sync);
    return () => window.removeEventListener("pfsa-store-changed", sync);
  }, []);
  return [store, () => setStore(read())] as const;
}
function Logo({ small = false }: { small?: boolean }) {
  return (
    <a href="/" className="flex items-center gap-2.5">
      <img
        src="/assets/pfsa-logo.jpeg"
        alt="Pramaan Forensics Academy logo"
        className={
          (small ? "h-10 w-10" : "h-12 w-12") +
          " rounded-full object-cover object-top"
        }
      />
      <span>
        <b className="block font-serif text-base leading-none tracking-wide text-[#101f3a] dark:text-white">
          PRAMAAN
        </b>
        <i className="text-[9px] not-italic font-bold tracking-[.24em] text-[#c5a059]">
          FORENSICS ACADEMY
        </i>
      </span>
    </a>
  );
}
function Header({ dark, toggle }: { dark: boolean; toggle: () => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);
  return (
    <header className="public-header border-b border-slate-200 bg-white dark:bg-[#0b1326] dark:border-white/10">
      <div className="public-header-inner mx-auto flex min-h-[72px] max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-3">
        <div className="public-brand">
          <Logo small />
        </div>
        <nav
          id="public-navigation"
          aria-label="Main navigation"
          data-open={open}
          className="public-navigation flex flex-wrap gap-5 text-sm font-bold"
        >
          {[
            ["Home", "/"],
            ["Internships", "/internships"],
            ["Courses", "/courses"],
            ["Workshops", "/workshops"],
            ["Verify", "/verify"],
          ].map(([name, href]) => (
            <a href={href} key={href} onClick={() => setOpen(false)}>
              {name}
            </a>
          ))}
          <a href="/register" className="mobile-register">
            Get started →
          </a>
        </nav>
        <div className="public-header-actions flex items-center gap-3">
          <button
            className="public-theme"
            onClick={toggle}
            aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
          >
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <a href="/login" className="public-login">
            Sign In
          </a>
          <a
            href="/register"
            className="public-register rounded-lg bg-[#c5a059] px-4 py-2 font-bold text-[#101f3a]"
          >
            Get started
          </a>
          <button
            className="public-menu"
            type="button"
            aria-label={open ? "Close navigation menu" : "Open navigation menu"}
            aria-controls="public-navigation"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? <X size={21} /> : <Menu size={21} />}
          </button>
        </div>
      </div>
    </header>
  );
}
function Footer() {
  return (
    <footer className="border-t border-slate-200 bg-white py-10 text-slate-600 dark:border-white/10 dark:bg-[#0b1326] dark:text-slate-300">
      <div className="mx-auto grid max-w-7xl gap-7 px-5 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <Logo />
          <p className="mt-4 max-w-sm text-sm leading-6">
            Precision in Science. Integrity in Evidence. A structured learning
            platform for forensic-science exploration. An initiative of Skill
            Set Go Edutech.
          </p>
        </div>
        <div>
          <b>Explore</b>
          <div className="mt-3 grid gap-2 text-sm">
            <a href="/internships">Internships</a>
            <a href="/courses">Courses</a>
            <a href="/workshops">Workshops</a>
            <a href="/verify">Verify documents</a>
          </div>
        </div>
        <div>
          <b>Information</b>
          <div className="mt-3 grid gap-2 text-sm">
            <a href="/faq">FAQ</a>
            <a href="/contact">Contact & support</a>
            <a href="/privacy">Privacy policy</a>
            <a href="/terms">Terms & conditions</a>
            <a href="/refund">Refund policy</a>
            <a href="/admin/login">Staff login</a>
          </div>
        </div>
      </div>
      <p className="mx-auto mt-8 max-w-7xl px-5 text-xs text-slate-400">
        © Pramaan Forensics Academy · An initiative of Skill Set Go Edutech.
        Precision in Science. Integrity in Evidence.
      </p>
    </footer>
  );
}
function Layout({
  children,
  studentMode = false,
}: {
  children: React.ReactNode;
  studentMode?: boolean;
}) {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const next = localStorage.getItem("pfsa-theme") === "dark";
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
  }, []);
  const toggle = () =>
    setDark((v) => {
      const next = !v;
      localStorage.setItem("pfsa-theme", next ? "dark" : "light");
      document.documentElement.classList.toggle("dark", next);
      return next;
    });
  return (
    <div className={dark ? "dark" : ""}>
      <div className="min-h-screen bg-[#f6f7fb] text-[#14213d] dark:bg-[#08101f] dark:text-slate-100">
        {!studentMode && <Header dark={dark} toggle={toggle} />} {children}
        {!studentMode && (
          <>
            <Footer />
          </>
        )}
      </div>
    </div>
  );
}
function Title({
  tag,
  title,
  text,
}: {
  tag: string;
  title: string;
  text?: string;
}) {
  return (
    <div className="max-w-2xl">
      <p className="text-xs font-bold uppercase tracking-[.22em] text-[#b38a41]">
        {tag}
      </p>
      <h1 className="mt-2 font-serif text-3xl leading-tight md:text-4xl">
        {title}
      </h1>
      {text && (
        <p className="mt-3 leading-7 text-slate-600 dark:text-slate-300">
          {text}
        </p>
      )}
    </div>
  );
}
function Countdown() {
  const [batch, setBatch] = useState(() => upcomingBatch());
  const [left, setLeft] = useState({ d: 0, h: 0, m: 0, s: 0 });
  useEffect(() => {
    const update = () => {
      const now = Date.now(),
        next = upcomingBatch(now);
      setBatch(next);
      const x = Math.max(0, next.startAt - now);
      setLeft({
        d: Math.floor(x / 864e5),
        h: Math.floor(x / 36e5) % 24,
        m: Math.floor(x / 6e4) % 60,
        s: Math.floor(x / 1e3) % 60,
      });
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <section className="relative z-10 mx-auto -mt-10 max-w-5xl px-5">
      <div className="grid gap-5 rounded-2xl border border-[#c5a059]/30 bg-[#101f3a] px-6 py-6 text-white shadow-2xl md:grid-cols-[1fr_auto] md:items-center">
        <div>
          <p className="text-xs font-bold uppercase tracking-[.2em] text-[#e1c88a]">
            Upcoming batch · {batch.name}
          </p>
          <h2 className="mt-1 font-serif text-2xl">
            Next Internship Batch —{" "}
            {new Intl.DateTimeFormat("en-IN", {
              day: "numeric",
              month: "long",
              year: "numeric",
              timeZone: "Asia/Kolkata",
            }).format(new Date(batch.startAt))}
          </h2>
          <p className="mt-1 text-sm text-white/70">
            25 candidates per batch. Monthly commencement on the 1st · Asia/Kolkata. Assignments can be completed
            beyond the batch end date.
          </p>
        </div>
        <div className="flex gap-2">
          {Object.entries(left).map(([k, v]) => (
            <div
              key={k}
              className="min-w-13 rounded-lg bg-white/10 px-2 py-2 text-center"
            >
              <b className="block text-xl">{String(v).padStart(2, "0")}</b>
              <small className="text-[9px] uppercase text-white/60">{k}</small>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
function Card({ p, onApply }: { p: Programme; onApply?: () => void }) {
  return (
    <article
      id={p.id}
      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-1 hover:shadow-lg dark:border-white/10 dark:bg-[#101a2d]"
    >
      <div className="flex items-start justify-between gap-3">
        <span className="rounded-full bg-[#c5a059]/15 px-3 py-1 text-xs font-bold text-[#896421]">
          {p.domain}
        </span>
        {p.featured && (
          <span className="text-xs font-bold text-[#c5a059]">Featured</span>
        )}
      </div>
      <h3 className="mt-5 font-serif text-xl">{p.title}</h3>
      <p className="mt-2 min-h-14 text-sm leading-6 text-slate-600 dark:text-slate-300">
        {p.description}
      </p>
      <p className="mt-4 text-xs text-slate-500">
        {p.duration} · {p.mode}
      </p>
      <div className="mt-5 flex gap-2">
        <button
          onClick={onApply}
          className="rounded-lg bg-[#101f3a] px-3 py-2 text-sm font-bold text-white dark:bg-[#c5a059] dark:text-[#101f3a]"
        >
          Enroll now
        </button>
        <a
          href={"/internships#" + p.id}
          className="rounded-lg px-3 py-2 text-sm font-bold"
        >
          Details <ArrowRight className="inline" size={15} />
        </a>
      </div>
    </article>
  );
}
function Home() {
  const [store] = useStore();
  const apply = (id: string) =>
    window.location.assign("/register?programme=" + encodeURIComponent(id));
  return (
    <>
      <BatchReminder />
      <section className="public-hero overflow-hidden bg-[#eef2f5] dark:bg-[#0c1527]">
        <div className="mx-auto public-hero-grid grid max-w-7xl gap-10 px-5 pb-24 pt-16 md:grid-cols-[1.05fr_.95fr] md:items-center md:pt-22">
          <div>
            <p className="public-hero-badge inline-flex items-center gap-2 rounded-full border border-[#c5a059]/40 bg-white px-3 py-1 text-xs font-bold uppercase tracking-wider text-[#8c6727] dark:bg-white/5">
              <ShieldCheck size={14} /> Internship management platform
            </p>
            <h1 className="mt-5 font-serif text-5xl leading-[.98] md:text-7xl">
              Investigate.
              <br />
              <em className="text-[#b88b3d]">Discover.</em>
              <br />
              Build Your Future.
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-8 text-slate-600 dark:text-slate-300">
              Digital Forensics Internship Program: a one-month virtual
              internship with flexible completion timelines. Enroll for {enrollmentFee}{" "}
              and complete guided assignments at your own pace. An initiative of
              Skill Set Go Edutech.
            </p>
            <div className="public-hero-actions mt-8 flex flex-wrap gap-3">
              <a
                href="/internships"
                className="rounded-xl bg-[#101f3a] px-5 py-3 font-bold text-white shadow-lg dark:bg-[#c5a059] dark:text-[#101f3a]"
              >
                Explore internships <ArrowRight className="inline" size={17} />
              </a>
              <a
                href="#how"
                className="rounded-xl border border-slate-300 px-5 py-3 font-bold dark:border-white/20"
              >
                How it works
              </a>
            </div>
          </div>
          <div className="relative mx-auto w-full max-w-md">
            <div className="absolute -inset-10 rounded-full bg-[#c5a059]/15 blur-3xl" />
            <div className="relative rounded-[2rem] border border-white bg-white/80 p-4 shadow-2xl dark:border-white/10 dark:bg-[#101a2d]">
              <img
                src="/assets/pfsa-logo.jpeg"
                alt="Forensic fingerprint investigator"
                className="aspect-square w-full rounded-[1.5rem] object-cover object-top mix-blend-multiply dark:mix-blend-normal"
              />
            </div>
          </div>
        </div>
      </section>
      <Countdown />
      <section className="mx-auto max-w-7xl px-5 py-22">
        <Title
          tag="Explore programmes"
          title="Learning pathways, built around practice."
          text={`Choose from six forensic domains. ${enrollmentFee} enrollment includes your portal, learning resources and completion documents after successful fulfillment and approval.`}
        />
        <div className="mt-8 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {store?.programmes.slice(0, 6).map((p) => (
            <Card key={p.id} p={p} onApply={() => apply(p.id)} />
          ))}
        </div>
      </section>
      <section id="how" className="bg-[#101f3a] py-20 text-white">
        <div className="mx-auto max-w-7xl px-5">
          <Title
            tag="The learning journey"
            title="From application to a verifiable record."
            text="A transparent, review-led workflow for programme delivery and documents."
          />
          <div className="mt-10 grid gap-4 md:grid-cols-4">
            {[
              [
                "01",
                "Discover & apply",
                "Complete official registration and payment for your chosen programme.",
              ],
              ["02", "Receive your access", accessDelivery],
              [
                "03",
                "Learn at your pace",
                "Complete four guided assignments, including after your official batch end date.",
              ],
              [
                "04",
                "Earn included credentials",
                "Receive completion credentials after successful fulfillment and staff approval. No additional completion-document fee for paid candidates.",
              ],
            ].map(([n, t, d]) => (
              <div
                key={n}
                className="rounded-xl border border-white/15 bg-white/5 p-5"
              >
                <span className="text-[#e1c88a]">{n}</span>
                <h3 className="mt-8 font-serif text-xl">{t}</h3>
                <p className="mt-3 text-sm leading-6 text-white/65">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
      <section className="mx-auto max-w-7xl px-5 py-22">
        <div className="grid gap-12 lg:grid-cols-[1fr_.9fr]">
          <ProgramEntitlements enrollLink />
          <a
            href="/verify"
            className="rounded-2xl bg-[#c5a059] p-8 text-[#101f3a]"
          >
            <QrCode size={34} />
            <h3 className="mt-12 font-serif text-3xl">Verify a document</h3>
            <p className="mt-3 leading-7">
              Enter its number or open its QR destination to view its published
              status.
            </p>
          </a>
        </div>
      </section>
    </>
  );
}
function Courses() {
  const [store] = useStore();
  return (
    <main className="mx-auto max-w-7xl px-5 py-16">
      <Title
        tag="Courses"
        title="Purposeful foundations for careful practice."
        text="Course details and availability can be managed in the admin portal."
      />
      <div className="mt-9 grid gap-5 md:grid-cols-3">
        {store?.courses.map((c) => (
          <article
            key={c.title}
            className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#101a2d]"
          >
            <BookOpen className="text-[#b48a42]" />
            <p className="mt-5 text-xs font-bold uppercase tracking-widest text-[#9c742f]">
              {c.level}
            </p>
            <h2 className="mt-2 font-serif text-2xl">{c.title}</h2>
            <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300">
              {c.description}
            </p>
            <a
              href={"/enroll?type=course&programme="+encodeURIComponent(c.title)}
              className="mt-6 inline-block font-bold text-[#9c742f]"
            >
              Request details →
            </a>
          </article>
        ))}
      </div>
    </main>
  );
}
function Info({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <main className="mx-auto max-w-4xl px-5 py-16">
      <Title tag="Pramaan Forensics Academy" title={title} />
      <article className="mt-8 space-y-7 rounded-2xl border border-slate-200 bg-white p-6 leading-7 text-slate-700 dark:border-white/10 dark:bg-[#101a2d] dark:text-slate-200">
        {children}
      </article>
    </main>
  );
}
function FAQ() {
  return (
    <Info title="Frequently asked questions">
      <p>
        Revised paid-enrollment information. Previously agreed legacy terms and
        entitlements remain applicable.
      </p>
      {programFaqs.map(([question, answer]) => (
        <details
          key={question}
          className="rounded-xl border border-slate-200 p-4 dark:border-white/10"
        >
          <summary className="cursor-pointer font-bold">{question}</summary>
          <p className="mt-3 leading-7">{answer}</p>
        </details>
      ))}
    </Info>
  );
}
function Contact() {
  return (
    <Info title="Contact & support">
      <p>
        For applications, tasks, documents or payments, send a support request
        from your student workspace. Staff can follow your request and mark it
        resolved.
      </p>
      <a
        href="/student"
        className="inline-block rounded-lg bg-[#101f3a] px-5 py-3 font-bold text-white"
      >
        Open student support
      </a>
      <p>New applicants must complete the official enrollment process.</p>
      <a href="/register">View enrollment details</a>
    </Info>
  );
}
function PolicyContent({
  title,
  sections,
}: {
  title: string;
  sections: readonly PolicySection[];
}) {
  return (
    <Info title={title}>
      <p>
        <b>Updated:</b> {policyUpdated}
      </p>
      {sections.map((section) => (
        <section key={section.title}>
          <h2 className="font-serif text-2xl">{section.title}</h2>
          {section.paragraphs.map((paragraph) => (
            <p key={paragraph} className="mt-3">
              {paragraph}
            </p>
          ))}
        </section>
      ))}
      <nav aria-label="Related policies" className="flex flex-wrap gap-5">
        <a href="/terms">Terms &amp; conditions</a>
        <a href="/refund">Refund policy</a>
        <a href="/privacy">Privacy policy</a>
        <a href="/faq">FAQs</a>
        <a href="/register">Official enrollment</a>
      </nav>
    </Info>
  );
}
function Privacy() {
  return <PolicyContent title="Privacy policy" sections={privacySections} />;
}
function Terms() {
  return <PolicyContent title="Terms & conditions" sections={termsSections} />;
}
function Refund() {
  return <PolicyContent title="Refund policy" sections={refundSections} />;
}
export function Platform({ page }: { page: Page }) {
  const content =
    page === "home" ? (
      <><Home /><WorkshopTeaser/></>
    ) : page === "workshops" ? (
      <Workshops/>
    ) : page === "enroll" ? (
      <NativeEnrollmentPage/>
    ) : page === "courses" ? (
      <Courses />
    ) : page === "faq" ? (
      <FAQ />
    ) : page === "contact" ? (
      <Contact />
    ) : page === "privacy" ? (
      <Privacy />
    ) : page === "terms" ? (
      <Terms />
    ) : (
      <Refund />
    );
  return <Layout>{content}</Layout>;
}
