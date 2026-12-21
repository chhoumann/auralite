---
title: Privacy and your data
description: What Auralite sends to OpenAI, what stays on your device, and how your API key is stored.
---

Auralite talks to one service: the OpenAI API at `api.openai.com`, using your key.
There is no Auralite server, account, or analytics.

## What is sent to OpenAI

| When | What is sent |
| --- | --- |
| Every recording | The audio, for transcription. |
| Every assistant request | The transcript, the list of actions, and the names of your QuickAdd choices if QuickAdd is enabled. |
| The chosen action runs | Your request plus the note context the model asked for: the current note's name, path, and content, the current line, or the selection. |
| Edit | The full content of the open note. |
| Create note | The content of your default note template, if you set one. |
| QuickAdd | Your choice names and the formats of the choice it picked. |

OpenAI's own [data controls](https://platform.openai.com/docs/guides/your-data) decide how long it keeps API data.

## What stays on your device

- **Settings and usage history** live in `.obsidian/plugins/auralite/data.json` in your vault.
- **Saved recordings** are ordinary attachments in your vault.
- **Debug logging** records the full request and response text in the usage history while it's on, and that history is saved to `data.json`. Turn it off when you're done and select **Clear data** to remove what it recorded.

## How your key is stored

Auralite stores a reference to a secret in Obsidian's secret storage.
The key itself never goes into `data.json`.

Versions before secret storage kept the key in `data.json`.
On the first load after upgrading, Auralite copies that key into secret storage as `auralite-openai-api-key`, reads it back to check the copy, and only then deletes it from `data.json`.
If a different secret already uses that name, it picks a numbered one like `auralite-openai-api-key-2` instead of overwriting it.

If secret storage isn't available, Auralite shows "Auralite couldn't move your API key to secret storage. It remains in data.json. Reload to retry." and tries again the next time it loads.
