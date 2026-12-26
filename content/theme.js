(function () {
  "use strict";

  window.DeezerBpm = window.DeezerBpm || {};

  // Shares Deezer's current colors with the sidebar, a separate page that does
  // not see them. They depend on the theme chosen in Deezer.
  //
  //   "dbpm:theme" -> { scheme: "dark", colors: { "--bg": "#000000", ... } }

  const { THEME_STORAGE_KEY } = window.DeezerBpm.constants;

  const storage =
    typeof browser !== "undefined" ? browser.storage : chrome.storage;

  // Sidebar variable -> Deezer variable, the same ones as in styles.css.
  const COLORS = {
    "--bg": "--tempo-colors-background-neutral-primary-default",
    "--surface": "--tempo-colors-background-neutral-secondary-default",
    "--border": "--tempo-colors-border-neutral-primary-default",
    "--purple": "--tempo-colors-background-accent-primary-default",
    "--text": "--tempo-colors-text-neutral-primary-default",
    "--muted": "--tempo-colors-text-neutral-secondary-default",
  };

  let savedTheme = "";

  function readTheme() {
    const root = document.documentElement;
    const style = getComputedStyle(root);
    const colors = {};

    for (const [name, deezerName] of Object.entries(COLORS)) {
      const value = style.getPropertyValue(deezerName).trim();
      if (value) {
        colors[name] = value;
      }
    }

    return {
      scheme: root.dataset.theme === "light" ? "light" : "dark",
      colors,
    };
  }

  async function saveTheme() {
    const theme = readTheme();
    const next = JSON.stringify(theme);
    if (next === savedTheme || !Object.keys(theme.colors).length) {
      return;
    }

    savedTheme = next;
    try {
      await storage.local.set({ [THEME_STORAGE_KEY]: theme });
    } catch (error) {
      console.warn("[Deezer BPM] Could not save the theme:", error);
    }
  }

  function initTheme() {
    saveTheme();
    // Deezer's stylesheets may still be loading.
    window.addEventListener("load", saveTheme);
    new MutationObserver(saveTheme).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "class"],
    });
  }

  window.DeezerBpm.theme = { initTheme };
})();
