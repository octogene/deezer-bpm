(function () {
  "use strict";

  window.DeezerBpm = window.DeezerBpm || {};

  // The user's own tags. Kept apart from the song details, which are rewritten
  // each time a song is looked up. One key per song, for the same reason as in
  // songs.js; songs without tags have no key.
  //
  //   "dbpm:tags:3135556" -> ["chill", "running"]

  const TAGS_KEY_PREFIX = "dbpm:tags:";

  const storage =
    typeof browser !== "undefined" ? browser.storage : chrome.storage;

  function tagsKey(trackId) {
    return `${TAGS_KEY_PREFIX}${trackId}`;
  }

  /** Track id of a tags storage key, or null for any other key. */
  function tagsIdFromKey(key) {
    return key.startsWith(TAGS_KEY_PREFIX)
      ? key.slice(TAGS_KEY_PREFIX.length)
      : null;
  }

  /**
   * Splits typed text into tags. Lowercased so "Chill" and "chill" are one tag.
   * "Chill, #late  night, chill" -> ["chill", "late night"]
   */
  function parseTags(text) {
    const tags = text
      .split(/,|\s(?=#)/)
      .map((tag) =>
        tag.trim().replace(/^#+/, "").trim().replace(/\s+/g, " ").toLowerCase(),
      )
      .filter(Boolean);
    return [...new Set(tags)];
  }

  async function loadTags(trackId) {
    const key = tagsKey(trackId);
    const stored = await storage.local.get(key);
    return stored[key] ?? [];
  }

  async function saveTags(trackId, tags) {
    if (!tags.length) {
      await storage.local.remove(tagsKey(trackId));
      return;
    }
    await storage.local.set({ [tagsKey(trackId)]: tags });
  }

  window.DeezerBpm.tags = { tagsIdFromKey, parseTags, loadTags, saveTags };
})();
