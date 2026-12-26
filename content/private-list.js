(function () {
  "use strict";

  window.DeezerBpm = window.DeezerBpm || {};

  // Lists the user's private playlists, which Deezer's public API refuses to
  // share. Uses the API behind deezer.com with the session of this tab, only to
  // read the list. That API is undocumented: any surprise means "no list".

  const { logDebugError } = window.DeezerBpm.utils;

  const runtime =
    typeof browser !== "undefined" ? browser.runtime : chrome.runtime;

  const LIST_TRACKS_MESSAGE = "list-tracks";
  const SITE_API_URL = "https://www.deezer.com/ajax/gw-light.php";
  const ALL_SONGS = -1;

  async function callSite(method, token, body = {}) {
    const params = new URLSearchParams({
      input: "3",
      api_version: "1.0",
      api_token: token,
      method,
    });
    const response = await fetch(`${SITE_API_URL}?${params}`, {
      method: "POST",
      // Never empty: Firefox fails to send a POST without a body.
      body: JSON.stringify(body),
    });
    return (await response.json()).results;
  }

  /** "playlist/5/tracks" -> "5". Loved tracks are a playlist of their own. */
  function findPlaylistId(path, user) {
    const [kind, id] = path.split("/");
    if (kind === "playlist") {
      return id;
    }
    return kind === "user" && id === String(user.USER_ID)
      ? user.LOVEDTRACKS_ID
      : null;
  }

  function toTrack(song) {
    return {
      id: String(song.SNG_ID),
      title: [song.SNG_TITLE, song.VERSION].filter(Boolean).join(" "),
      artist: song.ART_NAME ?? "",
    };
  }

  /** Tracks of a list the user has access to, or null. */
  async function listTracks(path) {
    try {
      const session = await callSite("deezer.getUserData", "");
      const playlistId = findPlaylistId(path, session.USER);
      if (!playlistId) {
        return null;
      }

      const songs = await callSite("playlist.getSongs", session.checkForm, {
        playlist_id: String(playlistId),
        start: 0,
        nb: ALL_SONGS,
      });
      return songs.data.map(toTrack);
    } catch (error) {
      logDebugError("[LIST] Could not read the playlist:", error);
      return null;
    }
  }

  function initPrivateList() {
    runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (message?.type !== LIST_TRACKS_MESSAGE) {
        return;
      }

      listTracks(message.path).then((tracks) => sendResponse({ tracks }));
      // Keeps the channel open for the answer.
      return true;
    });
  }

  window.DeezerBpm.privateList = { listTracks, initPrivateList };
})();
