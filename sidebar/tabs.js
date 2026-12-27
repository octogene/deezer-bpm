(function () {
  "use strict";

  const { tabs, windows } = typeof browser !== "undefined" ? browser : chrome;

  const DEEZER_URL = "https://www.deezer.com";
  const OPEN_TRACK_MESSAGE = "open-track";
  const LIST_TRACKS_MESSAGE = "list-tracks";

  async function listDeezerTabs() {
    const [candidates, currentWindow] = await Promise.all([
      tabs.query({ url: `${DEEZER_URL}/*` }),
      windows.getCurrent(),
    ]);

    return {
      candidates,
      playing: candidates.find((tab) => tab.audible),
      visible: candidates.find(
        (tab) => tab.active && tab.windowId === currentWindow.id,
      ),
    };
  }

  // The tab playing music comes first, then the one the user is looking at.
  async function findDeezerTab() {
    const { candidates, playing, visible } = await listDeezerTabs();
    return playing ?? visible ?? candidates[0];
  }

  /**
   * Calls back with the Deezer tab the user is looking at, now and whenever its
   * address changes. Undefined when Deezer is not open.
   */
  function watchDeezerPage(callback) {
    async function report() {
      const { candidates, playing, visible } = await listDeezerTabs();
      callback(visible ?? playing ?? candidates[0]);
    }

    tabs.onUpdated.addListener((tabId, changes) => {
      if (changes.url) {
        report();
      }
    });
    tabs.onActivated.addListener(report);
    return report();
  }

  /** Shows a track in the Deezer tab, without interrupting the music. */
  async function showTrack(trackId) {
    const url = `${DEEZER_URL}/track/${trackId}`;
    const tab = await findDeezerTab();
    if (!tab) {
      await tabs.create({ url });
      return;
    }

    const changes = { active: true };
    try {
      await tabs.sendMessage(tab.id, { type: OPEN_TRACK_MESSAGE, trackId });
    } catch {
      // The tab was opened before the extension was installed or updated.
      changes.url = url;
    }

    await tabs.update(tab.id, changes);
    await windows.update(tab.windowId, { focused: true });
  }

  /**
   * Reads a track list with the session of a Deezer tab.
   *
   * @returns {Promise<Map<string, object> | null>} null if that fails too.
   */
  async function listWithSession(tabId, path) {
    try {
      const { tracks } = await tabs.sendMessage(tabId, {
        type: LIST_TRACKS_MESSAGE,
        path,
      });
      return tracks && new Map(tracks.map(({ id, ...song }) => [id, song]));
    } catch {
      // The tab was opened before the extension was installed or updated.
      return null;
    }
  }

  window.DeezerBpm.tabs = { showTrack, watchDeezerPage, listWithSession };
})();
