import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
const url = "https://rxiqubmkzqvspnzdasiz.supabase.co",
  key = "sb_publishable_njEa_dFKOjPf886kpx-rQw_VJUhUk2q";
const create = () =>
  createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
const admin = create(),
  mobile = create(),
  network = create(),
  legacy = create(),
  all = [admin, mobile, network, legacy],
  subscriptions = [];
const password = "QA-Community-Permanent93!";
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function login(client, email, pw = password) {
  const r = await client.auth.signInWithPassword({ email, password: pw });
  assert.ifError(r.error);
  return r.data.user;
}
async function rpc(client, name, args = {}) {
  const r = await client.rpc(name, args);
  if (r.error) throw Error(r.error.message);
  return r.data;
}
async function subscribe(client, channel, events) {
  const sub = client
    .channel("qa-" + channel + "-" + crypto.randomUUID(), {
      config: { postgres_changes_options: { wait: true } },
    })
    .on("system", {}, (p) =>
      console.log("Realtime", channel, p.status, p.message),
    )
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "pfsa_community_messages",
        filter: "channel_id=eq." + channel,
      },
      (p) => events.push(p.new),
    );
  subscriptions.push([client, sub]);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Error("Realtime subscribe timeout")),
      15000,
    );
    sub.subscribe((status, error) => {
      if (status === "SUBSCRIBED") {
        clearTimeout(timer);
        resolve();
      } else if (["CHANNEL_ERROR", "TIMED_OUT"].includes(status)) {
        clearTimeout(timer);
        reject(Error(status + ": " + error?.message));
      }
    });
  });
}
async function received(events, id) {
  const until = Date.now() + 10000;
  while (!events.some((m) => m.id === id) && Date.now() < until)
    await pause(100);
  assert.ok(
    events.some((m) => m.id === id),
    "Authorized subscriber did not receive message " + id,
  );
}
let uploaded;
try {
  await login(
    admin,
    "admin@skillsetgoedutech.in",
    process.env.PFSA_TEST_ADMIN_PASSWORD,
  );
  if (process.argv[2] === "setup") {
    for (const kind of ["mobile", "network", "legacy"]) {
      const email = `community-ui-${kind}@example.invalid`,
        login_id = `community-ui-${kind}`,
        temp = "QA-Community-Temporary82!";
      const r = await admin.functions.invoke("pfsa-enrollment", {
        body: {
          action: "provision",
          email,
          login_id,
          name: "Community QA " + kind,
          password: temp,
          programme: kind === "network" ? "network" : "mobile",
          batch: "A2/2026",
          status: "active",
          payment_confirmed: true,
          profile_validated: true,
          payment_reference: "COMMUNITY-QA-NO-REAL-PAYMENT-" + kind,
        },
      });
      if (r.error) {
        let msg = r.error.message;
        try {
          msg = (await r.error.context.json()).error;
        } catch {}
        throw Error(msg);
      }
      console.log(
        JSON.stringify({ kind, id: r.data.user_id, email, login_id }),
      );
      const client = create();
      await login(client, email, temp);
      const changed = await client.functions.invoke("pfsa-enrollment", {
        body: { action: "change-password", password },
      });
      assert.ifError(changed.error);
      await client.auth.signOut({ scope: "local" });
    }
  } else {
    const a = await login(mobile, "community-ui-mobile@example.invalid"),
      b = await login(network, "community-ui-network@example.invalid");
    await login(legacy, "community-ui-legacy@example.invalid");
    const allowed = await rpc(mobile, "pfsa_community_overview");
    assert.deepEqual(
      allowed.channels.map((c) => c.id),
      ["general", "mobile"],
    );
    const noCommunity = await legacy.rpc("pfsa_community_overview");
    assert.ok(noCommunity.error);
    const generalEvents = [],
      forbiddenEvents = [],
      adminMobile = [],
      networkAfterBlock = [];
    await Promise.all([
      subscribe(network, "general", generalEvents),
      subscribe(network, "mobile", forbiddenEvents),
      subscribe(admin, "mobile", adminMobile),
    ]);
    const clientKey = crypto.randomUUID();
    const first = await rpc(mobile, "pfsa_send_community_message", {
      channel: "general",
      message_body:
        "[Temporary system test] General community realtime verification.",
      reply_message: null,
      client_key: clientKey,
    });
    await received(generalEvents, first.id);
    const duplicate = await rpc(mobile, "pfsa_send_community_message", {
      channel: "general",
      message_body: first.body,
      reply_message: null,
      client_key: clientKey,
    });
    assert.equal(duplicate.id, first.id);
    const answer = await rpc(network, "pfsa_send_community_message", {
      channel: "general",
      message_body: "[Temporary system test] Reply verification.",
      reply_message: first.id,
      client_key: crypto.randomUUID(),
    });
    assert.equal(answer.reply_to, first.id);
    await pause(1100);
    const privateMessage = await rpc(mobile, "pfsa_send_community_message", {
      channel: "mobile",
      message_body:
        "[Temporary system test] Mobile-only permission verification.",
      reply_message: null,
      client_key: crypto.randomUUID(),
    });
    await received(adminMobile, privateMessage.id);
    await pause(1200);
    assert.ok(
      !forbiddenEvents.some((m) => m.id === privateMessage.id),
      "Unauthorized realtime event leaked",
    );
    const leaked = await network
      .from("pfsa_community_messages")
      .select("id")
      .eq("channel_id", "mobile");
    assert.ifError(leaked.error);
    assert.equal(leaked.data.length, 0);
    const report = await rpc(network, "pfsa_report_community_message", {
      message_id: first.id,
      report_reason: "Temporary system-test report; no real abuse.",
    });
    const queue = await rpc(admin, "pfsa_community_report_queue", {
      queue_status: "open",
      before_report: null,
      page_size: 25,
    });
    assert.ok(queue.some((r) => r.id === report));
    await rpc(admin, "pfsa_moderate_community_message", {
      message_id: first.id,
      moderation_action: "hide",
      moderation_note: "Temporary system test moderation.",
    });
    const hidden = await mobile
      .from("pfsa_community_messages")
      .select("body,removed")
      .eq("id", first.id)
      .single();
    assert.ifError(hidden.error);
    assert.equal(hidden.data.removed, true);
    assert.equal(hidden.data.body, "[Message removed by an administrator]");
    await rpc(admin, "pfsa_moderate_community_message", {
      message_id: first.id,
      moderation_action: "restore",
      moderation_note: "Restore temporary system test.",
    });
    await rpc(admin, "pfsa_resolve_community_report", {
      report_id: report,
      resolution_status: "resolved",
      resolution_note: "Temporary test completed. No real abuse report.",
    });
    await rpc(admin, "pfsa_restrict_community_account", {
      candidate: b.id,
      restriction_mode: "muted",
      duration_hours: 1,
      restriction_reason: "Temporary system-test mute.",
    });
    const muted = await network.rpc("pfsa_send_community_message", {
      channel: "general",
      message_body: "Must not be posted",
      client_key: crypto.randomUUID(),
    });
    assert.ok(muted.error);
    await rpc(admin, "pfsa_restrict_community_account", {
      candidate: b.id,
      restriction_mode: "blocked",
      duration_hours: 1,
      restriction_reason: "Temporary system-test block.",
    });
    const portal = await rpc(network, "pfsa_access_status");
    assert.equal(portal.authorized, true);
    const afterBlock = await rpc(mobile, "pfsa_send_community_message", {
      channel: "general",
      message_body:
        "[Temporary system test] Blocked subscription must not receive this.",
      client_key: crypto.randomUUID(),
    });
    await pause(1500);
    assert.ok(
      !generalEvents.some((m) => m.id === afterBlock.id),
      "Blocked subscriber received new content",
    );
    await rpc(admin, "pfsa_restrict_community_account", {
      candidate: b.id,
      restriction_mode: "none",
      duration_hours: 0,
      restriction_reason: "Temporary system test completed; restored.",
    });
    await rpc(admin, "pfsa_admin_change_domain", {
      candidate: b.id,
      new_programme: "mobile",
      expected_programme: "network",
      change_reason: "Temporary community authorization test.",
    });
    await pause(1100);
    const afterTransfer = await rpc(mobile, "pfsa_send_community_message", {
      channel: "mobile",
      message_body:
        "[Temporary system test] Updated domain permission without a new token.",
      client_key: crypto.randomUUID(),
    });
    await received(forbiddenEvents, afterTransfer.id);
    await rpc(admin, "pfsa_admin_change_domain", {
      candidate: b.id,
      new_programme: "network",
      expected_programme: "mobile",
      change_reason: "Restore temporary candidate domain after test.",
    });
    const path = `${a.id}/community-qa/${crypto.randomUUID()}.txt`;
    const up = await mobile.storage
      .from("pfsa-files")
      .upload(
        path,
        new Blob(["Synthetic expired-batch submission test"], {
          type: "text/plain",
        }),
      );
    assert.ifError(up.error);
    uploaded = [mobile, path];
    const submitted = await mobile
      .from("pfsa_records")
      .insert({
        kind: "submission",
        user_id: a.id,
        data: {
          programme: "mobile",
          week: 1,
          status: "submitted",
          description:
            "Temporary self-paced API test after official batch end.",
          path,
          filename: "community-qa.txt",
        },
      });
    assert.ifError(submitted.error);
    console.log(
      "PASS: realtime delivery, cross-domain event denial, no repeat sends, replies, reporting/moderation, mute/block isolation, live permission changes without token refresh, and expired-batch submission.",
    );
  }
} finally {
  if (uploaded) {
    const r = await uploaded[0].storage
      .from("pfsa-files")
      .remove([uploaded[1]]);
    if (r.error) console.error("Storage cleanup required: " + uploaded[1]);
  }
  for (const [c, s] of subscriptions) await c.removeChannel(s);
  await Promise.allSettled(all.map((c) => c.auth.signOut({ scope: "local" })));
}
