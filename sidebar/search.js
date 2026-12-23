(function () {
  "use strict";

  const { normalizeTrackKeyPart, parseBpmFilter } = window.DeezerBpm.utils;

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
   * Finds the songs matching every word of `text` and the BPM filter.
   *
   * @param {Map<string, object>} songs Track id -> { title, artist, bpm }
   * @param {Map<string, number>} overrides Track id -> manual BPM
   * @param {{ text: string, bpm: string }} query
   * @returns {object[] | null} null when the BPM filter cannot be understood.
   */
  function searchSongs(songs, overrides, query) {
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
      if (hasBpmFilter && (bpm === null || !matchesBpm(bpm))) {
        continue;
      }

      const haystack = normalizeTrackKeyPart(`${song.title} ${song.artist}`);
      if (!words.every((word) => haystack.includes(word))) {
        continue;
      }

      results.push({ id, title: song.title, artist: song.artist, bpm, manual });
    }

    return results.sort(hasBpmFilter ? compareBpms : compareTitles);
  }

  window.DeezerBpm.search = { searchSongs };
})();
