---
title: Write at the cursor
description: Ask the assistant for text and it streams Markdown into the open note at your cursor.
---

The write action generates text and types it into the open note at your cursor.
It's the action the assistant picks for requests like "write", "draft", "list", or "continue".

## Write something

1. Put your cursor where the text should start.
2. Run **Auralite: Start Assistant** or hold the push-to-talk icon.
3. Ask for what you want, then stop the recording.

The text streams in line by line as the model produces it.
It's inserted at the cursor and doesn't replace anything, even if you have text selected.

## Requests that work well

- "Write three discussion questions about this note."
- "Continue this paragraph in the same tone."
- "Draft an agenda for a one-hour planning meeting with time slots."
- "Explain gradient descent with the update rule as a formula."

When your request mentions the note, the line, or the selection, the model gets that text as context.
Without such a hint it writes from your words alone.

## Formatting

The write action is told to answer in Obsidian-flavoured Markdown:

- Links to other notes use `[[wikilinks]]`, with aliases as `[[Note|alias]]`.
- Inline math uses single dollar signs, like `$\eta$`.
- Block equations go on their own lines between `$$` delimiters.

```md
The update rule for a weight is

$$
w_{ij} \leftarrow w_{ij} - \eta \frac{\partial L}{\partial w_{ij}}
$$

where $\eta$ is the [[Learning rate|learning rate]].
```

## Stop it early

Run **Auralite: Cancel Ongoing Operation** to stop the stream.
Text that already arrived stays in the note, and you can undo it with <kbd>Ctrl</kbd> <kbd>Z</kbd> (<kbd>⌘</kbd> <kbd>Z</kbd> on macOS).
