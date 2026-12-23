(function () {
  "use strict";

  window.DeezerBpm = window.DeezerBpm || {};

  const { delay, logDebugInfo } = window.DeezerBpm.utils;

  const runtime =
    typeof browser !== "undefined" ? browser.runtime : chrome.runtime;

  const OPEN_TRACK_MESSAGE = "open-track";
  const ROUTER_TIMEOUT_MS = 5000;
  const ROUTER_POLL_INTERVAL_MS = 50;

  // Text and links of the main content. Changes when Deezer renders another
  // page, but not when this extension adds BPMs to the current one.
  function pageSignature() {
    const elements = document.querySelectorAll(
      "#page_content :is(h1, h2, a[href], img[src])",
    );

    return [...elements]
      .map(
        (element) =>
          element.getAttribute("href") ??
          element.getAttribute("src") ??
          element.textContent,
      )
      .join("\n");
  }

  /**
   * Opens a track inside the running page, so the music keeps playing. Falls
   * back to a normal page load if Deezer's router ignores the request.
   */
  async function openTrack(
    trackId,
    {
      timeoutMs = ROUTER_TIMEOUT_MS,
      load = (path) => location.assign(path),
    } = {},
  ) {
    const path = `/track/${trackId}`;
    if (location.pathname.endsWith(path)) {
      return;
    }

    const before = pageSignature();

    // Same steps as the browser's back button. The state must be null: Firefox
    // hides objects created by a content script from the page.
    history.pushState(null, "", path);
    window.dispatchEvent(new PopStateEvent("popstate", { state: null }));

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await delay(ROUTER_POLL_INTERVAL_MS);

      // The user went elsewhere, or Deezer rendered the track.
      if (!location.pathname.endsWith(path) || pageSignature() !== before) {
        return;
      }
    }

    logDebugInfo("[NAV] Router did not react; loading", path);
    load(path);
  }

  function initNavigation() {
    runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (message?.type !== OPEN_TRACK_MESSAGE) {
        return;
      }

      // Answer first: the sidebar only needs to know that this tab is alive.
      sendResponse({ ok: true });
      openTrack(message.trackId);
    });
  }

  window.DeezerBpm.navigation = {
    openTrack,
    initNavigation,
  };
})();
