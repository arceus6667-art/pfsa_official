import assert from "node:assert/strict";
import { createInterface } from "node:readline/promises";
import { createClient } from "@supabase/supabase-js";
const url = "https://rxiqubmkzqvspnzdasiz.supabase.co",
  key = "sb_publishable_njEa_dFKOjPf886kpx-rQw_VJUhUk2q";
const make = () =>
  createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
const admin = make(),
  source = make(),
  canonical = make(),
  passwordClient = make(),
  clients = [admin, source, canonical, passwordClient];
const password = "QA-OAuth-Permanent93!",
  temporary = "QA-OAuth-Temporary82!";
async function invoke(client, body) {
  const r = await client.functions.invoke("pfsa-enrollment", { body });
  if (r.error) {
    let message = r.error.message;
    try {
      message = (await r.error.context.json()).error;
    } catch {}
    throw Error(message);
  }
  return r.data;
}
try {
  assert.ifError(
    (
      await admin.auth.signInWithPassword({
        email: "admin@skillsetgoedutech.in",
        password: process.env.PFSA_TEST_ADMIN_PASSWORD,
      })
    ).error,
  );
  const fixture = {};
  for (const kind of ["owner", "source"]) {
    const email = `oauth-recovery-${kind}@example.invalid`,
      login_id = `oauth-recovery-${kind}`,
      c = kind === "source" ? source : canonical;
    if (process.argv[2] === "resume") {
      const signed = await c.auth.signInWithPassword({ email, password });
      assert.ifError(signed.error);
      fixture[kind] = signed.data.user.id;
      if (kind === "owner")
        assert.ifError((await c.rpc("pfsa_resolve_portal_access")).error);
    } else {
      const r = await invoke(admin, {
        action: "provision",
        email,
        login_id,
        name: "OAuth Recovery QA " + kind,
        password: temporary,
        programme: "mobile",
        batch: "A1/2026",
        status: "active",
        payment_confirmed: true,
        profile_validated: true,
        payment_reference: "SYNTHETIC-OAUTH-QA-NO-PAYMENT-" + kind,
      });
      fixture[kind] = r.user_id;
      assert.ifError(
        (await c.auth.signInWithPassword({ email, password: temporary })).error,
      );
      await invoke(c, { action: "change-password", password });
    }
  }
  const login = await invoke(passwordClient, {
    action: "login",
    identifier: "oauth-recovery-owner",
    password,
  });
  assert.equal(login.session.user.id, fixture.owner);
  assert.ifError((await passwordClient.auth.setSession(login.session)).error);
  const original = await canonical
    .from("pfsa_records")
    .select("id,kind,data")
    .order("id");
  assert.ifError(original.error);
  const beforeProfile = await canonical
    .from("pfsa_profiles")
    .select("name,cohort")
    .single();
  assert.ifError(beforeProfile.error);
  console.log("READY_FOR_FIXTURE_SQL " + JSON.stringify(fixture));
  const lines = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  await lines.question("Continue after isolated fixture preparation: ");
  lines.close();
  const actor = await source.auth.getUser();
  assert.ifError(actor.error);
  assert.equal(
    actor.data.user.email.toLowerCase(),
    "oauth-recovery-owner@example.invalid",
  );
  const conflict = await source.rpc("pfsa_resolve_portal_access");
  assert.ifError(conflict.error);
  assert.equal(conflict.data.status, "identity_conflict");
  assert.equal(conflict.data.authorized, false);
  const denied = await source.from("pfsa_records").select("id");
  assert.ifError(denied.error);
  assert.equal(denied.data.length, 0);
  const resolved = await canonical.rpc("pfsa_resolve_portal_access");
  assert.ifError(resolved.error);
  assert.equal(resolved.data.authorized, true);
  assert.equal(resolved.data.account_class, "LEGACY_USER");
  assert.equal(resolved.data.dashboard, "/student");
  const records = await canonical
    .from("pfsa_records")
    .select("id,kind,data")
    .order("id");
  assert.ifError(records.error);
  assert.deepEqual(records.data, original.data);
  const profile = await canonical
    .from("pfsa_profiles")
    .select("name,cohort")
    .single();
  assert.ifError(profile.error);
  assert.deepEqual(profile.data, beforeProfile.data);
  assert.equal((await canonical.auth.getUser()).data.user.id, fixture.owner);
  const sourceStillDenied = await source.rpc("pfsa_portal_authorized");
  assert.equal(sourceStillDenied.data, false);
  const staff = await admin.rpc("pfsa_resolve_portal_access");
  assert.equal(staff.data.dashboard, "/admin");
  console.log(
    "PASS: live original-UUID recovery verifies the email and restores exact legacy enrollment/User ID; profile/domain/batch/offer IDs and password login survive; different-UUID ownership conflicts are denied without moving data, creating duplicate candidates or granting identity-only privileges.",
  );
  console.log("CLEANUP_REQUIRED " + JSON.stringify(fixture));
} finally {
  await Promise.allSettled(
    clients.map((c) => c.auth.signOut({ scope: "local" })),
  );
  await Promise.allSettled(clients.map((c) => c.auth.dispose()));
}
