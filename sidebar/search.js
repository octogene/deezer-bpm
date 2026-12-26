(function () {
  "use strict";

  const { normalizeTrackKeyPart, parseBpmFilter } = window.DeezerBpm.utils;

  // MINE: songs the user tagged or set the BPM of. ALL: every song seen.
  const Scope = { MINE: "mine", ALL: "all" };

  function searchWords(text) {
    return normalizeTrackKeyPart(text).split(" ").filter(Boolean);
  }

  function compareTitles(a, b) {
    return a.title.localeCompare(b.title);
  }

  function compareBpms(a, b) {
    return a.bpm - b.bpm || compareTitles(a, b);
  }

  /**
   * Finds the songs with a BPM matching every word of `text`, the BPM filter and every
   * selected tag.
   *
   * @param {Map<string, object>} songs Track id -> { title, artist, bpm }
   * @param {Map<string, number>} overrides Track id -> manual BPM
   * @param {Map<string, string[]>} tags Track id -> tags
   * @param {{ text: string, bpm: string, tags: Set<string>, scope: string }} query
   * @returns {object[] | null} null when the BPM filter cannot be understood.
   */
  function searchSongs(songs, overrides, tags, query) {
    const hasBpmFilter = query.bpm.trim() !== "";
    const matchesBpm = parseBpmFilter(query.bpm);
    if (hasBpmFilter && !matchesBpm) {
      return null;
    }

    const words = searchWords(query.text);
    const results = [];

    for (const [id, song] of songs) {
      // Tracks Deezer no longer has are remembered without a title.
      if (!song.title) {
        continue;
      }

      const manual = overrides.has(id);
      const bpm = manual ? overrides.get(id) : song.bpm;
      if (bpm === null || (hasBpmFilter && !matchesBpm(bpm))) {
        continue;
      }

      const songTags = tags.get(id) ?? [];
      if (query.scope === Scope.MINE && !manual && !songTags.length) {
        continue;
      }

      if (![...query.tags].every((tag) => songTags.includes(tag))) {
        continue;
      }

      const haystack = normalizeTrackKeyPart(
        [song.title, song.artist, ...songTags].join(" "),
      );
      if (!words.every((word) => haystack.includes(word))) {
        continue;
      }

      results.push({
        id,
        title: song.title,
        artist: song.artist,
        bpm,
        manual,
        tags: songTags,
      });
    }

    return results.sort(hasBpmFilter ? compareBpms : compareTitles);
  }

  window.DeezerBpm.search = { Scope, searchSongs };
})();
