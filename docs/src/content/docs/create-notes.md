---
title: Create notes
description: Create and open a new note by voice, optionally from a template with title, date, and content placeholders.
---

The create note action writes a new note from your request and opens it.

## Create a note

Ask the assistant for a note and describe what goes in it:

> Create a note called Spaced repetition with a short summary and three sources to read.

Auralite creates the note in the root of your vault, adds `.md` to the name, and opens it in a new tab.

If a note with that name already exists, the request fails and the existing note is left alone.

## Choose where it opens

Say how you want the note opened and the model passes it on:

| Say | Result |
| --- | --- |
| "open it in a new tab" | New tab (the default) |
| "open it in a split" | Split next to the current note |
| "split it below" | Horizontal split |
| "open it in a new window" | Separate window |
| "open it in reading view" | Reading view instead of editing view |
| "don't switch to it" | Opens without taking focus |

## Use a template

Set **Default note template** in **Settings → Auralite** to the path of a note, such as `Templates/Auralite note.md`.
Every note the assistant creates then starts from that template.

Three placeholders are filled in:

| Placeholder | Replaced with |
| --- | --- |
| `{{title}}` | The new note's name, without `.md` |
| `{{date}}` | The creation time in ISO 8601 format and UTC, like `2026-12-21T09:41:07.000Z` |
| `{{content}}` | The text the model wrote |

```md title="Templates/Auralite note.md"
---
created: {{date}}
tags: [inbox]
---

# {{title}}

{{content}}
```

The model sees the template and writes only the part that replaces `{{content}}`, so headings and properties in your template aren't repeated.

Any other `{{...}}` text is left exactly as it is.
That keeps placeholders for other plugins, such as Templater, intact for them to process.

If the template path doesn't point to a note, Auralite creates the note without a template.
