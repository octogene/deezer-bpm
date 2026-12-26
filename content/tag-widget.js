(function () {
  "use strict";

  window.DeezerBpm = window.DeezerBpm || {};

  // Badge button to tag the playing song. It opens like the BPM filter:
  //
  //   (#) (filter) (BPM)  ->  (# chill, running) (filter) (BPM)

  const { loadTags, tagsIdFromKey } = window.DeezerBpm.tags;
  const { openTagEditor } = window.DeezerBpm.tagEditor;
  const { logDebugError } = window.DeezerBpm.utils;

  const WIDGET_CLASS = "dbpm-tag-widget";
  const WIDGET_OPEN_CLASS = "dbpm-tag-widget--open";
  const BUTTON_CLASS = "dbpm-tag-btn";
  const BUTTON_ON_CLASS = "dbpm-tag-btn--on";
  const INPUT_CLASS = "dbpm-tag-input";

  const storage =
    typeof browser !== "undefined" ? browser.storage : chrome.storage;

  let els = null;
  let editor = null;
  let currentTrackId = null;
  // null until read from storage, so that saving cannot drop unread tags.
  let currentTags = null;

  function createTagWidget() {
    const root = document.createElement("div");
    root.className = WIDGET_CLASS;

    const button = document.createElement("button");
    button.className = BUTTON_CLASS;
    button.textContent = "#";
    // Keeps the focus in the field, whose loss would close the editor just
    // before the click opens it again.
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", toggleEditor);

    const input = document.createElement("input");
    input.className = INPUT_CLASS;
    input.type = "text";
    input.placeholder = "chill, running";
    input.disabled = true;

    root.append(button, input);
    els = { root, button, input };
    editor = null;
    render();
    return root;
  }

  function toggleEditor(event) {
    event.preventDefault();
    event.stopPropagation();

    if (editor) {
      editor.commit();
      return;
    }

    els.root.classList.add(WIDGET_OPEN_CLASS);
    els.input.disabled = false;
    // Stays on this song even if the next one starts meanwhile.
    editor = openTagEditor(els.input, {
      trackId: currentTrackId,
      tags: currentTags,
      onClose: closeEditor,
    });
  }

  function closeEditor() {
    editor = null;
    els.root.classList.remove(WIDGET_OPEN_CLASS);
    els.input.disabled = true;
    render();
  }

  /** Sets the song to tag; null when none is playing. */
  async function setTagTrack(trackId) {
    currentTrackId = trackId;
    currentTags = null;
    render();
    if (trackId === null) {
      return;
    }

    try {
      const tags = await loadTags(trackId);
      if (trackId === currentTrackId) {
        currentTags = tags;
        render();
      }
    } catch (error) {
      logDebugError("[TAGS] Could not read tags:", error);
    }
  }

  function render() {
    if (!els) {
      return;
    }

    els.button.disabled = currentTags === null && !editor;
    els.button.title = currentTags?.length
      ? `Tags: ${currentTags.join(", ")}`
      : "Tag this song";
    els.button.classList.toggle(BUTTON_ON_CLASS, !!currentTags?.length);
  }

  // Tags can also be edited in the sidebar or another tab.
  storage.onChanged.addListener((changes, area) => {
    if (area !== "local") {
      return;
    }

    for (const [key, { newValue }] of Object.entries(changes)) {
      if (currentTrackId !== null && tagsIdFromKey(key) === currentTrackId) {
        currentTags = newValue ?? [];
        render();
      }
    }
  });

  window.DeezerBpm.tagWidget = { createTagWidget, setTagTrack };
})();
