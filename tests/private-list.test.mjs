import assert from "node:assert/strict";
import { test } from "node:test";
import { createContentScriptEnvironment } from "./dom/harness.mjs";

const USER_DATA = {
  error: [],
  results: { checkForm: "token", USER: { USER_ID: 7, LOVEDTRACKS_ID: "70" } },
};
const SONGS = {
  error: [],
  results: {
    data: [
      { SNG_ID: "1", SNG_TITLE: "Heroes", VERSION: "(Live)", ART_NAME: "A" },
      { SNG_ID: "2", SNG_TITLE: "Plain", ART_NAME: "B" },
    ],
  },
};

function boot({ userData = USER_DATA, songs = SONGS } = {}) {
  const { window, DeezerBpm } = createContentScriptEnvironment();
  const requests = [];
  window.fetch = async (url, options = {}) => {
    const params = new URL(url).searchParams;
    requests.push([
      params.get("method"),
      params.get("api_token"),
      options.body && JSON.parse(options.body),
    ]);
    return Response.json(
      params.get("method") === "deezer.getUserData" ? userData : songs,
    );
  };
  return {
    requests,
    list: async (path) =>
      structuredClone(await DeezerBpm.privateList.listTracks(path)),
  };
}

test("reads a whole playlist with the user's session", async () => {
  const { requests, list } = boot();

  assert.deepEqual(await list("playlist/5/tracks"), [
    { id: "1", title: "Heroes (Live)", artist: "A" },
    { id: "2", title: "Plain", artist: "B" },
  ]);
  assert.deepEqual(requests, [
    // Firefox fails to send a POST without a body.
    ["deezer.getUserData", "", {}],
    ["playlist.getSongs", "token", { playlist_id: "5", start: 0, nb: -1 }],
  ]);
});

test("reads the user's own loved tracks, not those of others", async () => {
  const { requests, list } = boot();

  await list("user/7/tracks");
  assert.equal(requests[1][2].playlist_id, "70");

  assert.equal(await list("user/8/tracks"), null);
});

test("gives up when Deezer refuses", async () => {
  const { list } = boot({
    songs: { error: { DATA_ERROR: "playlist::getSongs" }, results: {} },
  });

  assert.equal(await list("playlist/5/tracks"), null);
});

test("gives up when the answer has changed shape", async () => {
  const { list } = boot({ userData: { something: "else" } });

  assert.equal(await list("playlist/5/tracks"), null);
});
