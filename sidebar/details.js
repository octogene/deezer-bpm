(function () {
  "use strict";

  const { delay } = window.DeezerBpm.utils;
  const { fetchSong } = window.DeezerBpm.deezer;

  const LOCK_NAME = "dbpm-song-details";
  // Deezer allows about 50 calls per 5s, shared with the Deezer tabs. This uses
  // at most 20 of them.
  const REQUEST_INTERVAL_MS = 250;

  /**
   * Creates a loader that fetches songs one by one.
   *
   * @param {() => string[]} listMissing Ids still to fetch, in order.
   * @param {(id: string, song: object) => void} onSong Must make `listMissing`
   *   leave the id out.
   */
  function createDetailsLoader(listMissing, onSong) {
    const failed = new Set();
    let running = false;

    function pending() {
      return listMissing().filter((id) => !failed.has(id));
    }

    async function loadAll() {
      for (let [id] = pending(); id !== undefined; [id] = pending()) {
        try {
          onSong(id, await fetchSong(id));
        } catch (error) {
          failed.add(id);
          console.warn("[Deezer BPM] Could not load song details:", error);
        }
        await delay(REQUEST_INTERVAL_MS);
      }
    }

    return {
      /** Ids that will still be fetched. */
      pending,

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
