(function () {
  "use strict";

  const { tabs, windows } = typeof browser !== "undefined" ? browser : chrome;

  const DEEZER_URL = "https://www.deezer.com";
  const OPEN_TRACK_MESSAGE = "open-track";

  // The tab playing music comes first, then the one the user is looking at.
  async function findDeezerTab() {
    const [candidates, currentWindow] = await Promise.all([
      tabs.query({ url: `${DEEZER_URL}/*` }),
      windows.getCurrent(),
    ]);

    return (
      candidates.find((tab) => tab.audible) ??
      candidates.find(
        (tab) => tab.active && tab.windowId === currentWindow.id,
      ) ??
      candidates[0]
    );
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

  window.DeezerBpm.tabs = { showTrack };
})();
