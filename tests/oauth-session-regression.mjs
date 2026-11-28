import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
const transpile = (file) =>
  ts
    .transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.ESNext },
    })
    .outputText.replace(/^import .*?;\s*$/gm, "")
    .replace(/export /g, "");
const { verifiedOAuthUser } = new Function(
  transpile("lib/oauth-session.ts") + ";return {verifiedOAuthUser};",
)();

// Exercise the installed Supabase SDK's automatic PKCE path, not a mocked implementation of the exchange.
let pageUrl = new URL(
    "https://academy.example/auth/callback?code=single-use-code",
  ),
  tokenRequests = 0;
globalThis.window = {
  location: {
    get href() {
      return pageUrl.href;
    },
    get search() {
      return pageUrl.search;
    },
    get hash() {
      return pageUrl.hash;
    },
  },
  history: {
    state: null,
    replaceState(_s, _t, url) {
      pageUrl = new URL(url, pageUrl);
    },
  },
  addEventListener() {},
  removeEventListener() {},
};
globalThis.document = { visibilityState: "visible" };
const storage = new Map([
  [
    "sb-oauth-regression-auth-token-code-verifier",
    JSON.stringify("test-code-verifier"),
  ],
]);
const user = {
  id: "00000000-0000-0000-0000-000000000001",
  aud: "authenticated",
  role: "authenticated",
  email: "existing@example.invalid",
  email_confirmed_at: new Date().toISOString(),
  app_metadata: { provider: "google", providers: ["google"] },
  user_metadata: {},
  created_at: new Date().toISOString(),
};
const token = [
  { alg: "HS256", typ: "JWT" },
  {
    sub: user.id,
    exp: Math.floor(Date.now() / 1000) + 3600,
    role: "authenticated",
  },
  "signature",
]
  .map((v) =>
    Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString(
      "base64url",
    ),
  )
  .join(".");
const { createClient } = await import("@supabase/supabase-js");
const sdk = createClient(
  "https://oauth-regression.supabase.co",
  "test-publishable-key",
  {
    auth: {
      flowType: "pkce",
      persistSession: true,
      autoRefreshToken: false,
      storage: {
        getItem: (k) => storage.get(k) || null,
        setItem: (k, v) => storage.set(k, v),
        removeItem: (k) => storage.delete(k),
      },
    },
    global: {
      fetch: async (input) => {
        const url = String(input);
        if (url.includes("/token")) {
          tokenRequests++;
          return new Response(
            JSON.stringify({
              access_token: token,
              refresh_token: "refresh-token",
              expires_in: 3600,
              token_type: "bearer",
              user,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/user"))
          return new Response(JSON.stringify(user), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        throw Error("Unexpected request " + url);
      },
    },
  },
);
try {
  const capturedCode = pageUrl.searchParams.get("code");
  const first = await verifiedOAuthUser(sdk.auth);
  assert.equal(first.id, user.id);
  assert.equal(tokenRequests, 1);
  assert.equal(pageUrl.searchParams.has("code"), false);
  const refresh = await verifiedOAuthUser(sdk.auth);
  assert.equal(refresh.id, user.id);
  assert.equal(
    tokenRequests,
    1,
    "Refreshing a valid session must not exchange the code again",
  );
  const secondExchange = await sdk.auth.exchangeCodeForSession(capturedCode);
  assert.ok(
    secondExchange.error,
    "The old callback must reproduce the consumed-verifier failure",
  );
  assert.equal(
    tokenRequests,
    1,
    "The redundant exchange fails locally after the SDK consumed its verifier",
  );
  assert.equal(
    (await sdk.auth.getSession()).data.session.user.id,
    user.id,
    "The old callback falsely displays enrollment even though a valid existing session is saved",
  );
} finally {
  await sdk.auth.dispose();
  delete globalThis.window;
  delete globalThis.document;
}

let release;
const order = [];
const fake = {
  initialize: () =>
    new Promise((resolve) => {
      release = () => {
        order.push("initialized");
        resolve({ error: null });
      };
    }),
  getSession: async () => {
    order.push("session");
    return { error: null, data: { session: {} } };
  },
  getUser: async () => {
    order.push("user");
    return { error: null, data: { user } };
  },
};
const pending = verifiedOAuthUser(fake);
assert.deepEqual(order, []);
release();
await pending;
assert.deepEqual(order, ["initialized", "session", "user"]);
for (const error of [
  Error("network failure"),
  Object.assign(Error("permission denied"), { code: "42501" }),
])
  await assert.rejects(() =>
    verifiedOAuthUser({ ...fake, initialize: async () => ({ error }) }),
  );

let resolution = {
    authorized: true,
    status: "authorized",
    dashboard: "/student",
  },
  calls = [],
  redirects = [];
const cloud = {
  rpc: async (name) => {
    calls.push(name);
    if (resolution instanceof Error) return { error: resolution };
    return { data: resolution, error: null };
  },
  functions: {
    invoke: async () => {
      throw Error("Unexpected recovery call");
    },
  },
};
const gate = new Function(
  "cloud",
  "window",
  transpile("lib/enrollment.ts") +
    ";return {requirePortalAccess,accessStatus,assertAccessResolution};",
)(cloud, { location: { replace: (path) => redirects.push(path) } });
assert.equal(await gate.requirePortalAccess(), true);
assert.deepEqual(redirects, []);
resolution = { authorized: false, status: "unregistered" };
assert.equal(await gate.requirePortalAccess(), false);
assert.deepEqual(redirects, ["/register"]);
redirects = [];
for (const status of [
  "restricted",
  "identity_conflict",
  "email_unverified",
  "identity_missing",
]) {
  resolution = { authorized: false, status };
  await assert.rejects(() => gate.requirePortalAccess());
  assert.deepEqual(redirects, []);
}
for (const error of [
  Error("database outage"),
  Object.assign(Error("RLS denied"), { code: "42501" }),
]) {
  resolution = error;
  await assert.rejects(() => gate.requirePortalAccess());
  assert.deepEqual(redirects, []);
}
resolution = {
  authorized: false,
  status: "password_change",
  must_change_password: true,
};
await gate.requirePortalAccess();
assert.deepEqual(redirects, ["/change-password"]);
console.log(
  "PASS: installed SDK reproduces double-exchange failure; fixed path exchanges once, waits for initialization, preserves refresh and distinguishes unknown accounts from auth/database/RLS/network/conflict failures.",
);
