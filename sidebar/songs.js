(function () {
  "use strict";

  window.DeezerBpm = window.DeezerBpm || {};

  // Title, artist and BPM of the songs the user tagged or set the BPM of, so
  // the sidebar can list them. Other songs are not stored: that would grow with
  // every playlist opened.
  //
  // Each song has its own storage key, so that sidebars open in two windows
  // cannot overwrite each other's additions.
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

  async function removeSongs(trackIds) {
    try {
      await storage.local.remove(trackIds.map(songKey));
    } catch (error) {
      console.warn("[Deezer BPM] Could not remove song details:", error);
    }
  }

  window.DeezerBpm.songs = {
    songIdFromKey,
    toSong,
    saveSong,
    removeSongs,
  };
})();
