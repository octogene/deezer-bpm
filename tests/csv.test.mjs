import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { createStorage, settle } from "./dom/sidebar-harness.mjs";

const OVERRIDES_KEY = "deezerBpmManualOverrides";
const TAGS_1 = "dbpm:tags:1";
const TAGS_2 = "dbpm:tags:2";

/** Runs an extension page of popup/ with its real scripts. */
async function openPage(name, store) {
  const page = new URL(`../popup/${name}`, import.meta.url);
  const { window } = new JSDOM(readFileSync(page, "utf8"), {
    url: `https://extension.test/popup/${name}`,
    runScripts: "outside-only",
  });
  const messages = [];
  const blobs = [];

  window.chrome = {
    storage: createStorage(store),
    windows: { getCurrent: async () => ({ id: 1 }) },
    runtime: {
      getManifest: () => ({ version: "1.0" }),
      sendMessage: async (message) => {
        messages.push(structuredClone(message));
        return { ok: true, count: 1 };
      },
    },
  };
  window.Blob = Blob;
  window.URL.createObjectURL = (blob) => blobs.push(blob);
  window.URL.revokeObjectURL = () => {};
  window.HTMLAnchorElement.prototype.click = () => {};

  for (const script of window.document.querySelectorAll("script[src]")) {
    const url = new URL(script.getAttribute("src"), page);
    window.eval(readFileSync(url, "utf8"));
  }
  await settle();

  return {
    messages,
    blobs,
    document: window.document,
    text: (id) => window.document.getElementById(id).textContent,
    choose: async (csv) => {
      const input = window.document.getElementById("file-input");
      Object.defineProperty(input, "files", { value: [new Blob([csv])] });
      input.dispatchEvent(new window.Event("change"));
      await settle();
    },
  };
}

async function exportCsv(store) {
  const page = await openPage("popup.html", store);
  page.document.getElementById("export-btn").click();
  await settle();
  return { page, csv: await page.blobs[0].text() };
}

test("exports manual BPMs and tags, also of songs with only one", async () => {
  const { page, csv } = await exportCsv({
    [OVERRIDES_KEY]: { 1: 120, 3: 90 },
    [TAGS_1]: ["chill", 'so "good"'],
    [TAGS_2]: ["running"],
  });

  assert.deepEqual(csv.split("\r\n").slice(1), [
    "track_id,bpm,tags",
    '1,120,"chill, so ""good"""',
    "3,90,",
    '2,,"running"',
    "",
  ]);
  assert.equal(page.text("count"), "2 manual BPMs and 2 tagged songs saved");
  assert.match(page.text("status"), /2 manual BPMs and 2 tagged songs/);
});

test("tags alone can be exported", async () => {
  const { csv } = await exportCsv({ [TAGS_2]: ["running"] });

  assert.match(csv, /2,,"running"/);
});

test("importing an export restores it", async () => {
  const { csv } = await exportCsv({
    [OVERRIDES_KEY]: { 1: 120 },
    [TAGS_1]: ["chill", 'so "good"'],
    [TAGS_2]: ["running"],
  });
  const store = {};
  const page = await openPage("import.html", store);
  await page.choose(csv);

  assert.deepEqual(page.messages, [
    {
      type: "import-manual-overrides",
      overrides: { 1: 120 },
      replaceAll: false,
    },
  ]);
  assert.deepEqual(store, {
    [TAGS_1]: ["chill", 'so "good"'],
    [TAGS_2]: ["running"],
  });
  assert.match(page.text("status"), /1 manual BPM and 2 tagged songs/);
  assert.doesNotMatch(page.text("status"), /skipped/);
});

test("imported tags are added to existing ones", async () => {
  const store = { [TAGS_1]: ["old"], [TAGS_2]: ["kept"] };
  const page = await openPage("import.html", store);

  await page.choose('track_id,bpm,tags\n1,,"New, old"\n');

  assert.deepEqual(store, { [TAGS_1]: ["old", "new"], [TAGS_2]: ["kept"] });
  assert.deepEqual(page.messages, []);
});

test("replacing all also replaces tags", async () => {
  const store = { [TAGS_1]: ["old"], [TAGS_2]: ["gone"] };
  const page = await openPage("import.html", store);
  page.document.getElementById("replace-all").checked = true;

  await page.choose("track_id;bpm;tags\n1;100;new\n");

  assert.deepEqual(store, { [TAGS_1]: ["new"] });
});

test("a file without a tags column leaves tags alone", async () => {
  const store = { [TAGS_1]: ["old"] };
  const page = await openPage("import.html", store);
  page.document.getElementById("replace-all").checked = true;

  await page.choose("track_id,bpm\n1,100\n");

  assert.deepEqual(store, { [TAGS_1]: ["old"] });
  assert.equal(page.messages[0].replaceAll, true);
});

test("rows with nothing usable are skipped", async () => {
  const page = await openPage("import.html", {});

  await page.choose("track_id,bpm,tags\n1,100,\n2,,\n3,fast,\nx,90,chill\n");

  assert.match(page.text("status"), /1 manual BPM, 3 rows skipped/);
});
