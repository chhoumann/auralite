---
title: Transcribe
description: Record your voice and insert the transcript at the cursor, with optional silence detection and saved recordings.
---

Transcribe records your voice, sends the audio to OpenAI, and inserts the transcript at your cursor.
The text arrives as OpenAI returns it, with punctuation and without timestamps or speaker labels.

## Record a transcript

1. Open a note in your vault and place the cursor where the text should go.
2. Run **Auralite: Transcribe** from the command palette, or press its hotkey.
3. Speak. The bar at the bottom of the window shows a live waveform while Auralite listens.
4. Run the command again to stop. While recording it's called **Auralite: Stop Transcription**.

The bar then shows **Finished recording**, **Transcribing...**, and finally **Added to editor**.
It disappears a few seconds later.

The transcript goes where your cursor is when you stop recording, so you can move around the note while you talk.
Switching to another note before you stop puts the text in that note instead.

:::note
Transcribe works only in notes inside your vault.
If the active file is outside the vault, Auralite shows "Open a note in the vault to use Auralite" and doesn't record.
:::

## Stop after silence

Auralite can stop recording for you when you stop talking.

1. Open **Settings → Auralite**.
2. Turn on **Stop after silence**.
3. Set **Silence duration (seconds)**. The default is 2 seconds, and the slider goes from 0.5 to 10.

Silence counts from the moment the microphone level drops below 1% of its range.
Speaking again resets the timer.
The setting applies to the assistant and to push to talk as well.

A long pause while you think will end the recording, so a duration of 3 to 4 seconds suits slower dictation.
In a noisy room the level may never drop far enough; stop the recording yourself there.

## Keep the recording

Turn on **Save audio recordings** in **Settings → Auralite** to keep each recording in your vault.

Auralite saves the file before it sends the audio to OpenAI, then embeds it on its own line after the transcript:

```md
We agreed to ship the beta on Friday and collect feedback over the weekend.

![[Auralite recording 2026-12-21 09-41-07.webm]]
```

- The file is named after the date and time you stopped recording.
- It goes wherever Obsidian puts new attachments. Change that in **Settings → Files and links → Default location for new attachments**.
- The embed follows your link format setting, so it's a Markdown link if you turned off wikilinks.
- The extension is whatever your system's recorder produces, usually `webm`.

If the transcription fails, the recording is still in your vault.
Only the embed is missing from the note.

This setting affects Transcribe only. The assistant never saves recordings.

## Formatted transcripts

Transcribe inserts the raw transcript.
To get a tidied version instead, use the assistant and ask for it:

> Transcribe this and format it as a list: milk, eggs, the good bread, and coffee filters.

The assistant's transcribe action rewrites what you said into readable Markdown, drops the "transcribe this" part, and streams the result in at your cursor.
See [Use the assistant](/assistant/).

## Limits

OpenAI accepts audio files up to [25 MB](https://developers.openai.com/api/docs/guides/speech-to-text).
Very long recordings can go over that limit and fail with an error.
Split long dictation into several recordings.

Transcription uses the model in **Settings → Auralite → Transcription model**, `gpt-transcribe` by default.
See [Models and usage](/models-and-usage/#transcription-model).
