---
title: Settings
description: Every option in Settings → Auralite, with its default and what it changes.
---

Open **Settings → Auralite**.
Settings are saved in `.obsidian/plugins/auralite/data.json` in your vault, except the API key, which stays in Obsidian's secret storage.

## OpenAI

| Setting | Default | What it does |
| --- | --- | --- |
| **OpenAI API key** | None | The secret Auralite sends to OpenAI. Select **Link** to choose or add one. |
| **Assistant model** | `gpt-6-luna` | The model for every assistant request. |
| **Transcription model** | `gpt-transcribe` | The model that turns recordings into text. |

When a model is set to its default, the setting shows the name without a menu.
[Models and usage](/models-and-usage/) explains when a menu appears and how per-action models work.

## Recording

| Setting | Default | What it does |
| --- | --- | --- |
| **Stop after silence** | Off | Ends a recording after a stretch of silence. |
| **Silence duration (seconds)** | 2 | How long the silence lasts before recording stops, from 0.5 to 10 seconds. Only active with **Stop after silence** on. |
| **Save audio recordings** | Off | Keeps each Transcribe recording as a vault attachment and embeds it after the transcript. |

See [Stop after silence](/transcribe/#stop-after-silence) and [Keep the recording](/transcribe/#keep-the-recording).

## Notes

| Setting | Default | What it does |
| --- | --- | --- |
| **Default note template** | Empty | Path to a note that new notes from the assistant start from, like `Templates/Auralite note.md`. |

See [Use a template](/create-notes/#use-a-template).

## Token usage

| Setting | Default | What it does |
| --- | --- | --- |
| **Track token usage locally** | On | Records the tokens and estimated cost of each request in `data.json`. Nothing is sent anywhere. |
| **Statistics** | | **View** opens the usage report. **Clear data** deletes the history after you confirm. |
| **Debug logging** | Off | Also records the full request and response text. Turns itself off when Obsidian restarts. |

See [Token usage](/models-and-usage/#token-usage).
