# Deezer BPM

A browser extension for Firefox and Chrome that displays the BPM of songs on [Deezer](https://www.deezer.com).

## Features

- **Floating badge** — shows the BPM of the currently playing track in a fixed badge at the bottom-right of the page
- **Playlist mode** — shows the BPM next to each track in a playlist or album view, loaded lazily as you scroll
- **BPM Selection & Filtering** — select and filter tracks by BPM range using expressions like `>120` or `124`
- **Manual BPM overrides** — double-click a BPM cell to set your own value; export/import them as CSV, along with your tags
- **Online sync** — sync your manual overrides across browsers with a private sync code (no account needed)
- **Persistent preference** — playlist mode and other settings are remembered across sessions
- **Localized** — UI available in English and French

## Screenshots

<img src="screenshots/playlist.png" width="1024" alt="Deezer BPM in playlist view" />

## Installation

### From a release (recommended)

**Firefox**

1. Download the latest `.xpi` file from the [Releases](../../releases) page
2. Open Firefox and go to `about:addons`
3. Click the gear icon → **Install Add-on From File…**
4. Select the downloaded `.xpi`

**Chrome**

1. Download the latest `.zip` file from the [Releases](../../releases) page
2. Unzip it
3. Open Chrome and go to `chrome://extensions`
4. Enable **Developer mode** (top-right toggle)
5. Click **Load unpacked** and select the unzipped folder

### From source

1. Clone the repository
   ```bash
   git clone https://github.com/octogene/deezer-bpm.git
   ```
2. Open Firefox and go to `about:debugging`
3. Click **This Firefox** → **Load Temporary Add-on…**
4. Select `deezer-bpm/manifest.json`

> **Note:** Temporary add-ons are removed when Firefox restarts. Use the signed `.xpi` for a permanent installation.

## Usage

1. Navigate to [deezer.com](https://www.deezer.com) and play a track
2. A small circular **BPM badge** appears at the bottom-right of the page
3. To show BPM for every track in a playlist or album, click the **≡** button on the badge
   - The button turns **bold green** when playlist mode is active
   - BPM values appear next to the track duration column and load as you scroll
4. To filter or select tracks by BPM, click the **filter icon** on the badge
   - Enter an expression: `>120` (greater than 120), `<=90` (less or equal to 90), `120-130` (range), or `124` (exact match)
   - Matching tracks are highlighted and automatically checked in the playlist
5. To tag the playing song, click **#** next to the BPM badge and enter tags separated by commas
6. To search your songs, open the extension popup and click **Open sidebar**
   - **My songs** lists those you tagged or set the BPM of, **This playlist** those of the playlist or album open in Deezer; songs without a BPM are left out
   - Search by title, artist, tag or BPM, using the same expressions
   - Click **#** next to a song to edit its tags, and the tags at the top to filter by them
   - Click a song to open it in the Deezer tab without interrupting the music

## Syncing manual overrides across browsers

Manual BPM overrides (double-click a BPM cell to set one) can be synced online
from the extension popup, with **no account** — just a private **sync code**:

1. Open the popup → **Sync** → **Create**, complete the anti-bot check, then
   paste the generated code into the popup.
2. On another browser, paste the same code and click **Merge now**.
   - **Merge** applies independent edits and deletions from both sides.
   - If both browsers changed the same track, the value stays local and automatic
     sync pauses that track. **Use local changes** explicitly uploads it.
3. Tick **Auto-sync every 15 minutes** to keep browsers in sync automatically
   (auto-sync never overwrites unresolved same-track conflicts).

The code is the only secret — anyone who has it can read and change your BPMs, so
keep it private. Syncing requires the D1-backed Worker to be deployed (see
[`worker/README.md`](worker/README.md)) and its URL configured in `manifest.json`
and `background.js`.

## How it works

BPM data is fetched from the public [Deezer API](https://developers.deezer.com/api) (`/track/{id}`) — no API key required.

For playlist mode, the extension fetches the full track list from the API (`/playlist/{id}/tracks` or `/album/{id}/tracks`) and maps each visible row using Deezer's virtual list `aria-rowindex` attribute. Results are cached for the session so tracks are never fetched twice.

## Development

The extension is a plain WebExtension (Manifest V3) with no build step.

```
deezer-bpm/
├── manifest.json
├── background.js   # service worker: update page + online-sync engine/alarm
├── content/        # content script modules
├── popup/          # browser-action popup (export/import + sync UI)
├── sidebar/        # song search (Firefox sidebar, Chrome side panel)
├── worker/         # Cloudflare Worker + D1 sync backend (deploy separately)
├── styles.css      # badge and inline BPM tag styles
├── _locales/       # internationalization support
└── icons/          # extension icons
```

To work on it locally, load it as a temporary add-on (see [From source](#from-source) above). After editing a file, click **Reload** in `about:debugging`.

### Linting

We use ESLint to maintain code quality. To run the linter:

```bash
npm install
npm run lint:js
```

## Documentation

For more details on how the extension works and a full FAQ, visit the official documentation at [octogene.github.io/deezer-bpm](https://octogene.github.io/deezer-bpm/).

## Publishing a release

The CI workflow builds and signs the extension automatically when a version tag is pushed:

```bash
git tag v1.0.0
git push origin v1.0.0
```

This requires several repository secrets to be set (**Settings → Secrets → Actions**):

| Secret                  | Description                     |
| ----------------------- | ------------------------------- |
| `AMO_API_KEY`           | AMO JWT issuer key (Firefox)    |
| `AMO_API_SECRET`        | AMO JWT secret (Firefox)        |
| `CHROME_EXTENSION_ID`   | The ID of your Chrome extension |
| `CHROME_CLIENT_ID`      | Google OAuth2 Client ID         |
| `CHROME_CLIENT_SECRET`  | Google OAuth2 Client Secret     |
| `CHROME_REFRESH_TOKEN`  | Google OAuth2 Refresh Token     |
| `CLOUDFLARE_API_TOKEN`  | Worker and D1 deployment token  |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account ID           |
| `R2_ACCESS_KEY_ID`      | Terraform-state R2 access key   |
| `R2_SECRET_ACCESS_KEY`  | Terraform-state R2 secret key   |
| `TURNSTILE_SITE_KEY`    | Sync-code activation site key   |
| `TURNSTILE_SECRET_KEY`  | Sync-code activation secret     |

Generate Firefox secrets at [addons.mozilla.org/developers/addon/api/key](https://addons.mozilla.org/developers/addon/api/key).
For Chrome, follow the [Google documentation](https://developer.chrome.com/docs/webstore/using-api) to set up API access.

## License

MIT
