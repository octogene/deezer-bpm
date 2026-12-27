import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PANEL = "sidebar/sidebar.html";

test("each browser gets its own sidebar declaration", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "dbpm-manifest-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, "manifest.json");
  const read = () => JSON.parse(readFileSync(file, "utf8"));
  cpSync(join(ROOT, "manifest.json"), file);

  const firefox = read();
  assert.equal(firefox.sidebar_action.default_panel, PANEL);
  assert.ok(!firefox.permissions.includes("sidePanel"));

  execFileSync("node", [join(ROOT, "scripts/use-chrome-manifest.mjs")], {
    cwd: dir,
  });

  const chrome = read();
  assert.equal(chrome.side_panel.default_path, PANEL);
  assert.ok(chrome.permissions.includes("sidePanel"));
  assert.equal(chrome.sidebar_action, undefined);
});
