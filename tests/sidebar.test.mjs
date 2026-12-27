import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { openSidebar, settle } from "./dom/sidebar-harness.mjs";

const OVERRIDES_KEY = "deezerBpmManualOverrides";
const BPM_CACHE_KEY = "deezerBpmCache";

function song(title, artist, bpm) {
  return { title, artist, bpm };
}

const LIBRARY = {
  1: song("Déjà Vu", "Beyoncé", 106),
  2: song("Around the World", "Daft Punk", 121),
  3: song("Aerodynamic", "Daft Punk", 123),
  4: song("Interlude", "Someone", null),
};

const PLAYLIST_URL = "https://www.deezer.com/en/playlist/5";

function trackList(songs) {
  return {
    data: Object.entries(songs).map(([id, { title, artist }]) => ({
      id: Number(id),
      title,
      artist: { name: artist },
    })),
  };
}

/** Opens the sidebar on a playlist of `songs` whose BPMs are all cached. */
function openPlaylist(songs = LIBRARY, store = {}) {
  const bpms = Object.entries(songs).map(([id, { bpm }]) => [id, bpm]);
  return openSidebar({
    scope: "playlist",
    tabs: [{ id: 10, windowId: 1, active: true, url: PLAYLIST_URL }],
    lists: { "playlist/5/tracks": trackList(songs) },
    store: { [BPM_CACHE_KEY]: Object.fromEntries(bpms), ...store },
  });
}

