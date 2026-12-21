---
title: Commands and CLI
description: Auralite's commands, their IDs for hotkeys and automation, the push-to-talk ribbon icon, and the obsidian auralite:status CLI.
---

Auralite adds three commands to the palette, a push-to-talk icon to the ribbon, and one command to the Obsidian CLI.

## Commands

| Command | In the palette | Command ID |
| --- | --- | --- |
| Transcribe | **Auralite: Transcribe**, then **Auralite: Stop Transcription** while recording | `auralite:auralite-transcribe` |
| Toggle AI Assistant Listening | **Auralite: Start Assistant**, then **Auralite: Stop Assistant** while listening | `auralite:toggle-ai-assistant-listening` |
| Cancel Ongoing Operation | **Auralite: Cancel Ongoing Operation** | `auralite:cancel-ongoing-operation` |

Each command's name changes with what it will do next, so the palette always shows the right verb.

Auralite runs one recording or request at a time:

- While the assistant is busy, Transcribe is hidden, and the other way around.
- **Cancel Ongoing Operation** appears only while something is running. It stops the recording or request right away and closes an open edit review without changes.

None of the commands has a default hotkey.
Assign them in **Settings → Hotkeys** by searching for "Auralite".

## Push to talk

Auralite adds a microphone icon labelled **Push to talk** to the left ribbon.
Hold it down with the primary mouse button to talk to the assistant, and let go to send.
Moving the pointer off the icon also ends the recording.

## Obsidian CLI

With the [Obsidian CLI](https://help.obsidian.md/cli) enabled, Auralite adds one command:

```sh
obsidian auralite:status
```

It prints the current state as JSON and makes no request to OpenAI, so it's safe to run without a key:

```json
{
  "configured": true,
  "busy": false,
  "model": "gpt-6-luna",
  "transcriptionModel": "gpt-transcribe",
  "actionModels": {}
}
```

| Field | Meaning |
| --- | --- |
| `configured` | `true` when a non-empty API key is linked |
| `busy` | `true` while a recording or request is running |
| `model` | The assistant model |
| `transcriptionModel` | The transcription model |
| `actionModels` | Per-action models, keyed by action ID such as `edit` or `write` |

The output is printed on one line. It's shown formatted here.
