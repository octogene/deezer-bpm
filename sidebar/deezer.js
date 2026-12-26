(function () {
  "use strict";

  const { delay } = window.DeezerBpm.utils;
  const { toSong } = window.DeezerBpm.songs;

  // Deezer's public API, and which of its answers are worth retrying.

  const API_URL = "https://api.deezer.com";
  const RETRY_DELAY_MS = 10_000;
  // The most Deezer returns at once; longer lists come in several pages.
  const PAGE_SIZE = 1000;

  // Deezer error codes.
  const QUOTA_EXCEEDED = 4;
  const SERVICE_BUSY = 700;
  const NOT_FOUND = 800;

  const UNAVAILABLE_SONG = { title: "", artist: "", bpm: null };

  async function askDeezer(url) {
    for (;;) {
      const answer = await fetch(url)
        .then((response) => response.json())
        .catch(() => null);

      const code = answer?.error?.code;
      if (answer && code !== QUOTA_EXCEEDED && code !== SERVICE_BUSY) {
        return answer;
      }
      await delay(RETRY_DELAY_MS);
    }
  }

  /** Song of a track id. Its title is empty when Deezer no longer has it. */
  async function fetchSong(trackId) {
    const track = await askDeezer(`${API_URL}/track/${trackId}`);
    if (track.error?.code === NOT_FOUND) {
      return UNAVAILABLE_SONG;
    }
    if (!track.title) {
      throw new Error(`Unexpected answer for track ${trackId}`);
    }
    return toSong(track);
  }

  /**
   * API path of the track list shown on a Deezer page, or null.
   * "https://www.deezer.com/en/playlist/5" -> "playlist/5/tracks"
   */
  function trackListPath(pageUrl) {
    const { pathname } = new URL(pageUrl);

    const list = pathname.match(/\/(playlist|album)\/(\d+)/);
    if (list) {
      return `${list[1]}/${list[2]}/tracks`;
    }

    const loved = pathname.match(/\/profile\/(\d+)\/loved/);
    return loved ? `user/${loved[1]}/tracks` : null;
  }

  /**
   * Songs of a track list, without BPMs as Deezer leaves them out there.
   *
   * @returns {Promise<Map<string, object> | null>} null if Deezer does not
   *   share the list, for example a private playlist.
   */
  async function fetchTrackList(path) {
    const tracks = new Map();
    let url = `${API_URL}/${path}?limit=${PAGE_SIZE}`;

    while (url) {
      const page = await askDeezer(url);
      if (!page.data) {
        return null;
      }

      for (const track of page.data) {
        tracks.set(String(track.id), toSong(track));
      }
      url = page.next;
    }

    return tracks;
  }

  window.DeezerBpm.deezer = { fetchSong, trackListPath, fetchTrackList };
})();
