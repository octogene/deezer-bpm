(function () {
  "use strict";

  const { BPM_CACHE_STORAGE_KEY, MANUAL_BPM_STORAGE_KEY } =
    window.DeezerBpm.constants;
  const { parseManualOverrides } = window.DeezerBpm.manualBpm;
  const { songIdFromKey } = window.DeezerBpm.songs;
  const { tagsIdFromKey } = window.DeezerBpm.tags;
  const { openTagEditor } = window.DeezerBpm.tagEditor;
  const { Scope, searchSongs } = window.DeezerBpm.search;
  const { createDetailsLoader } = window.DeezerBpm.details;
  const { showTrack } = window.DeezerBpm.tabs;

  const storage =
    typeof browser !== "undefined" ? browser.storage : chrome.storage;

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
  let cachedIds = [];
  let renderTimer = null;
  let shownRows = "";
  let shownTags = "";
  let editing = false;

  const loader = createDetailsLoader(() => {
    const ids = new Set([...overrides.keys(), ...tags.keys(), ...cachedIds]);
    return [...ids].filter((id) => !songs.has(id));
  });

  // ── Data ──────────────────────────────────────────────────────────────────

  async function load() {
    const stored = await storage.local.get(null);

    for (const [key, value] of Object.entries(stored)) {
      addSong(key, value);
      updateTags(key, value);
    }
    overrides = parseManualOverrides(stored[MANUAL_BPM_STORAGE_KEY]);
    cachedIds = Object.keys(stored[BPM_CACHE_STORAGE_KEY] ?? {});

    render();
    loader.start();
  }

  function addSong(key, song) {
    const id = songIdFromKey(key);
    if (id !== null && song) {
      songs.set(id, song);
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

    // An import or an online sync can bring in songs never seen here.
    if (changes[MANUAL_BPM_STORAGE_KEY]) {
      overrides = parseManualOverrides(
        changes[MANUAL_BPM_STORAGE_KEY].newValue,
      );
      loader.start();
    }

    // So can tagging a song whose BPM was cached before titles were stored.
    if (Object.keys(changes).some((key) => tagsIdFromKey(key) !== null)) {
      loader.start();
    }

    scheduleRender();
  }

  // ── UI ────────────────────────────────────────────────────────────────────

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
    renderTags();

    const results = searchSongs(songs, overrides, tags, {
      text: els.text.value,
      bpm: els.bpm.value,
      tags: selectedTags,
      scope: els.form.elements.scope.value,
    });
    const pending = loader.pending().length;

    els.count.textContent = describeResults(results);
    els.progress.textContent = pending
      ? `Loading details of ${countSongs(pending)}…`
      : "";
    renderRows((results ?? []).slice(0, MAX_RESULTS));
  }

  // Tags found only on songs without a BPM would filter down to nothing.
  function listTags() {
    const names = new Set();
    for (const [id, songTags] of tags) {
      if (overrides.has(id) || songs.get(id)?.bpm) {
        songTags.forEach((tag) => names.add(tag));
      }
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  }

  function renderTags() {
    const names = listTags();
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
    return els.form.elements.scope.value === Scope.MINE
      ? "No songs yet. Tag a song or set its BPM to add it here."
      : "No songs yet. Turn on BPMs in a Deezer playlist to add some.";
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
    if (localStorage.getItem(SCOPE_STORAGE_KEY) === Scope.ALL) {
      els.form.elements.scope.value = Scope.ALL;
    }
  }

  function saveScope(event) {
    if (event.target.name === "scope") {
      localStorage.setItem(SCOPE_STORAGE_KEY, event.target.value);
    }
  }

  restoreScope();
  els.form.addEventListener("change", saveScope);
  els.form.addEventListener("submit", (event) => event.preventDefault());
  els.form.addEventListener("input", scheduleRender);
  storage.onChanged.addListener(onStorageChanged);

  load().catch((error) => {
    els.count.textContent = `Could not read saved songs: ${error.message}`;
  });
})();
