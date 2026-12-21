---
title: Get started
description: Install Auralite, add your OpenAI API key, and make your first transcript.
---

Auralite isn't in the Obsidian community plugin directory yet.
Install it with BRAT, which also keeps it up to date, or copy the release files into your vault yourself.

## Install

### Install with BRAT

1. In Obsidian, open **Settings → Community plugins**, then search for and install [BRAT](https://tfthacker.com/brat-quick-guide).
2. Open the command palette and run **BRAT: Add a beta plugin for testing**.
3. Enter `chhoumann/auralite` and select **Add Plugin**.
4. In **Settings → Community plugins**, turn on **Auralite**.

BRAT can update Auralite when Obsidian starts.
To update right away, run **BRAT: Check for updates to all beta plugins and UPDATE**.

### Install manually

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/chhoumann/auralite/releases/latest).
2. Create the folder `.obsidian/plugins/auralite/` inside your vault and put the three files in it.
3. In **Settings → Community plugins**, refresh the list and turn on **Auralite**.

To update a manual install, replace the three files and then turn Auralite off and on again, or restart Obsidian.

## Add your OpenAI API key

Auralite keeps your key in Obsidian's secret storage, not in the plugin's settings file.

1. Create a key on the [OpenAI API keys page](https://platform.openai.com/api-keys).
2. Open **Settings → Auralite**.
3. Next to **OpenAI API key**, select **Link**.
4. Choose an existing secret, or select **Add secret** and paste the key. Save your choice.

If you used an older version that stored the key in `data.json`, Auralite moves it into secret storage the next time it loads.
See [How your key is stored](/privacy/#how-your-key-is-stored) for the details.

## Try it

1. Open any note and place your cursor where the text should go.
2. Open the command palette and run **Auralite: Transcribe**.
   A bar with a live waveform appears at the bottom of the window.
3. Say a sentence or two.
4. Run the command again. It's now called **Auralite: Stop Transcription**.

After a moment the transcript appears at your cursor.

Next, try the assistant.
Run **Auralite: Start Assistant**, say "write three ideas for a weekend project", and run **Auralite: Stop Assistant**.
[Use the assistant](/assistant/) explains what it can do.

:::tip[Assign hotkeys]
Auralite has no default hotkeys.
In **Settings → Hotkeys**, search for "Auralite" to give Transcribe and the assistant their own shortcuts, for example <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>T</kbd>.
:::

## Check your setup

If you use the [Obsidian CLI](https://help.obsidian.md/cli), this prints whether a key is configured and which models are in use.
It makes no request to OpenAI.

```sh
obsidian auralite:status
```

See [Commands and CLI](/commands/#obsidian-cli) for the fields it returns.
