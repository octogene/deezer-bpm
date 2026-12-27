(function () {
  "use strict";

  const runtime =
    typeof browser !== "undefined" ? browser.runtime : chrome.runtime;

  const { DEBUG_STORAGE_KEY } = window.DeezerBpm.constants;
  const { addTags, replaceAllTags } = window.DeezerBpm.tags;
  const { validateAndBuild, describeCounts } = window.DeezerBpm.csv;

  const DEBUG = localStorage.getItem(DEBUG_STORAGE_KEY) === "1";
  const log = (...args) => {
    if (DEBUG) console.log("[Deezer BPM][import]", ...args);
  };

  let els = {};

  document.addEventListener("DOMContentLoaded", init);

  function init() {
    els = {
      chooseBtn: document.getElementById("choose-btn"),
      fileInput: document.getElementById("file-input"),
      replaceAll: document.getElementById("replace-all"),
      status: document.getElementById("status"),
    };

    els.chooseBtn.addEventListener("click", () => els.fileInput.click());
    els.fileInput.addEventListener("change", () => {
      const file = els.fileInput.files[0];
      if (file) onImport(file);
      // Reset so selecting the same file again re-triggers "change".
      els.fileInput.value = "";
    });
  }

  async function onImport(file) {
    els.chooseBtn.disabled = true;
    setStatus("Reading file…", "info");
    log("Import started:", {
      name: file?.name,
      size: file?.size,
      type: file?.type,
    });

    try {
      const text = await file.text();
      log("File read. length:", text.length);

      const result = validateAndBuild(text);
      log("Validation result:", result);

      if (result.error) {
        log("Import rejected:", result.error);
        setStatus(result.error, "err");
        return;
      }

      const replaceAll = els.replaceAll.checked;
      const bpmCount = Object.keys(result.valid).length;
      log("Writing overrides:", { replaceAll, bpmCount });

      if (bpmCount || replaceAll) {
        await importBpms(result.valid, replaceAll);
      }
      if (result.tags) {
        await (replaceAll ? replaceAllTags : addTags)(result.tags);
      }

      const parts = [`Imported ${describeCounts(bpmCount, result.tags?.size)}`];
      if (result.skipped) {
        parts.push(
          `${result.skipped} row${result.skipped === 1 ? "" : "s"} skipped`,
        );
      }
      setStatus(`${parts.join(", ")}. You can close this window.`, "ok");
    } catch (error) {
      // Log the whole error object -- its .message is sometimes empty (e.g.
      // storage quota / serialization errors).
      console.error("[Deezer BPM][import] Import failed:", error);
      setStatus(`Import failed: ${error?.message || error}`, "err");
    } finally {
      els.chooseBtn.disabled = false;
    }
  }

  // The background script writes the BPMs, as a sync may be changing them too.
  async function importBpms(overrides, replaceAll) {
    const response = await runtime.sendMessage({
      type: "import-manual-overrides",
      overrides,
      replaceAll,
    });
    if (!response?.ok) {
      throw new Error(response?.error || "manual override import failed");
    }
    log("Import write succeeded; total overrides:", response.count);
  }

  function setStatus(message, kind) {
    els.status.textContent = message;
    els.status.className = kind || "info";
  }
})();
