// Loads the real sidebar page and its scripts into jsdom, on top of an
// in-memory extension API.

import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const PAGE = new URL("../../sidebar/sidebar.html", import.meta.url);

function createStorage(store) {
  const listeners = [];

  return {
    onChanged: { addListener: (listener) => listeners.push(listener) },
    local: {
      get: async (key) =>
        structuredClone(key === null ? store : { [key]: store[key] }),
      set: async (values) => {
        const changes = {};
        for (const [key, newValue] of Object.entries(values)) {
          changes[key] = { oldValue: store[key], newValue };
          store[key] = structuredClone(newValue);
        }
        for (const listener of listeners) {
          listener(changes, "local");
        }
      },
    },
  };
}

/**
 * @param {object} options
 * @param {object} [options.store] Initial storage.local content.
 * @param {(id: string) => object} [options.track] Deezer's answer for a track.
 * @param {object[]} [options.tabs] Open Deezer tabs.
 * @param {(tabId: number, message: object) => Promise<any>} [options.onMessage]
 */
export async function openSidebar({
  store = {},
  track = () => ({ error: { code: 800 } }),
  tabs = [],
  onMessage = async () => ({ ok: true }),
} = {}) {
  const dom = new JSDOM(readFileSync(PAGE, "utf8"), {
    url: "https://extension.test/sidebar/sidebar.html",
    runScripts: "outside-only",
  });
  const { window } = dom;
  const calls = [];
  const requested = [];
  const record =
    (name) =>
    async (...args) => {
      calls.push(structuredClone([name, ...args]));
    };

  window.chrome = {
    storage: createStorage(store),
    tabs: {
      query: async () => tabs,
      sendMessage: async (tabId, message) => {
        calls.push(structuredClone(["sendMessage", tabId, message]));
        return onMessage(tabId, message);
      },
      update: record("update"),
      create: record("create"),
    },
    windows: {
      getCurrent: async () => ({ id: 1 }),
      update: record("focusWindow"),
    },
  };
  window.fetch = async (url) => {
    const id = url.split("/").pop();
    requested.push(id);
    return Response.json(track(id));
  };
  // jsdom has no Web Locks; a single page never has to wait for one.
  window.navigator.locks = { request: (name, callback) => callback() };
  // Collapses the pauses between requests.
  const { setTimeout: realTimeout } = window;
  window.setTimeout = (callback) => realTimeout(callback, 0);

  for (const script of window.document.querySelectorAll("script[src]")) {
    const url = new URL(script.getAttribute("src"), PAGE);
    window.eval(`${readFileSync(url, "utf8")}\n//# sourceURL=${url.pathname}`);
  }
  await settle();

  return {
    window,
    document: window.document,
    store,
    calls,
    requested,
    rows: () =>
      [...window.document.querySelectorAll("#results button")].map((row) =>
        [...row.querySelectorAll("span")].map((cell) => cell.textContent),
      ),
    text: (selector) => window.document.querySelector(selector).textContent,
    type: async (selector, value) => {
      const input = window.document.querySelector(selector);
      input.value = value;
      input.dispatchEvent(new window.Event("input", { bubbles: true }));
      await settle();
    },
    click: async (index) => {
      window.document.querySelectorAll("#results button")[index].click();
      await settle();
    },
  };
}

/** Lets promise chains and collapsed timers run dry. */
export function settle() {
  return new Promise((resolve) => setTimeout(resolve, 60));
}
