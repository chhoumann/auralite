---
title: Troubleshooting
description: What Auralite's notices and status messages mean, and how to fix the common problems.
---

## Notices

| Message | What to do |
| --- | --- |
| Set an OpenAI API key in Auralite settings | Link a key in **Settings → Auralite → OpenAI API key**. See [Add your OpenAI API key](/get-started/#add-your-openai-api-key). |
| Open a note in the vault to use Auralite | The active file is outside your vault. Switch to a note inside it. |
| Auralite could not record audio. Check microphone permissions. | Allow Obsidian to use the microphone. On macOS that's **System Settings → Privacy & Security → Microphone**. |
| Auralite couldn't move your API key to secret storage. It remains in data.json. Reload to retry. | Restart Obsidian. See [How your key is stored](/privacy/#how-your-key-is-stored). |

## Status messages

| In the bar | What happened |
| --- | --- |
| **Error transcribing** | The Transcribe recording couldn't be turned into text. |
| **Assistant failed** | Transcription, choosing an action, or the action itself failed. |

To see the cause, open the developer console with <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>I</kbd> (<kbd>⌘</kbd> <kbd>⌥</kbd> <kbd>I</kbd> on macOS) and look for the latest error.
Common ones:

| Console error contains | Cause |
| --- | --- |
| `HTTP 401) Check your API key` | The key is wrong, revoked, or from a project without access. |
| `HTTP 429` | You hit a rate limit or your OpenAI account is out of credit. |
| `OpenAI truncated the response` | The answer hit the model's length limit. Ask for less at once. |
| `OpenAI refused the request` | The model declined. Rephrase the request. |

## Common problems

### The QuickAdd action never runs

Auralite registers the QuickAdd action only if QuickAdd is enabled when Auralite loads.
Turn Auralite off and on in **Settings → Community plugins**, then try again.

### An accepted edit didn't change the note

You edited the same lines while the review tab was open, so the two versions couldn't be merged.
The note was left as you had it. Make the request again.

### Recording stops too soon, or never

With **Stop after silence** on, a pause longer than the silence duration ends the recording.
Raise **Silence duration (seconds)**, or turn the setting off and stop recordings yourself.
In a loud room the microphone may never register silence.

### A command is missing from the palette

Auralite runs one thing at a time.
Transcribe is hidden while the assistant is busy and the reverse, and **Cancel Ongoing Operation** only shows while something is running.

## Get help

Search or open an issue on [GitHub](https://github.com/chhoumann/auralite/issues).
Include the output of `obsidian auralite:status` if you can. It contains no key.
