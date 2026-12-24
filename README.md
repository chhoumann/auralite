<div align="center">

<img width="760" src="https://art.maximjsx.com/api/banner?title=Auralite&font=righteous&pattern=waves&backdrop=flat&align=left&colors=c9b6ff,c9b6ff&background=1e1a2b,2f2747,4b3a80&subtitle=Speak%20into%20Obsidian&height=260" alt="Auralite: speak into Obsidian">

[![Release](https://img.shields.io/github/v/release/chhoumann/auralite?color=6c56b8)](https://github.com/chhoumann/auralite/releases)
[![Obsidian](https://img.shields.io/badge/Obsidian-1.13.4%2B-6c56b8?logo=obsidian&logoColor=white)](https://obsidian.md)
[![License](https://img.shields.io/badge/license-MIT-6c56b8)](LICENSE)

[Get started](https://auralite.obsidian.guide/get-started/) | [Documentation](https://auralite.obsidian.guide) | [Privacy](https://auralite.obsidian.guide/privacy/) | [Issues](https://github.com/chhoumann/auralite/issues)

</div>

Auralite is an Obsidian plugin with two ways to listen. **Transcribe** types what you say at your cursor. The **assistant** carries out what you ask for: it writes, creates a note, edits the open one or runs a QuickAdd choice. Audio and text go straight from Obsidian to OpenAI with your own API key.

| You say | What happens |
|---|---|
| "Write three ideas for a weekend project" | The text appears [at your cursor](https://auralite.obsidian.guide/write/) |
| "Create a note about quantum physics and open it in a split" | A [new note](https://auralite.obsidian.guide/create-notes/), started from your template if you set one |
| "Make the second paragraph more concise" | An [edit of the open note](https://auralite.obsidian.guide/edit-notes/) that you accept or reject side by side |
| "Add buy oat milk to my shopping list" | Your [QuickAdd](https://auralite.obsidian.guide/quickadd/) capture runs with "buy oat milk" as its value |

## Install

Auralite isn't in the community plugin directory yet, so use [BRAT](https://tfthacker.com/brat-quick-guide), which also keeps it up to date:

1. Install BRAT from **Settings > Community plugins**.
2. Run **BRAT: Add a beta plugin for testing** from the command palette and enter `chhoumann/auralite`.
3. Turn on Auralite in **Settings > Community plugins**.
4. In **Settings > Auralite**, select **Link** next to **OpenAI API key**, then choose a secret or add one.

You need Obsidian 1.13.4 or later, an [OpenAI API key](https://platform.openai.com/api-keys) with billing set up, a microphone and an internet connection.

<details>
<summary>Install by hand</summary>

1. Download `manifest.json`, `main.js` and `styles.css` from the [latest release](https://github.com/chhoumann/auralite/releases/latest).
2. Put them in `<vault>/.obsidian/plugins/auralite/`.
3. Turn on Auralite in **Settings > Community plugins**.

</details>

## Commands

| Command | What it does |
|---|---|
| **Auralite: Transcribe** | Starts recording. Run it again to stop and insert the text |
| **Auralite: Start Assistant** | Listens to a request. Run it again to stop and carry it out |
| **Auralite: Cancel Ongoing Operation** | Stops whatever Auralite is doing |

There are no default hotkeys, you can set your own in **Settings > Hotkeys**. A few things you can turn on in the settings: stop after a few seconds of silence, keep each recording as an attachment below its transcript, and a template for new notes.

Requests work best when they say exactly what you want, such as "add a bullet list of project goals". You can ask for headings, lists and Markdown links, and for LaTeX between `$$`.

From a terminal, `obsidian auralite:status` prints JSON with the key availability (`configured`), the activity (`busy`), the models and per-action overrides. It works without a key and sends nothing to OpenAI.

## Models and your key

The assistant uses `gpt-6-luna`, recordings use `gpt-transcribe`. When you update Auralite, retired and retiring models in your settings are replaced, including per-action overrides:

| Used before | Replaced by | Ahead of |
|---|---|---|
| GPT-4.1 and GPT-4o models | `gpt-6-luna` | [January 14, 2027](https://developers.openai.com/api/docs/deprecations) |
| `whisper-1`, `gpt-4o-transcribe`, `gpt-4o-mini-transcribe` | `gpt-transcribe` | February 26, 2027 |

Your templates and usage history stay as they are.

> [!NOTE]
> The key is kept in Obsidian's secret storage. When you update from an older version, Auralite copies your key there and checks the copy before removing the plain text from `data.json`. If secret storage is not available, the key stays in `data.json` and Auralite tries again on the next load.

What is sent to OpenAI and what stays on your device is listed on the [privacy page](https://auralite.obsidian.guide/privacy/).

## Development

Use Node.js 24 and the pnpm version pinned in `package.json`.

```bash
pnpm install --frozen-lockfile
pnpm run dev    # Watch the source
pnpm run lint
pnpm test
pnpm run build  # Type-check source and tests, then build main.js
```

The plugin files are `main.js`, `manifest.json` and `styles.css` at the repository root. Pull requests are welcome: work on a branch such as `feat/new-feature` and run lint, tests and build before you open one.

<details>
<summary>Project structure</summary>

```
src/
├── main.ts             # Plugin entry point
├── commands.ts         # Obsidian commands
├── ai.ts               # AI integration
├── AudioRecorder.ts    # Voice recording
├── actions/            # AI actions (create, write, edit, QuickAdd)
├── tasks/              # Background tasks
└── components/         # UI components
```

</details>

<details>
<summary>Docs site</summary>

The site in `docs/` is its own Astro and Starlight project with its own lockfile. Run `pnpm install` and `pnpm run dev` inside `docs/` to work on it. Its theme in `docs/src/obsidian-guide-theme/` is synced from the obsidian.guide theme kit, so change it there rather than here.

</details>

<details>
<summary>Live tests</summary>

CI runs the live suite against Obsidian 1.13.4 and 1.15.1. To run it yourself, install Obsidian with its CLI enabled. On headless Linux install Xvfb and xauth. Run these commands in the same shell to use a private profile and vault for this worktree. The tests generate audio locally and mock OpenAI HTTP responses.

```bash
pnpm run build
eval "$(pnpm exec obsidian-e2e start --print-env)"
HOME="$OBSIDIAN_E2E_OBSIDIAN_HOME" ./node_modules/.bin/vitest run --config vitest.e2e.config.mts
pnpm run stop:e2e-obsidian
```

</details>

<details>
<summary>Releases</summary>

The [shared workflows](https://github.com/chhoumann/obsidian-plugin-workflows#per-repo-github-app-setup) prepare a release PR after CI succeeds on `master`. Install `auralite-release-bot` on this repository and configure the `RELEASE_APP_CLIENT_ID` variable and `RELEASE_APP_PRIVATE_KEY` secret. Merging the generated release PR triggers validation and publishing.

</details>

<div align="center">
<sub><a href="LICENSE">MIT</a> | Made by <a href="https://bagerbach.com">Christian B. B. Houmann</a> | <a href="https://twitter.com/chrisbbh">@chrisbbh</a> | <a href="https://buymeacoffee.com/chhoumann">Buy me a coffee</a></sub>
</div>
