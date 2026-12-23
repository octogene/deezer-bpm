(function () {
  "use strict";

  const { delay } = window.DeezerBpm.utils;
  const { toSong, saveSong } = window.DeezerBpm.songs;

  const LOCK_NAME = "dbpm-song-details";
  // Deezer allows about 50 calls per 5s, shared with the Deezer tabs. This uses
  // at most 20 of them.
  const REQUEST_INTERVAL_MS = 250;
  const RETRY_DELAY_MS = 10_000;

  // Deezer error codes.
  const QUOTA_EXCEEDED = 4;
  const SERVICE_BUSY = 700;
  const NOT_FOUND = 800;

  const UNAVAILABLE_SONG = { title: "", artist: "", bpm: null };

  /** Resolves to a song, or to null when Deezer should be asked again later. */
  async function fetchSong(trackId) {
    let track;
    try {
      const response = await fetch(`https://api.deezer.com/track/${trackId}`);
      track = await response.json();
    } catch {
      return null;
    }

    const code = track?.error?.code;
    if (code === QUOTA_EXCEEDED || code === SERVICE_BUSY) {
      return null;
    }
    if (code === NOT_FOUND) {
      return UNAVAILABLE_SONG;
    }
    if (!track?.title) {
      throw new Error(`Unexpected answer for track ${trackId}`);
    }

    return toSong(track);
  }

  /**
   * Creates a loader that fetches the details of songs known only by id, for
   * example those cached before the extension stored titles.
   *
   * @param {() => string[]} listMissing Ids still lacking details, in order.
   */
  function createDetailsLoader(listMissing) {
    const failed = new Set();
    let running = false;

    function nextId() {
      return listMissing().find((id) => !failed.has(id));
    }

    async function loadAll() {
      for (let id = nextId(); id !== undefined; id = nextId()) {
        try {
          const song = await fetchSong(id);
          if (!song) {
            await delay(RETRY_DELAY_MS);
            continue;
          }
          await saveSong(id, song);
        } catch (error) {
          console.warn("[Deezer BPM] Could not load song details:", error);
        }

        // Also covers a failed save, which would otherwise repeat forever.
        failed.add(id);
        await delay(REQUEST_INTERVAL_MS);
      }
    }

    return {
      /** Ids that will still be fetched. */
      pending: () => listMissing().filter((id) => !failed.has(id)),

      async start() {
        if (running) {
          return;
        }
        running = true;

        // Only one sidebar fetches at a time, whatever the number of windows.
        try {
          await navigator.locks.request(LOCK_NAME, loadAll);
        } finally {
          running = false;
        }
      },
    };
  }

  window.DeezerBpm.details = { createDetailsLoader };
})();
