import assert from "node:assert/strict";
import { test } from "node:test";
import { createContentScriptEnvironment } from "./dom/harness.mjs";

const HTML =
  '<!doctype html><body><div id="page_content"><h1>Old</h1></div></body>';

function boot() {
  const env = createContentScriptEnvironment({ html: HTML });
  const loaded = [];
  const options = { timeoutMs: 60, load: (path) => loaded.push(path) };
  return {
    ...env,
    loaded,
    open: (id) => env.DeezerBpm.navigation.openTrack(id, options),
  };
}

test("opens a track through the page's own router", async () => {
  const { window, document, loaded, open } = boot();
  const states = [];
  window.addEventListener("popstate", (event) => {
    states.push(event.state);
    document.querySelector("h1").textContent = "New";
  });

  await open("42");

  assert.equal(window.location.pathname, "/track/42");
  // Firefox hides objects created by a content script from the page.
  assert.deepEqual(states, [null]);
  assert.deepEqual(loaded, []);
});

test("loads the page when the router does not react", async () => {
  const { loaded, open } = boot();

  await open("42");

  assert.deepEqual(loaded, ["/track/42"]);
});

test("does not override a navigation made meanwhile", async () => {
  const { window, loaded, open } = boot();

  const opening = open("42");
  window.history.pushState(null, "", "/en/album/1");
  await opening;

  assert.deepEqual(loaded, []);
});

test("does nothing when the track is already open", async () => {
  const { window, loaded, open } = boot();
  window.history.pushState(null, "", "/en/track/42");

  await open("42");

  assert.equal(window.location.pathname, "/en/track/42");
  assert.deepEqual(loaded, []);
});

test("saves title and artist when a BPM is fetched", async () => {
  const { window, DeezerBpm } = boot();
  const saved = [];
  window.chrome.storage.local.set = async (values) => saved.push(values);
  const answers = [
    { id: 1, title: "Song", artist: { name: "Artist" }, bpm: 120.6 },
    { error: { code: 4 } },
  ];
  window.fetch = async () => Response.json(answers.shift());

  assert.equal(await DeezerBpm.api.fetchBpmCached("1"), 121);
  await DeezerBpm.api.fetchBpmCached("2");

  assert.deepEqual(JSON.parse(JSON.stringify(saved)), [
    { "dbpm:song:1": { title: "Song", artist: "Artist", bpm: 121 } },
  ]);
});
