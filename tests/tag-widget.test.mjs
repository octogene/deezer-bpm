import assert from "node:assert/strict";
import { test } from "node:test";
import { createContentScriptEnvironment } from "./dom/harness.mjs";
import { createStorage, settle } from "./dom/sidebar-harness.mjs";

const TAGS_KEY = "dbpm:tags:1";

async function play(store = {}) {
  let playing = "1";
  const storage = createStorage(store);
  const env = createContentScriptEnvironment({
    storage,
    resolver: { detectTrackIdFromPlayer: async () => playing },
  });
  const { window, document, DeezerBpm } = env;
  window.fetch = async () => Response.json({ title: "Song", bpm: 100 });

  const switchTo = async (trackId) => {
    playing = trackId;
    await DeezerBpm.badge.runPlayerBadgeUpdate();
    await settle();
  };
  DeezerBpm.badge.initBadge();
  await switchTo(playing);

  const input = document.querySelector(".dbpm-tag-input");
  return {
    store,
    storage,
    window,
    document,
    switchTo,
    input,
    button: document.querySelector(".dbpm-tag-btn"),
    isOpen: () => document.querySelector(".dbpm-tag-widget--open") !== null,
    press: async (key) => {
      input.dispatchEvent(
        new window.KeyboardEvent("keydown", { key, bubbles: true }),
      );
      await settle();
    },
  };
}

test("tags the playing song", async () => {
  const { store, button, input, isOpen, press } = await play();

  button.click();
  assert.ok(isOpen());
  input.value += "Chill, running";
  await press("Enter");

  assert.deepEqual(store[TAGS_KEY], ["chill", "running"]);
  assert.equal(isOpen(), false);
  assert.equal(button.title, "Tags: chill, running");
});

test("keeps the existing tags when adding one", async () => {
  const { store, button, input } = await play({ [TAGS_KEY]: ["chill"] });

  button.click();
  input.value += "running";
  button.click();
  await settle();

  assert.deepEqual(store[TAGS_KEY], ["chill", "running"]);
});

test("saves to the song being edited when the next one starts", async () => {
  const { store, button, input, press, switchTo } = await play();

  button.click();
  input.value = "chill";
  await switchTo("2");
  await press("Enter");

  assert.deepEqual(store[TAGS_KEY], ["chill"]);
  assert.equal("dbpm:tags:2" in store, false);
  assert.equal(button.title, "Tag this song");
});

test("is disabled when nothing is playing", async () => {
  const { button, switchTo } = await play();
  assert.equal(button.disabled, false);

  await switchTo(null);

  assert.equal(button.disabled, true);
});

test("shows tags edited elsewhere", async () => {
  const { storage, button } = await play();

  await storage.local.set({ [TAGS_KEY]: ["chill"] });

  assert.equal(button.title, "Tags: chill");
});

test("hides typing from Deezer's keyboard shortcuts", async () => {
  const { window, document, button, press } = await play();
  const seen = [];
  document.addEventListener("keydown", (event) => seen.push(event.key));

  button.click();
  await press(" ");
  assert.deepEqual(seen, []);

  await press("Escape");
  document.body.dispatchEvent(
    new window.KeyboardEvent("keydown", { key: " ", bubbles: true }),
  );
  assert.deepEqual(seen, [" "]);
});
