(function () {
  "use strict";

  window.DeezerBpm = window.DeezerBpm || {};

  // Shared by popup.js (export) and import.js (import), which run in
  // separate windows with no other way to share code.

  const { isValidTrackId, isValidManualBpm } = window.DeezerBpm.manualBpm;
  const { parseTags } = window.DeezerBpm.tags;

  // Schema version written into (and validated from) the export file. Still 1
  // with the tags column: older versions ignore it and can read the BPMs.
  const CSV_FORMAT_VERSION = 1;
  const CSV_HEADER = "track_id,bpm,tags";

  // The file only holds what the user entered: it needs no network and
  // round-trips exactly. A song may have a BPM, tags, or both:
  //
  //   3135556,123,"chill, running"
  //   3135557,,"chill"
  function buildCsv(overrides, tags, extensionVersion) {
    const lines = [
      `# Deezer BPM manual overrides; format=${CSV_FORMAT_VERSION}; extension=${extensionVersion}`,
      CSV_HEADER,
    ];

    for (const id of new Set([...Object.keys(overrides), ...tags.keys()])) {
      lines.push(`${id},${overrides[id] ?? ""},${quoteTags(tags.get(id))}`);
    }

    return lines.join("\r\n") + "\r\n";
  }

  function quoteTags(tags) {
    return tags ? `"${tags.join(", ").replaceAll('"', '""')}"` : "";
  }

  // Returns the BPMs in `valid`, and in `tags` a Map of the tags, or null if the
  // file has no tags column.
  function validateAndBuild(text) {
    const { rows } = detectDelimiterAndParse(text);

    const headerIdx = findHeaderIndex(rows);
    if (headerIdx === -1) {
      return { error: "The file is empty." };
    }

    const header = rows[headerIdx].map((h) => h.trim().toLowerCase());
    const idIdx = header.indexOf("track_id");
    const bpmIdx = header.indexOf("bpm");
    const tagsIdx = header.indexOf("tags");

    if (idIdx === -1 || bpmIdx === -1) {
      return {
        error:
          "Invalid file: the CSV must have a header row with 'track_id' and " +
          "'bpm' columns.",
      };
    }

    const fileFormat = readFileFormat(rows, headerIdx);
    if (fileFormat !== null && fileFormat > CSV_FORMAT_VERSION) {
      return {
        error:
          `This file uses format v${fileFormat}, but this version of the ` +
          `extension only understands up to v${CSV_FORMAT_VERSION}. ` +
          `Please update the extension.`,
      };
    }

    const valid = {};
    const tags = tagsIdx === -1 ? null : new Map();
    let skipped = 0;

    for (let i = headerIdx + 1; i < rows.length; i++) {
      const cells = rows[i];
      if (isBlankRow(cells)) continue;

      const id = (cells[idIdx] ?? "").trim();
      const bpm = Number((cells[bpmIdx] ?? "").trim());
      const rowTags = tags ? parseTags(cells[tagsIdx] ?? "") : [];
      const hasBpm = isValidManualBpm(bpm);

      if (!isValidTrackId(id) || (!hasBpm && !rowTags.length)) {
        skipped++;
        continue;
      }

      if (hasBpm) {
        valid[id] = bpm;
      }
      if (rowTags.length) {
        tags.set(id, rowTags);
      }
    }

    if (!Object.keys(valid).length && !tags?.size) {
      return {
        error: `No valid rows found (${skipped} skipped). Nothing was imported.`,
      };
    }

    return { valid, tags, skipped };
  }

  function isBlankRow(row) {
    return row.length === 1 && (row[0] ?? "").trim() === "";
  }

  // Finds the first row that isn't blank or a comment (a row whose first cell
  // starts with "#", once quotes have already been stripped by parseCsv).
  // Comment lines are only recognised before the header, so a data cell that
  // happens to start with "#" is never mistaken for one.
  function findHeaderIndex(rows) {
    for (let i = 0; i < rows.length; i++) {
      if (isBlankRow(rows[i])) continue;
      if ((rows[i][0] ?? "").trim().startsWith("#")) continue;
      return i;
    }
    return -1;
  }

  // Reads "format=<n>" from a "#..."-prefixed comment row found before the
  // header, once parseCsv has already stripped any quoting -- unlike a raw-text
  // regex, this can't be fooled by a spreadsheet app quoting the comment line.
  function readFileFormat(rows, headerIdx) {
    for (let i = 0; i < headerIdx; i++) {
      const cell = (rows[i][0] ?? "").trim();
      if (!cell.startsWith("#")) continue;
      const match = cell.match(/format\s*=\s*(\d+)/i);
      if (match) return Number(match[1]);
    }
    return null;
  }

  // Tries each candidate delimiter (comma first, since it's the extension's
  // own export format) by fully parsing the file with the real, quote-aware
  // parseCsv and checking whether the resulting header contains the required
  // columns. This reuses parseCsv's quote handling instead of sniffing the
  // delimiter from raw, possibly-quoted text, which a spreadsheet app's
  // re-save (locales default to ";", and may quote a comment line containing
  // literal ";" characters) could otherwise mis-detect.
  function detectDelimiterAndParse(text) {
    for (const delimiter of [",", ";", "\t"]) {
      const rows = parseCsv(text, delimiter);
      const headerIdx = findHeaderIndex(rows);
      if (headerIdx === -1) continue;

      const header = rows[headerIdx].map((h) => h.trim().toLowerCase());
      if (header.includes("track_id") && header.includes("bpm")) {
        return { delimiter, rows };
      }
    }

    // No candidate produced a valid header -- fall back to comma so the
    // existing "missing track_id/bpm header" error still surfaces.
    return { delimiter: ",", rows: parseCsv(text, ",") };
  }

  // RFC-4180-style CSV parser: handles quoted fields, escaped quotes (""), a
  // leading UTF-8 BOM, and CRLF / LF / CR line endings. Delimiter is supplied by
  // detectDelimiterAndParse so "," and ";" (and tab) files both parse.
  function parseCsv(text, delimiter) {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);

    const rows = [];
    let field = "";
    let row = [];
    let inQuotes = false;

    const endRow = () => {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    };

    for (let i = 0; i < text.length; i++) {
      const c = text[i];

      if (inQuotes) {
        if (c === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          field += c;
        }
        continue;
      }

      if (c === '"') {
        inQuotes = true;
      } else if (c === delimiter) {
        row.push(field);
        field = "";
      } else if (c === "\n") {
        endRow();
      } else if (c === "\r") {
        endRow();
        if (text[i + 1] === "\n") i++;
      } else {
        field += c;
      }
    }

    if (field !== "" || row.length > 0) {
      row.push(field);
      rows.push(row);
    }

    return rows;
  }

  /** "2 manual BPMs and 1 tagged song" */
  function describeCounts(bpmCount, tagCount) {
    const bpms = `${bpmCount} manual BPM${bpmCount === 1 ? "" : "s"}`;
    if (!tagCount) {
      return bpms;
    }

    const songs = `${tagCount} tagged song${tagCount === 1 ? "" : "s"}`;
    return bpmCount ? `${bpms} and ${songs}` : songs;
  }

  window.DeezerBpm.csv = {
    CSV_FORMAT_VERSION,
    buildCsv,
    validateAndBuild,
    describeCounts,
  };
})();
