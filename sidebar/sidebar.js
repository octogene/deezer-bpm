(function () {
  "use strict";

  const { BPM_CACHE_STORAGE_KEY, MANUAL_BPM_STORAGE_KEY, THEME_STORAGE_KEY } =
    window.DeezerBpm.constants;
  const { parseManualOverrides } = window.DeezerBpm.manualBpm;
  const { songIdFromKey, saveSong, removeSongs } = window.DeezerBpm.songs;
  const { tagsIdFromKey } = window.DeezerBpm.tags;
  const { openTagEditor } = window.DeezerBpm.tagEditor;
  const { searchSongs } = window.DeezerBpm.search;
  const { trackListPath, fetchTrackList } = window.DeezerBpm.deezer;
  const { createDetailsLoader } = window.DeezerBpm.details;
  const { showTrack, watchDeezerPage, listWithSession } = window.DeezerBpm.tabs;

  const storage =
    typeof browser !== "undefined" ? browser.storage : chrome.storage;

  // MINE: songs the user tagged or set the BPM of, kept in storage.
  // PLAYLIST: songs of the list open in Deezer, only kept in memory.
  const Scope = { MINE: "mine", PLAYLIST: "playlist" };

  const SCOPE_STORAGE_KEY = "dbpm:sidebar-scope";
  const MAX_RESULTS = 200;
  const RENDER_DELAY_MS = 100;

  const els = {
    form: document.getElementById("search"),
    text: document.getElementById("search-text"),
    bpm: document.getElementById("search-bpm"),
    tags: document.getElementById("tags"),
    count: document.getElementById("count"),
    progress: document.getElementById("progress"),
    results: document.getElementById("results"),
  };

  const songs = new Map();
  const tags = new Map();
  const selectedTags = new Set();
  let overrides = new Map();
  // Track id -> BPM, or null if Deezer has none.
  const knownBpms = new Map();
  let playlist = new Map();
  let playlistPath = null;
  let playlistNote = "Open a playlist or album in Deezer to list its songs.";
  let renderTimer = null;
  let shownRows = "";
  let shownTags = "";
  let editing = false;

  const loader = createDetailsLoader(listMissing, onSongLoaded);

  // ── Data ──────────────────────────────────────────────────────────────────

  function isMine(id) {
    return overrides.has(id) || tags.has(id);
  }

  function getScope() {
    return els.form.elements.scope.value;
  }

  function listMissing() {
    const mine = new Set([...overrides.keys(), ...tags.keys()]);
    const missing = [...mine].filter((id) => !songs.has(id));
    if (getScope() === Scope.MINE) {
      return missing;
    }

    const unknown = [...playlist.keys()].filter(
      (id) => !isMine(id) && !knownBpms.has(id),
    );
    return [...missing, ...unknown];
  }

  function onSongLoaded(id, song) {
    // A track Deezer no longer has may still have a BPM from earlier.
    if (song.bpm !== null || !knownBpms.has(id)) {
      knownBpms.set(id, song.bpm);
    }
    if (isMine(id)) {
      songs.set(id, song);
      saveSong(id, song);
    }
    scheduleRender();
  }

  // Songs without tags or a manual BPM anymore, and those stored by versions
  // that kept every song seen.
  function forgetOthers() {
    const others = [...songs.keys()].filter((id) => !isMine(id));
    if (!others.length) {
      return;
    }

    others.forEach((id) => songs.delete(id));
    removeSongs(others);
  }

  function addKnownBpms(bpms) {
    for (const [id, bpm] of Object.entries(bpms ?? {})) {
      knownBpms.set(id, bpm);
    }
  }

  function listSongs() {
    if (getScope() === Scope.MINE) {
      return songs;
    }

    const listed = new Map();
    for (const [id, song] of playlist) {
      const bpm = songs.get(id)?.bpm ?? knownBpms.get(id) ?? null;
      listed.set(id, { ...song, bpm });
    }
    return listed;
  }

  // Other pages, such as that of a song just clicked, leave the list as is.
  async function onPageChanged(tab) {
    const path = tab?.url ? trackListPath(tab.url) : null;
    if (path === null || path === playlistPath) {
      return;
    }

    playlistPath = path;
    playlist = new Map();
    playlistNote = "Loading the playlist…";
    scheduleRender();

    // Private lists are refused or, for loved tracks, come back empty.
    let tracks = await fetchTrackList(path);
    if (!tracks?.size) {
      tracks = (await listWithSession(tab.id, path)) ?? tracks;
    }
    if (path !== playlistPath) {
      return;
    }

    if (!tracks) {
      // Lets the same page be tried again.
      playlistPath = null;
    }
    playlist = tracks ?? playlist;
    playlistNote = tracks
      ? "No songs with a BPM here."
      : "Could not read this playlist. It may be private: reload the Deezer tab and check that you are logged in.";
    scheduleRender();
    loader.start();
  }

  async function load() {
    const stored = await storage.local.get(null);
    applyTheme(stored[THEME_STORAGE_KEY]);

    for (const [key, value] of Object.entries(stored)) {
      addSong(key, value);
      updateTags(key, value);
    }
    overrides = parseManualOverrides(stored[MANUAL_BPM_STORAGE_KEY]);
    addKnownBpms(stored[BPM_CACHE_STORAGE_KEY]);
    forgetOthers();

    render();
    loader.start();
  }

  function addSong(key, song) {
    const id = songIdFromKey(key);
    if (id === null) {
      return;
    }

    if (song) {
      songs.set(id, song);
    } else {
      songs.delete(id);
    }
  }

  function updateTags(key, songTags) {
    const id = tagsIdFromKey(key);
    if (id === null) {
      return;
    }

    if (songTags?.length) {
      tags.set(id, songTags);
    } else {
      tags.delete(id);
    }
  }

  function onStorageChanged(changes, area) {
    if (area !== "local") {
      return;
    }

    for (const [key, { newValue }] of Object.entries(changes)) {
      addSong(key, newValue);
      updateTags(key, newValue);
    }

    if (changes[MANUAL_BPM_STORAGE_KEY]) {
      overrides = parseManualOverrides(
        changes[MANUAL_BPM_STORAGE_KEY].newValue,
      );
    }
    addKnownBpms(changes[BPM_CACHE_STORAGE_KEY]?.newValue);
    applyTheme(changes[THEME_STORAGE_KEY]?.newValue);

    forgetOthers();
    loader.start();
    scheduleRender();
  }

  // ── UI ────────────────────────────────────────────────────────────────────

  // Deezer's colors, as last seen in a tab (see content/theme.js).
  function applyTheme(theme) {
    if (!theme) {
      return;
    }

    const { style } = document.documentElement;
    style.setProperty("color-scheme", theme.scheme);
    for (const [name, value] of Object.entries(theme.colors)) {
      style.setProperty(name, value);
    }
  }

  function scheduleRender() {
    if (renderTimer !== null) {
      return;
    }

    renderTimer = setTimeout(() => {
      renderTimer = null;
      render();
    }, RENDER_DELAY_MS);
  }

  function render() {
    const listed = listSongs();
    renderTags(listed);

    const results = searchSongs(listed, overrides, tags, {
      text: els.text.value,
      bpm: els.bpm.value,
      tags: selectedTags,
    });
    const pending = loader.pending().length;

    els.count.textContent = describeResults(results);
    els.progress.textContent = pending ? `Loading ${countSongs(pending)}…` : "";
    renderRows((results ?? []).slice(0, MAX_RESULTS));
  }

  // Tags found only on songs without a BPM would filter down to nothing.
  function listTags(listed) {
    const names = new Set();
    for (const [id, song] of listed) {
      if (overrides.has(id) || song.bpm) {
        tags.get(id)?.forEach((tag) => names.add(tag));
      }
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  }

  function renderTags(listed) {
    const names = listTags(listed);
    for (const tag of selectedTags) {
      if (!names.includes(tag)) {
        selectedTags.delete(tag);
      }
    }

    // Kept in place when unchanged, like the rows below.
    const next = JSON.stringify(names);
    if (next !== shownTags) {
      shownTags = next;
      els.tags.replaceChildren(...names.map(createTagButton));
    }

    for (const button of els.tags.children) {
      button.ariaPressed = String(selectedTags.has(button.textContent));
    }
  }

  function createTagButton(tag) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tag";
    button.textContent = tag;
    button.addEventListener("click", () => toggleTag(tag));
    return button;
  }

  function toggleTag(tag) {
    if (!selectedTags.delete(tag)) {
      selectedTags.add(tag);
    }
    render();
  }

  // Loading details triggers several updates a second. Rebuilding the list each
  // time would drop the keyboard focus and clicks in progress, so leave it
  // alone unless the visible rows change, and while tags are being edited.
  function renderRows(rows) {
    const next = JSON.stringify(rows);
    if (editing || next === shownRows) {
      return;
    }

    shownRows = next;
    els.results.replaceChildren(...rows.map(createRow));
  }

  function countSongs(count) {
    return `${count} song${count === 1 ? "" : "s"}`;
  }

  function describeResults(results) {
    if (!results) {
      return "Enter a BPM like 120, 90-110, >100 or <=130.";
    }
    if (!results.length) {
      return describeEmptyList();
    }
    if (results.length > MAX_RESULTS) {
      return `${countSongs(results.length)}, first ${MAX_RESULTS} shown`;
    }
    return countSongs(results.length);
  }

  function describeEmptyList() {
    if (els.text.value || els.bpm.value || selectedTags.size) {
      return "No matching songs.";
    }
    if (getScope() === Scope.MINE) {
      return "No songs yet. Tag a song or set its BPM to add it here.";
    }
    return playlist.size && loader.pending().length
      ? "Looking for songs with a BPM…"
      : playlistNote;
  }

  function createRow(song) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "song";
    button.title = `${song.title} — ${song.artist}`;
    button.append(
      createCell("song-title", song.title),
      createCell("song-artist", song.artist),
      createCell(bpmClass(song), song.bpm),
    );
    if (song.tags.length) {
      button.append(createCell("song-tags", song.tags.join(", ")));
    }
    button.addEventListener("click", () => openSong(song.id));

    const item = document.createElement("li");
    item.append(button, createEditButton(song, item));
    return item;
  }

  function createEditButton(song, item) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "edit-tags";
    button.title = "Edit tags";
    button.ariaLabel = `Edit tags of ${song.title}`;
    button.textContent = "#";
    button.addEventListener("click", () => editTags(song, item));
    return button;
  }

  function editTags(song, item) {
    if (editing) {
      return;
    }

    const input = document.createElement("input");
    input.className = "tag-input";
    input.placeholder = "chill, running";
    input.ariaLabel = `Tags of ${song.title}`;
    item.append(input);

    editing = true;
    openTagEditor(input, {
      trackId: song.id,
      tags: song.tags,
      onClose: () => {
        editing = false;
        input.remove();
        render();
      },
    });
  }

  function createCell(className, text) {
    const cell = document.createElement("span");
    cell.className = className;
    cell.textContent = text;
    return cell;
  }

  function bpmClass(song) {
    return song.manual ? "song-bpm song-bpm--manual" : "song-bpm";
  }

  async function openSong(trackId) {
    try {
      await showTrack(trackId);
    } catch (error) {
      els.count.textContent = `Could not open the song: ${error.message}`;
    }
  }

  function restoreScope() {
    if (localStorage.getItem(SCOPE_STORAGE_KEY) === Scope.PLAYLIST) {
      els.form.elements.scope.value = Scope.PLAYLIST;
    }
  }

  function saveScope(event) {
    if (event.target.name === "scope") {
      localStorage.setItem(SCOPE_STORAGE_KEY, event.target.value);
      loader.start();
    }
  }

  restoreScope();
  els.form.addEventListener("change", saveScope);
  els.form.addEventListener("submit", (event) => event.preventDefault());
  els.form.addEventListener("input", scheduleRender);
  storage.onChanged.addListener(onStorageChanged);

  load()
    .then(() => watchDeezerPage(onPageChanged))
    .catch((error) => {
      els.count.textContent = `Could not read saved songs: ${error.message}`;
    });
})();
