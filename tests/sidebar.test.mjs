import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { openSidebar, settle } from "./dom/sidebar-harness.mjs";

const OVERRIDES_KEY = "deezerBpmManualOverrides";
const BPM_CACHE_KEY = "deezerBpmCache";

function song(title, artist, bpm) {
  return { title, artist, bpm };
}

function library() {
  return {
    "dbpm:song:1": song("Déjà Vu", "Beyoncé", 106),
    "dbpm:song:2": song("Around the World", "Daft Punk", 121),
    "dbpm:song:3": song("Aerodynamic", "Daft Punk", 123),
    "dbpm:song:4": song("Interlude", "Someone", null),
  };
}

describe("search", () => {
  test("lists every known song by title, preferring manual BPMs", async () => {
    const page = await openSidebar({
      store: { ...library(), [OVERRIDES_KEY]: { 3: 99 } },
    });

    assert.deepEqual(page.rows(), [
      ["Aerodynamic", "Daft Punk", "99"],
      ["Around the World", "Daft Punk", "121"],
      ["Déjà Vu", "Beyoncé", "106"],
      ["Interlude", "Someone", "N/A"],
    ]);
    assert.equal(page.text("#count"), "4 songs");
  });

  test("matches words in title and artist, ignoring case and accents", async () => {
    const page = await openSidebar({ store: library() });

    await page.type("#search-text", "beyonce DEJA");
    assert.deepEqual(page.rows(), [["Déjà Vu", "Beyoncé", "106"]]);

    await page.type("#search-text", "daft world");
    assert.deepEqual(page.rows(), [["Around the World", "Daft Punk", "121"]]);
  });

  test("filters by BPM range and sorts by BPM", async () => {
    const page = await openSidebar({ store: library() });

    await page.type("#search-bpm", "100-122");

    assert.deepEqual(page.rows(), [
      ["Déjà Vu", "Beyoncé", "106"],
      ["Around the World", "Daft Punk", "121"],
    ]);
  });

  test("explains an unusable BPM filter instead of ignoring it", async () => {
    const page = await openSidebar({ store: library() });

    await page.type("#search-bpm", "fast");

    assert.deepEqual(page.rows(), []);
    assert.match(page.text("#count"), /90-110/);
  });

  test("caps the list and says so", async () => {
    const store = {};
    for (let id = 1; id <= 250; id++) {
      store[`dbpm:song:${id}`] = song(`Song ${id}`, "Artist", 100);
    }

    const page = await openSidebar({ store });

    assert.equal(page.rows().length, 200);
    assert.equal(page.text("#count"), "250 songs, first 200 shown");
  });

  test("shows titles as text, never as markup", async () => {
    const page = await openSidebar({
      store: { "dbpm:song:1": song("<img src=x>", "A", 100) },
    });

    assert.equal(page.rows()[0][0], "<img src=x>");
    assert.equal(page.document.querySelector("#results img"), null);
  });

  test("keeps rows in place when an update does not affect them", async () => {
    const page = await openSidebar({ store: library() });
    await page.type("#search-text", "daft");
    const row = page.document.querySelector("#results button");
    row.focus();

    await page.window.chrome.storage.local.set({
      "dbpm:song:7": song("Unrelated", "Artist", 100),
    });
    await settle();

    assert.equal(page.document.activeElement, row);
  });

  test("picks up songs and manual BPMs saved while open", async () => {
    const page = await openSidebar();
    assert.match(page.text("#count"), /No songs yet/);

    await page.window.chrome.storage.local.set({
      "dbpm:song:7": song("New", "Artist", 100),
      [OVERRIDES_KEY]: { 7: 101 },
    });
    await settle();

    assert.deepEqual(page.rows(), [["New", "Artist", "101"]]);
  });
});

describe("song details", () => {
  test("fetches missing details once, manual BPMs first", async () => {
    const page = await openSidebar({
      store: {
        "dbpm:song:1": song("Known", "Artist", 100),
        [BPM_CACHE_KEY]: { 1: 100, 2: 110 },
        [OVERRIDES_KEY]: { 9: 90 },
      },
      track: (id) => ({
        id: Number(id),
        title: `Track ${id}`,
        artist: { name: "Artist" },
        bpm: 110.4,
      }),
    });

    assert.deepEqual(page.requested, ["9", "2"]);
    assert.deepEqual(page.store["dbpm:song:2"], song("Track 2", "Artist", 110));
    assert.deepEqual(
      page.rows().map(([title]) => title),
      ["Known", "Track 2", "Track 9"],
    );
    assert.equal(page.text("#progress"), "");
  });

  test("retries after a quota error", async () => {
    let attempts = 0;
    const page = await openSidebar({
      store: { [BPM_CACHE_KEY]: { 5: 100 } },
      track: () => {
        attempts += 1;
        return attempts === 1
          ? { error: { code: 4 } }
          : { id: 5, title: "Late", artist: { name: "A" }, bpm: 100 };
      },
    });

    assert.deepEqual(page.rows(), [["Late", "A", "100"]]);
  });

  test("remembers and hides tracks Deezer no longer has", async () => {
    const page = await openSidebar({ store: { [BPM_CACHE_KEY]: { 5: 100 } } });
    assert.deepEqual(page.rows(), []);

    const reopened = await openSidebar({ store: page.store });
    assert.deepEqual(reopened.requested, []);
  });

  test("fetches details for BPMs synced in while open", async () => {
    const page = await openSidebar({
      track: (id) => ({ id, title: "Synced", artist: { name: "A" }, bpm: 0 }),
    });

    await page.window.chrome.storage.local.set({ [OVERRIDES_KEY]: { 8: 88 } });
    await settle();

    assert.deepEqual(page.rows(), [["Synced", "A", "88"]]);
  });
});

describe("opening a song", () => {
  const OPEN = { type: "open-track", trackId: "2" };
  const store = { "dbpm:song:2": song("Song", "Artist", 100) };
  const URL_2 = "https://www.deezer.com/track/2";

  test("navigates inside the tab that is playing", async () => {
    const page = await openSidebar({
      store,
      tabs: [
        { id: 10, windowId: 1, active: true, audible: false },
        { id: 11, windowId: 2, active: false, audible: true },
      ],
    });
    await page.click(0);

    assert.deepEqual(page.calls, [
      ["sendMessage", 11, OPEN],
      ["update", 11, { active: true }],
      ["focusWindow", 2, { focused: true }],
    ]);
  });

  test("loads the page when the tab does not answer", async () => {
    const page = await openSidebar({
      store,
      tabs: [{ id: 10, windowId: 1, active: true }],
      onMessage: async () => {
        throw new Error("Could not establish connection");
      },
    });
    await page.click(0);

    assert.deepEqual(page.calls[1], [
      "update",
      10,
      { active: true, url: URL_2 },
    ]);
  });

  test("opens a tab when Deezer is not open", async () => {
    const page = await openSidebar({ store });
    await page.click(0);

    assert.deepEqual(page.calls, [["create", { url: URL_2 }]]);
  });
});
