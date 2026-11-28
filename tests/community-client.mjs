import fs from "node:fs";
import ts from "typescript";
import assert from "node:assert/strict";
async function load(path) {
  return import(
    "data:text/javascript;base64," +
      Buffer.from(
        ts.transpileModule(fs.readFileSync(path, "utf8"), {
          compilerOptions: {
            module: ts.ModuleKind.ESNext,
            target: ts.ScriptTarget.ES2022,
          },
        }).outputText,
      ).toString("base64")
  );
}
const { mergeMessages, validCommunityText } = await load("lib/community.ts"),
  { canSubmitWork } = await load("lib/start-choice.ts");
const first = { id: 1, body: "Original" },
  second = { id: 2, body: "Second" };
assert.deepEqual(
  mergeMessages([first], [second, { ...first, body: "Moderated" }]),
  [{ ...first, body: "Moderated" }, second],
);
assert.deepEqual(mergeMessages([first], [second], 1), [second]);
assert.equal(validCommunityText("A helpful reply\nwith a new line"), true);
assert.equal(validCommunityText("  "), false);
assert.equal(validCommunityText("x".repeat(4001)), false);
assert.equal(validCommunityText("bad\u0001control"), false);
assert.equal(
  validCommunityText("<script>alert(1)</script>"),
  true,
  "Markup is handled as escaped plain text, never executable HTML",
);
assert.equal(
  canSubmitWork(
    null,
    Date.parse("2030-01-01"),
    "A2/2026",
    "PAID_ENROLLMENT_USER",
  ),
  true,
);
assert.equal(
  canSubmitWork(
    null,
    Date.parse("2026-11-01"),
    "A2/2026",
    "PAID_ENROLLMENT_USER",
  ),
  true,
);
assert.equal(
  canSubmitWork(null, Date.parse("2030-01-01"), "A2/2026", "LEGACY_USER"),
  false,
);
assert.equal(
  canSubmitWork(
    {
      mode: "regular",
      start_at: "2026-12-15",
      payment_id: null,
      legacy_access: false,
    },
    Date.parse("2026-11-29"),
    "A2/2026",
    "LEGACY_USER",
  ),
  false,
);
console.log(
  "PASS: paid self-paced dates, unchanged legacy gates, bounded message merge, update deduplication and text input limits.",
);
