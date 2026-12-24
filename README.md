# Auralite

[![GitHub release](https://img.shields.io/github/release/chhoumann/auralite.svg)](https://github.com/chhoumann/auralite/releases)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Auralite** is an AI-powered voice assistant plugin for Obsidian that transforms how you interact with your notes. Speak naturally to create content, transcribe thoughts, and manage your knowledge base hands-free.

## ✨ Key Features

- **🎙️ Voice-to-Text Transcription**: Convert speech to formatted text with OpenAI
- **🤖 AI Assistant**: Create notes, write content, and edit existing notes using voice commands
- **📝 Smart Formatting**: Automatic Markdown formatting with Obsidian-style links and LaTeX equations
- **🔇 Silence Detection**: Automatically stop recording after periods of silence
- **⚡ QuickAdd Integration**: Run your [QuickAdd](https://quickadd.obsidian.guide/) captures, templates and macros by voice
- **🎯 Note Context**: Assistant requests can include the open note, the current line or your selection. They also include your QuickAdd choice names when QuickAdd is enabled, and your default note template when creating a note, if you set one. See [what is sent to OpenAI](https://auralite.obsidian.guide/privacy/).

## 🚀 Quick Start

### Installation

#### Option 1: BRAT (Recommended)
1. Install [BRAT](https://tfthacker.com/brat-quick-guide) from Obsidian's Community Plugins
2. Open command palette → `BRAT: Add a beta plugin for testing`
3. Enter `chhoumann/auralite`
4. Enable the plugin in Settings → Community Plugins

#### Option 2: Manual Installation
1. Download `manifest.json`, `main.js`, and `styles.css` from the [latest release](https://github.com/chhoumann/auralite/releases)
2. Place files in `<vault>/.obsidian/plugins/auralite/`
3. Enable the plugin in Settings → Community Plugins

### Setup
1. Open Obsidian Settings → Auralite
2. Select **Link** next to **OpenAI API key**. Choose an existing secret or use **Add secret** to store your key, then save.
3. Auralite uses `gpt-6-luna` for the assistant and `gpt-transcribe` for audio.

On upgrade, Auralite copies your existing key to Obsidian’s secret storage and verifies it before removing the plaintext from `data.json`. If storage is unavailable, the key stays in `data.json` and Auralite retries on reload.

## 🎯 Core Commands

### Voice Transcription
**Command**: `Auralite: Transcribe`, then `Auralite: Stop Transcription` while recording
- Speak your thoughts and get formatted text at your cursor
- Automatic punctuation and paragraph breaks
- Optionally save the original recording as a vault attachment embedded after the transcript
- Supports multiple languages and accents

### AI Assistant
**Command**: `Auralite: Start Assistant`, then `Auralite: Stop Assistant` while listening

This is the `Toggle AI Assistant Listening` command, with ID `auralite:toggle-ai-assistant-listening`.

- **Create Notes**: "Create a new note about quantum physics"
- **Write Content**: "Write a summary of today's meeting"
- **Edit Text**: "Make the second paragraph more concise"
- **Add Sections**: "Add a conclusion to this note"
- **Run QuickAdd Choices**: "Add buy oat milk to my shopping list" runs the matching choice and fills in its values. Requires the QuickAdd plugin. See [Run QuickAdd choices](https://auralite.obsidian.guide/quickadd/).

### Utility
**Command**: `Auralite: Cancel Ongoing Operation`
- Stop the recording or AI request in progress. The command appears only while something is running.

### Obsidian CLI

Run `obsidian auralite:status` to print JSON with key availability (`configured`), activity (`busy`), assistant and transcription models, and per-action overrides. This works without a key and makes no OpenAI request.

## 🔧 Model updates

When you load Auralite after upgrading, it replaces retired and retiring models in your settings automatically. This includes per-action overrides. The assistant uses `gpt-6-luna` in place of the GPT-4.1 and GPT-4o models [retiring on January 14, 2027](https://developers.openai.com/api/docs/deprecations). Recordings use `gpt-transcribe` in place of `whisper-1`, `gpt-4o-transcribe` and `gpt-4o-mini-transcribe` ahead of February 26, 2027. Your templates and usage history stay in place.

## 💡 Usage Tips

- **Be Specific**: Give clear instructions like "Add a bullet list of project goals"
- **Use Context**: Reference selected text or current note content
- **Markdown Aware**: Ask for formatted content, headers, lists, and equations
- **Math Support**: Request LaTeX equations between `$$` symbols
- **Template Integration**: Set up note templates in settings for consistent formatting

## 🛠️ Development

Use Node.js 24 and the pnpm version pinned in `package.json`.

```bash
pnpm install --frozen-lockfile
pnpm run dev    # Watch the source
pnpm run lint
pnpm test
pnpm run build  # Type-check source and tests, then build main.js
```

The plugin files are `main.js`, `manifest.json` and `styles.css` at the repository root.

The docs site in `docs/` is its own Astro and Starlight project with its own lockfile. Run `pnpm install` and `pnpm run dev` inside `docs/` to work on it. Its theme in `docs/src/obsidian-guide-theme/` is synced from the obsidian.guide theme kit, so change it there rather than here. CI runs the live suite against Obsidian 1.13.4 and 1.15.1.

### Live tests

Install Obsidian with its CLI enabled. On headless Linux install Xvfb and xauth. Run these commands in the same shell to use a private profile and vault for this worktree. The tests generate audio locally and mock OpenAI HTTP responses.

```bash
pnpm run build
eval "$(pnpm exec obsidian-e2e start --print-env)"
HOME="$OBSIDIAN_E2E_OBSIDIAN_HOME" ./node_modules/.bin/vitest run --config vitest.e2e.config.mts
pnpm run stop:e2e-obsidian
```

### Releases

The [shared workflows](https://github.com/chhoumann/obsidian-plugin-workflows#per-repo-github-app-setup) prepare a release PR after CI succeeds on `master`. Install `auralite-release-bot` on this repository and configure the `RELEASE_APP_CLIENT_ID` variable and `RELEASE_APP_PRIVATE_KEY` secret. Merging the generated release PR triggers validation and publishing.

### Project Structure
```
src/
├── main.ts              # Plugin entry point
├── commands.ts          # Obsidian commands
├── ai.ts               # AI integration
├── AudioRecorder.ts    # Voice recording
├── actions/            # AI actions (create, write, edit, QuickAdd)
├── tasks/              # Background tasks
└── components/         # UI components
```

### Contributing
1. Fork the repository
2. Create a feature branch: `git checkout -b feat/new-feature`
3. Make changes and test thoroughly
4. Run `pnpm run lint`, `pnpm test` and `pnpm run build`.
5. Submit a pull request

## 📊 Requirements

- **Obsidian**: Version 1.13.4 or higher
- **OpenAI API Key**: Required for AI features
- **Microphone**: For voice input
- **Internet Connection**: For AI processing

## 📚 Documentation

Full documentation is available at [auralite.obsidian.guide](https://auralite.obsidian.guide)

## 🤝 Support

- **Issues**: [GitHub Issues](https://github.com/chhoumann/auralite/issues)
- **Twitter**: [@chrisbbh](https://twitter.com/chrisbbh)
