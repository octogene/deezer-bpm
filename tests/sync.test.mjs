// Drives background.js through its message API against an in-memory storage
// and a minimal stand-in for the Worker's /sync endpoint.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const OVERRIDES_KEY = "deezerBpmManualOverrides";
const SETTINGS_KEY = "deezerBpmSync";
const CODE = "AAAAA-BBBBB-CCCCC-DDDDD-EEEEE";
// Must match SYNC_MAX_CHANGES_PER_REQUEST in background.js.
const MAX_CHANGES = 500;

const source = readFileSync(
  new URL("../background.js", import.meta.url),
  "utf8",
);

/** Boots background.js; returns its message entry point. */
function boot(store, fetchImpl) {
  const noop = { addListener() {} };
  let onMessage;
  const chrome = {
    runtime: {
      onInstalled: noop,
      onMessage: { addListener: (listener) => (onMessage = listener) },
    },
    tabs: {},
    alarms: { get: async () => null, create() {}, clear() {}, onAlarm: noop },
    storage: {
      onChanged: noop,
      local: {
        get: async (key) => structuredClone({ [key]: store[key] }),
        set: async (values) => {
          Object.assign(store, structuredClone(values));
        },
      },
    },
  };

  new Function("chrome", "fetch", source)(chrome, fetchImpl);
  return (message) => new Promise((resolve) => onMessage(message, {}, resolve));
}

function createStore(overrides) {
  return { [OVERRIDES_KEY]: overrides, [SETTINGS_KEY]: { code: CODE } };
}

/** Applies changes with the Worker's conflict rule, one revision per request. */
function createServer(initial = {}) {
  const rows = new Map(
    Object.entries(initial).map(([id, bpm]) => [id, { bpm, revision: 1 }]),
  );
  const server = { rows, revision: rows.size ? 1 : 0, requests: [] };

  server.fetch = async (url, init) => {
    const { baseRevision, force, changes } = JSON.parse(init.body);
    server.requests.push({ init, changes });

    const accepted = changes.filter(({ trackId, bpm }) => {
      const row = rows.get(trackId);
      if (!row) return bpm !== null;
      return row.bpm !== bpm && (force || row.revision <= baseRevision);
    });
    if (accepted.length) server.revision += 1;
    for (const { trackId, bpm } of accepted) {
      rows.set(trackId, { bpm, revision: server.revision });
    }

    const delta = [...rows]
      .filter(([, row]) => row.revision > baseRevision)
      .map(([trackId, row]) => ({ trackId, ...row }));
    return Response.json({
      revision: server.revision,
      throughRevision: server.revision,
      changes: delta,
      nextCursor: null,
      capacityExceeded: false,
    });
  };

  return server;
}

/** Enough overrides to fill the first chunk, all ordered before track 900000. */
function fullChunk() {
  return Object.fromEntries(
    Array.from({ length: MAX_CHANGES }, (_, i) => [String(100000 + i), 100]),
  );
}

test("a conflict in a later chunk is reported, not overwritten", async () => {
  const server = createServer({ 900000: 120 });
  const store = createStore({ ...fullChunk(), 900000: 130, 900001: 90 });

  const result = await boot(store, server.fetch)({ type: "sync" });

  assert.equal(server.requests.length, 2, "the upload must span two chunks");
  assert.equal(result.conflicts, 1);
  assert.equal(server.rows.get("900000").bpm, 120);
  assert.equal(server.rows.get("900001").bpm, 90);
  assert.equal(store[OVERRIDES_KEY][900000], 130);
  assert.deepEqual(store[SETTINGS_KEY].syncConflicts, {
    900000: { local: 130, remote: 120 },
  });
});

test("force still overwrites a conflict in a later chunk", async () => {
  const server = createServer({ 900000: 120 });
  const store = createStore({ ...fullChunk(), 900000: 130 });

  const result = await boot(store, server.fetch)({ type: "sync", mode: "lww" });

  assert.equal(result.conflicts, 0);
  assert.equal(server.rows.get("900000").bpm, 130);
});

test("an edit made during a slow sync is saved at once and kept", async () => {
  const server = createServer({ 1: 100, 2: 110 });
  const store = createStore({});
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const send = boot(store, async (...args) => {
    await gate;
    return server.fetch(...args);
  });

  const syncing = send({ type: "sync" });
  const edit = send({ type: "set-manual-override", trackId: "1", bpm: 140 });
  const saved = await Promise.race([
    edit,
    new Promise((resolve) => setTimeout(resolve, 200, "blocked")),
  ]);
  release();
  await syncing;

  assert.deepEqual(saved, { ok: true });
  assert.deepEqual(store[OVERRIDES_KEY], { 1: 140, 2: 110 });
});

test("sync requests carry a timeout", async () => {
  const server = createServer();

  await boot(createStore({ 1: 100 }), server.fetch)({ type: "sync" });

  assert.ok(server.requests[0].init.signal instanceof AbortSignal);
});

test("an oversized track id cannot block syncing", async () => {
  const oversized = "1".repeat(21);
  const server = createServer();
  const store = createStore({ [oversized]: 120, 5: 100 });

  const result = await boot(store, server.fetch)({ type: "sync" });

  assert.equal(result.ok, true);
  assert.deepEqual(server.requests[0].changes, [{ trackId: "5", bpm: 100 }]);
});

test("CSV import skips oversized track ids", () => {
  const window = {};
  for (const file of [
    "content/manual-bpm.js",
    "content/tags.js",
    "popup/csv.js",
  ]) {
    const script = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    new Function("window", "chrome", script)(window, {});
  }
  const longest = "1".repeat(20);

  const result = window.DeezerBpm.csv.validateAndBuild(
    `track_id,bpm\n${longest}1,120\n${longest},100\n`,
  );

  assert.deepEqual(result, {
    valid: { [longest]: 100 },
    tags: null,
    skipped: 1,
  });
});

test("the manifest only requests access to Deezer", () => {
  const manifest = JSON.parse(
    readFileSync(new URL("../manifest.json", import.meta.url), "utf8"),
  );

  assert.deepEqual(manifest.host_permissions, [
    "https://www.deezer.com/*",
    "https://api.deezer.com/*",
  ]);
});

test("syncing does not log to the console", async (t) => {
  const log = t.mock.method(console, "log", () => {});

  await boot(createStore({ 1: 100 }), createServer().fetch)({ type: "sync" });

  assert.equal(log.mock.callCount(), 0);
});
