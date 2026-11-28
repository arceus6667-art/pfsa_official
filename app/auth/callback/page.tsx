"use client";
import { useEffect, useRef, useState } from "react";
import { cloud } from "@/lib/pfsa-cloud";
import { confirmDocumentName } from "@/lib/auth-flow";
import {
  completePendingApplication,
  rememberProgramme,
} from "@/lib/application-flow";
import { accessStatus, assertAccessResolution } from "@/lib/enrollment";
import { verifiedOAuthUser } from "@/lib/oauth-session";
import { EnrollmentNotice } from "@/components/enrollment-notice";
import "@/components/auth-access.css";

type Outcome =
  | { enrollment: true }
  | { destination: "/admin" | "/student" | "/onboarding" | "/change-password" };
async function verifyCallback(): Promise<Outcome> {
  const params = new URLSearchParams(window.location.search);
  if (params.has("error"))
    throw Error(
      "Google sign-in did not complete. " +
        (params.get("error_description") || "Return to sign in and try again."),
    );
  const selected = params.get("programme");
  if (selected) rememberProgramme(selected);
  await verifiedOAuthUser(cloud.auth);
  const access = await accessStatus();
  assertAccessResolution(access);
  if (access.status === "unregistered") return { enrollment: true };
  if (access.must_change_password) return { destination: "/change-password" };
  if (access.dashboard === "/admin") return { destination: "/admin" };
  // Read the verified Supabase UUID; never select a profile from a submitted email.
  const {
    data: { user },
    error,
  } = await cloud.auth.getUser();
  if (error) throw error;
  if (!user)
    throw Error("Your session could not be verified. Please sign in again.");
  const profile = await cloud
    .from("pfsa_profiles")
    .select("name_confirmed_at")
    .eq("id", user.id)
    .maybeSingle();
  if (profile.error)
    throw Error(
      "Your profile could not be loaded. Retry verification; no new registration is required.",
    );
  if (!profile.data?.name_confirmed_at) {
    const hasGoogle = user.identities?.some(
      (identity) => identity.provider === "google",
    );
    if (!hasGoogle && user.user_metadata.name)
      await confirmDocumentName(String(user.user_metadata.name));
    else return { destination: "/onboarding" };
  }
  await completePendingApplication(user.id);
  return { destination: "/student" };
}
export default function Callback() {
  const [error, setError] = useState(""),
    [enrollment, setEnrollment] = useState(false),
    [attempt, setAttempt] = useState(0);
  const task = useRef<Promise<Outcome> | null>(null);
  useEffect(() => {
    let active = true;
    // One complete pipeline per attempt, including StrictMode's double effect. Rejected tasks are reset only by an explicit retry.
    task.current ??= verifyCallback();
    void task.current
      .then((outcome) => {
        if (!active) return;
        if ("enrollment" in outcome) {
          setEnrollment(true);
          return;
        }
        window.history.replaceState(null, "", "/auth/callback");
        window.location.replace(outcome.destination);
      })
      .catch((reason) => {
        if (active)
          setError(
            reason instanceof Error
              ? reason.message
              : String(
                  reason?.message ||
                    "Account verification failed. Please retry.",
                ),
          );
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  if (enrollment) return <EnrollmentNotice />;
  return (
    <main className="pfsa-access">
      <section
        className="access-card"
        style={{
          maxWidth: 540,
          margin: "12vh auto",
          background: "white",
          borderRadius: 20,
        }}
      >
        <h2>
          {error
            ? "Unable to verify sign-in"
            : "Verifying your academy account…"}
        </h2>
        {error ? (
          <>
            <p role="alert">{error}</p>
            <p>
              Your existing account, documents and payments have not been
              changed.
            </p>
            <button
              onClick={() => {
                task.current = null;
                setError("");
                setAttempt((n) => n + 1);
              }}
            >
              Retry verification
            </button>
            <p>
              <a href="/login">Return to sign in</a>
            </p>
            <p>
              <a href="/contact">Contact academy support</a>
            </p>
          </>
        ) : (
          <p role="status">
            Please wait while we verify your session and existing candidate
            records.
          </p>
        )}
      </section>
    </main>
  );
}
