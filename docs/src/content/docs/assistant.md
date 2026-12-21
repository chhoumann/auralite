---
title: Use the assistant
description: Speak a request and Auralite picks one action to carry it out, with only the note context it needs.
---

The assistant turns one spoken request into one action.
You say what you want, Auralite works out which action fits and which parts of your note it needs, and then does it.

## Start and stop

There are two ways to talk to the assistant.

**With the command.**
Run **Auralite: Start Assistant**, say your request, then run **Auralite: Stop Assistant**.
Both are the same command, **Toggle AI Assistant Listening**, so one hotkey starts and stops it.

**With push to talk.**
Press and hold the microphone icon in the left ribbon, speak, and let go.
Moving the pointer off the icon also stops the recording.

Either way, the bar at the bottom of the window follows along:

| Status | Meaning |
| --- | --- |
| **Transcribing...** | The recording is on its way to OpenAI. |
| **Transcription: "..."** | The start of what Auralite heard. |
| **Assistant is thinking...** | The model is choosing an action. |
| **Planning action: write** | The chosen action and the note context it asked for. |
| **Executing action: write** | The action is running. |
| **Completed action: write** | Done. The bar closes a few seconds later. |

## What it can do

| Action | Say something like | Details |
| --- | --- | --- |
| Write | "Write a short intro for this note" | [Write at the cursor](/write/) |
| Create note | "Create a note about the Feynman technique and open it in a split" | [Create notes](/create-notes/) |
| Edit | "Turn the second paragraph into a bulleted list" | [Edit notes](/edit-notes/) |
| Transcribe | "Transcribe this as a numbered list: ..." | [Formatted transcripts](/transcribe/#formatted-transcripts) |
| QuickAdd | "Add call the dentist to my inbox" | [Run QuickAdd choices](/quickadd/) |
| Nothing | "Never mind, don't do anything" | Ends the request without changes. |

The QuickAdd action exists only if the QuickAdd plugin was enabled when Auralite loaded.

Each recording runs exactly one action.
To create a note and then edit another one, make two requests.

## What the assistant sees

Auralite captures the state of your editor when you stop talking: the open note, the line your cursor is on, and any selected text.

The model then decides which of these the action needs and receives only those:

- **The current file**: the note's name, path, and full content.
- **The current line**: the text of the line your cursor is on.
- **The current selection**: whatever you have highlighted.

The edit action always reads the whole note, because it rewrites it.
[Privacy and your data](/privacy/) lists everything that's sent.

## Tips

- **Say which text you mean.** "Summarize the selection" or "using this note, write a conclusion" makes the model pick the right context.
- **Ask for Markdown.** Headings, lists, tables, `[[wikilinks]]`, and LaTeX math between `$$` all work.
- **Call off a request out loud.** If you change your mind halfway, finish with "actually, never mind, don't do anything".
- **Cancel from the palette.** **Auralite: Cancel Ongoing Operation** stops a request at any point, including during an edit review.