describe("search", () => {
  test("lists every known song by title, preferring manual BPMs", async () => {
    const page = await openPlaylist(LIBRARY, { [OVERRIDES_KEY]: { 3: 99 } });

    assert.deepEqual(page.rows(), [
      ["Aerodynamic", "Daft Punk", "99"],
      ["Around the World", "Daft Punk", "121"],
      ["Déjà Vu", "Beyoncé", "106"],
    ]);
    assert.equal(page.text("#count"), "3 songs");
  });

  test("hides songs without a BPM, and their tags", async () => {
    const page = await openPlaylist(LIBRARY, { "dbpm:tags:4": ["quiet"] });
    assert.equal(page.rows().length, 3);
    assert.deepEqual(page.tags(), []);

    await page.window.chrome.storage.local.set({ [OVERRIDES_KEY]: { 4: 80 } });
    await settle();

    assert.ok(page.rows().some(([title]) => title === "Interlude"));
    assert.deepEqual(page.tags(), ["quiet"]);
  });

  test("starts with the songs tagged or corrected by the user", async () => {
    const page = await openSidebar({
      store: {
        "dbpm:song:1": LIBRARY[1],
        "dbpm:song:3": LIBRARY[3],
        [OVERRIDES_KEY]: { 3: 99 },
        "dbpm:tags:1": ["chill"],
      },
    });

    assert.deepEqual(
      page.rows().map(([title]) => title),
      ["Aerodynamic", "Déjà Vu"],
    );
  });

  test("remembers the chosen list", async () => {
    const page = await openSidebar();
    assert.match(page.text("#count"), /Tag a song/);

    await page.pickScope("playlist");

    assert.equal(
      page.window.localStorage.getItem("dbpm:sidebar-scope"),
      "playlist",
    );
  });

  test("matches words in title and artist, ignoring case and accents", async () => {
    const page = await openPlaylist();

    await page.type("#search-text", "beyonce DEJA");
    assert.deepEqual(page.rows(), [["Déjà Vu", "Beyoncé", "106"]]);

    await page.type("#search-text", "daft world");
    assert.deepEqual(page.rows(), [["Around the World", "Daft Punk", "121"]]);
  });

  test("filters by BPM range and sorts by BPM", async () => {
    const page = await openPlaylist();

    await page.type("#search-bpm", "100-122");

    assert.deepEqual(page.rows(), [
      ["Déjà Vu", "Beyoncé", "106"],
      ["Around the World", "Daft Punk", "121"],
    ]);
  });

  test("explains an unusable BPM filter instead of ignoring it", async () => {
    const page = await openPlaylist();

    await page.type("#search-bpm", "fast");

    assert.deepEqual(page.rows(), []);
    assert.match(page.text("#count"), /90-110/);
  });

  test("caps the list and says so", async () => {
    const songs = {};
    for (let id = 1; id <= 250; id++) {
      songs[id] = song(`Song ${id}`, "Artist", 100);
    }

    const page = await openPlaylist(songs);

    assert.equal(page.rows().length, 200);
    assert.equal(page.text("#count"), "250 songs, first 200 shown");
  });

  test("shows titles as text, never as markup", async () => {
    const page = await openPlaylist({ 1: song("<img src=x>", "A", 100) });

    assert.equal(page.rows()[0][0], "<img src=x>");
    assert.equal(page.document.querySelector("#results img"), null);
  });

  test("keeps rows in place when an update does not affect them", async () => {
    const page = await openPlaylist();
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

describe("tags", () => {
  const TAGS = {
    "dbpm:tags:2": ["chill", "running"],
    "dbpm:tags:3": ["running"],
  };
  const titles = (page) => page.rows().map(([title]) => title);

  test("filters by every selected tag, along with the BPM", async () => {
    const page = await openPlaylist(LIBRARY, TAGS);
    assert.deepEqual(page.tags(), ["chill", "running"]);

    await page.clickTag("running");
    assert.deepEqual(titles(page), ["Aerodynamic", "Around the World"]);

    await page.type("#search-bpm", ">122");
    assert.deepEqual(titles(page), ["Aerodynamic"]);

    await page.type("#search-bpm", "");
    await page.clickTag("chill");
    assert.deepEqual(titles(page), ["Around the World"]);

    await page.clickTag("chill");
    await page.clickTag("running");
    assert.equal(page.rows().length, 3);
  });

  test("finds tags from the text field", async () => {
    const page = await openPlaylist(LIBRARY, TAGS);

    await page.type("#search-text", "daft chill");

    assert.deepEqual(titles(page), ["Around the World"]);
  });

  test("adds tags to a song and cleans them up", async () => {
    const page = await openPlaylist(LIBRARY, TAGS);

    await page.editTags(0, " #Late  Night, RUNNING,, F# #new");

    const expected = ["running", "late night", "f#", "new"];
    assert.deepEqual(page.store["dbpm:tags:3"], expected);
    assert.equal(page.rows()[0][3], expected.join(", "));
    assert.equal(page.document.querySelector(".tag-input"), null);
  });

  test("forgets a removed tag and its filter", async () => {
    const page = await openPlaylist(LIBRARY, TAGS);
    await page.clickTag("chill");

    await page.window.chrome.storage.local.remove("dbpm:tags:2");
    await settle();

    assert.deepEqual(page.tags(), ["running"]);
    assert.equal(page.rows().length, 3);
  });

  test("clearing the field removes the stored key", async () => {
    const page = await openPlaylist(LIBRARY, TAGS);
    page.document.querySelector(".edit-tags").click();
    const input = page.document.querySelector(".tag-input");

    input.value = "";
    input.blur();
    await settle();

    assert.equal("dbpm:tags:3" in page.store, false);
  });

  test("Escape cancels", async () => {
    const page = await openPlaylist();

    await page.editTags(0, "oops", "Escape");

    assert.equal("dbpm:tags:3" in page.store, false);
    assert.equal(page.document.querySelector(".tag-input"), null);
  });

  test("updates do not interrupt editing", async () => {
    const page = await openPlaylist();
    page.document.querySelector(".edit-tags").click();
    const input = page.document.querySelector(".tag-input");

    await page.window.chrome.storage.local.set({ [OVERRIDES_KEY]: { 4: 80 } });
    await settle();
    assert.equal(page.document.activeElement, input);

    input.blur();
    await settle();
    assert.equal(page.rows().length, 4);
  });

  test("keeps the text when saving fails", async () => {
    const page = await openPlaylist();
    page.window.chrome.storage.local.set = async () => {
      throw new Error("Quota exceeded");
    };

    await page.editTags(0, "chill");

    const input = page.document.querySelector(".tag-input");
    assert.equal(input.value, "chill");
    assert.match(input.title, /Quota exceeded/);
  });

  test("fetches the details of a tagged song it does not know", async () => {
    const page = await openSidebar({
      track: (id) => ({ id, title: "Tagged", artist: { name: "A" }, bpm: 90 }),
    });

    await page.window.chrome.storage.local.set({ "dbpm:tags:8": ["chill"] });
    await settle();

    assert.deepEqual(page.rows(), [["Tagged", "A", "90", "chill"]]);
  });
});

describe("song details", () => {
  const answer = (id) => ({
    id: Number(id),
    title: `Track ${id}`,
    artist: { name: "Artist" },
    bpm: 110.4,
  });

  test("stores only the user's songs, manual BPMs first", async () => {
    const page = await openSidebar({
      store: {
        "dbpm:song:1": song("Only browsed", "Artist", 100),
        [BPM_CACHE_KEY]: { 1: 100, 3: 110 },
        [OVERRIDES_KEY]: { 9: 90 },
        "dbpm:tags:2": ["chill"],
      },
      track: answer,
    });

    assert.deepEqual(page.requested, ["9", "2"]);
    assert.deepEqual(page.store["dbpm:song:2"], song("Track 2", "Artist", 110));
    assert.equal("dbpm:song:1" in page.store, false);
    assert.deepEqual(
      page.rows().map(([title]) => title),
      ["Track 2", "Track 9"],
    );
    assert.equal(page.text("#progress"), "");
  });

  test("forgets a song that lost its last tag, until retagged", async () => {
    const page = await openSidebar({
      store: { "dbpm:tags:2": ["chill"] },
      track: answer,
    });
    const { local } = page.window.chrome.storage;

    await local.remove("dbpm:tags:2");
    await settle();
    assert.equal("dbpm:song:2" in page.store, false);
    assert.deepEqual(page.rows(), []);

    await local.set({ "dbpm:tags:2": ["running"] });
    await settle();
    assert.deepEqual(page.rows(), [["Track 2", "Artist", "110", "running"]]);
  });

  test("retries after a quota error", async () => {
    let attempts = 0;
    const page = await openSidebar({
      store: { [OVERRIDES_KEY]: { 5: 100 } },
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
    const page = await openSidebar({ store: { [OVERRIDES_KEY]: { 5: 100 } } });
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

describe("this playlist", () => {
  const titles = (page) => page.rows().map(([title]) => title);

  test("fetches missing BPMs without storing the songs", async () => {
    const page = await openPlaylist(LIBRARY, { [BPM_CACHE_KEY]: { 1: 106 } });

    assert.deepEqual(page.requested, ["2", "3", "4"]);
    assert.deepEqual(
      Object.keys(page.store).filter((key) => key.startsWith("dbpm:")),
      [],
    );
  });

  test("follows the page, and stays on the list on other pages", async () => {
    const page = await openSidebar({
      scope: "playlist",
      tabs: [{ id: 10, windowId: 1, active: true, url: PLAYLIST_URL }],
      store: { [BPM_CACHE_KEY]: { 1: 100, 2: 100, 3: 100 } },
      lists: {
        "playlist/5/tracks": {
          ...trackList({ 1: song("First", "A") }),
          next: "https://api.deezer.com/playlist/5/more",
        },
        "playlist/5/more": trackList({ 2: song("Second", "A") }),
        "album/6/tracks": trackList({ 3: song("Third", "A") }),
      },
    });
    assert.deepEqual(titles(page), ["First", "Second"]);

    await page.visit("https://www.deezer.com/fr/album/6");
    assert.deepEqual(titles(page), ["Third"]);

    // Where a click on a song leads.
    await page.visit("https://www.deezer.com/track/3");
    assert.deepEqual(titles(page), ["Third"]);
  });

  test("explains why there is no list", async () => {
    const page = await openSidebar({
      scope: "playlist",
      tabs: [{ id: 10, windowId: 1, url: "https://www.deezer.com/en/" }],
      lists: { "playlist/5/tracks": { error: { code: 800 } } },
    });
    assert.match(page.text("#count"), /Open a playlist/);

    await page.visit(PLAYLIST_URL);
    assert.match(page.text("#count"), /private/);
  });

  for (const refusal of [{ error: { code: 800 } }, { data: [] }]) {
    test(`asks the tab when Deezer answers ${JSON.stringify(refusal)}`, async () => {
      const page = await openSidebar({
        scope: "playlist",
        tabs: [{ id: 10, windowId: 1, active: true, url: PLAYLIST_URL }],
        lists: { "playlist/5/tracks": refusal },
        store: { [BPM_CACHE_KEY]: { 1: 100 } },
        onMessage: async () => ({
          tracks: [{ id: "1", title: "Mine", artist: "A" }],
        }),
      });

      assert.deepEqual(page.calls, [
        ["sendMessage", 10, { type: "list-tracks", path: "playlist/5/tracks" }],
      ]);
      assert.deepEqual(page.rows(), [["Mine", "A", "100"]]);
    });
  }

  test("does not involve the user's session for public lists", async () => {
    const page = await openPlaylist();

    assert.deepEqual(page.calls, []);
  });
});

describe("opening a song", () => {
  const OPEN = { type: "open-track", trackId: "2" };
  const store = {
    "dbpm:song:2": song("Song", "Artist", 100),
    "dbpm:tags:2": ["chill"],
  };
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
