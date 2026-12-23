(function () {
  "use strict";

  window.DeezerBpm = window.DeezerBpm || {};

  // Title, artist and BPM of every song the extension has come across, so the
  // sidebar can list and search them. Shared by the content scripts, which add
  // songs as they are seen, and the sidebar.
  //
  // Each song has its own storage key: Deezer tabs and sidebars all write here,
  // and a single shared object would let one overwrite another's additions.
  //
  //   "dbpm:song:3135556" -> { title: "...", artist: "...", bpm: 123 }

  const SONG_KEY_PREFIX = "dbpm:song:";

  const storage =
    typeof browser !== "undefined" ? browser.storage : chrome.storage;

  function songKey(trackId) {
    return `${SONG_KEY_PREFIX}${trackId}`;
  }

  /** Track id of a song's storage key, or null for any other key. */
  function songIdFromKey(key) {
    return key.startsWith(SONG_KEY_PREFIX)
      ? key.slice(SONG_KEY_PREFIX.length)
      : null;
  }

  /** Turns Deezer's /track answer into a song. Deezer uses 0 for "no BPM". */
  function toSong(track) {
    return {
      title: track.title,
      artist: track.artist?.name ?? "",
      bpm: track.bpm > 0 ? Math.round(track.bpm) : null,
    };
  }

  async function saveSong(trackId, song) {
    try {
      await storage.local.set({ [songKey(trackId)]: song });
    } catch (error) {
      console.warn("[Deezer BPM] Could not save song details:", error);
    }
  }

  window.DeezerBpm.songs = {
    songIdFromKey,
    toSong,
    saveSong,
  };
})();
