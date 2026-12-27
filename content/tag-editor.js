(function () {
  "use strict";

  window.DeezerBpm = window.DeezerBpm || {};

  const { parseTags, saveTags } = window.DeezerBpm.tags;

  const ERROR_CLASS = "dbpm-tag-input--error";
  const KEY_EVENTS = ["keydown", "keypress", "keyup"];

  /**
   * Turns a text input into the tag editor of one song. Enter or leaving the
   * field saves, Escape cancels. It stays open if saving fails.
   *
   * @param {HTMLInputElement} input
   * @param {{ trackId: string, tags: string[], onClose: () => void }} options
   * @returns {{ commit: () => Promise<void> }}
   */
  function openTagEditor(input, { trackId, tags, onClose }) {
    const listeners = new AbortController();
    const { signal } = listeners;
    let saving = false;

    function close() {
      listeners.abort();
      onClose();
    }

    async function commit() {
      if (saving || signal.aborted) {
        return;
      }

      saving = true;
      const next = parseTags(input.value);
      try {
        if (next.join() !== tags.join()) {
          await saveTags(trackId, next);
        }
      } catch (error) {
        saving = false;
        input.classList.add(ERROR_CLASS);
        input.title = `Could not save the tags: ${error.message}`;
        return;
      }
      close();
    }

    function onKey(event) {
      // Keeps Deezer's keyboard shortcuts, such as space, out of the field.
      event.stopPropagation();
      if (event.type !== "keydown" || event.isComposing) {
        return;
      }

      if (event.key === "Enter") {
        event.preventDefault();
        commit();
      } else if (event.key === "Escape" && !saving) {
        event.preventDefault();
        close();
      }
    }

    for (const type of KEY_EVENTS) {
      input.addEventListener(type, onKey, { signal });
    }
    input.addEventListener("blur", commit, { signal });

    input.classList.remove(ERROR_CLASS);
    input.title = "Separate tags with commas";
    // The trailing comma lets the user add a tag right away.
    input.value = tags.map((tag) => `${tag}, `).join("");
    input.focus({ preventScroll: true });

    return { commit };
  }

  window.DeezerBpm.tagEditor = { openTagEditor };
})();
