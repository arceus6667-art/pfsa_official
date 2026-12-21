"use client";
import {NativeEnrollment} from "./native-enrollment";
import { cloud } from "@/lib/pfsa-cloud";
import {
  enrollmentDescription,
  enrollmentTitle,
} from "@/lib/enrollment";
import "./auth-access.css";
import { ProgramEntitlements } from "./program-entitlements";
export function EnrollmentNotice({ detail }: { detail?: string }) {
  return (
    <main className="pfsa-access">
      <a className="access-home" href="/">
        Academy home
      </a>
      <section
        className="access-card"
        style={{
          maxWidth: 900,
          margin: "6vh auto",
          background: "var(--cloud-card, white)",
          borderRadius: 20,
        }}
      >
        <img
          src="/assets/documents/academy-logo.png"
          alt="Pramaan Forensics Academy"
          style={{ height: 90, objectFit: "contain", marginBottom: 24 }}
        />
        <small>INTERNSHIP ENROLLMENT</small>
        <h1
          style={{
            fontSize: "clamp(1.7rem,4vw,2.25rem)",
            lineHeight: 1.2,
            margin: "16px 0",
          }}
        >
          {enrollmentTitle}
        </h1>
        <p>{enrollmentDescription}</p>
        {detail && <p role="status">{detail}</p>}
        <NativeEnrollment/>
        <div style={{ marginBottom: 24 }}>
          <ProgramEntitlements />
        </div>
        <nav
          aria-label="Enrollment policies"
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 12,
            marginBottom: 20,
          }}
        >
          <a href="/terms">Terms &amp; conditions</a>
          <a href="/refund">Refund policy</a>
          <a href="/privacy">Privacy policy</a>
          <a href="/faq">FAQs</a>
        </nav>
        <p>
          Already have an authorized account? Continue with your existing
          sign-in method.
        </p>
        <a href="/login">Sign in</a>
        <button
          type="button"
          style={{ marginLeft: 20 }}
          onClick={async () => {
            await cloud.auth.signOut({ scope: "local" });
            window.location.assign("/login");
          }}
        >
          Use another account
        </button>
      </section>
    </main>
  );
}
