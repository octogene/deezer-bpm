import assert from "node:assert/strict";
import { test } from "node:test";
import { createContentScriptEnvironment } from "./dom/harness.mjs";
import { createStorage, openSidebar, settle } from "./dom/sidebar-harness.mjs";

const THEME_KEY = "dbpm:theme";
const ACCENT = "--tempo-colors-background-accent-primary-default";

test("saves Deezer's colors, and again when they change", async (t) => {
  const store = {};
  const { window, document, DeezerBpm } = createContentScriptEnvironment({
    storage: createStorage(store),
  });
  // Stops the timer, which would keep the test running.
  t.after(() => window.close());
  const root = document.documentElement;
  root.dataset.theme = "dark";
  root.style.setProperty(ACCENT, "#ad47ff");

  DeezerBpm.theme.initTheme({ intervalMs: 10 });
  await settle();
  assert.deepEqual(store[THEME_KEY], {
    scheme: "dark",
    colors: { "--purple": "#ad47ff" },
  });

  // Deezer applies the user's accent color late, through a style sheet.
  const sheet = document.createElement("style");
  sheet.textContent = `:root { ${ACCENT}: #00c27a !important; }`;
  document.head.append(sheet);
  await settle();
  assert.equal(store[THEME_KEY].colors["--purple"], "#00c27a");

  sheet.remove();
  root.style.setProperty(ACCENT, "#8000ff");
  root.dataset.theme = "light";
  await settle();
  assert.deepEqual(store[THEME_KEY], {
    scheme: "light",
    colors: { "--purple": "#8000ff" },
  });
});

test("saves nothing when Deezer's colors cannot be found", async (t) => {
  const store = {};
  const { window, DeezerBpm } = createContentScriptEnvironment({
    storage: createStorage(store),
  });

  t.after(() => window.close());

  DeezerBpm.theme.initTheme({ intervalMs: 10 });
  await settle();

  assert.deepEqual(store, {});
});

test("the sidebar uses the saved colors and follows changes", async () => {
  const theme = (scheme, bg) => ({ scheme, colors: { "--bg": bg } });
  const page = await openSidebar({
    store: { [THEME_KEY]: theme("dark", "#000000") },
  });
  const { style } = page.document.documentElement;
  assert.equal(style.getPropertyValue("--bg"), "#000000");

  await page.window.chrome.storage.local.set({
    [THEME_KEY]: theme("light", "#ffffff"),
  });
  await settle();

  assert.equal(style.getPropertyValue("--bg"), "#ffffff");
  assert.equal(style.getPropertyValue("color-scheme"), "light");
});
