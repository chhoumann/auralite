---
title: Models and usage
description: The OpenAI models Auralite uses, how retired models are replaced, per-action models, and the local token usage report.
---

Auralite uses two OpenAI models: one for the assistant and one for transcription.

## Assistant model

The assistant uses `gpt-6-luna` through the Chat Completions API.
The same model chooses the action for each request and, unless you set a per-action model, runs it.

## Transcription model

Recordings go to `gpt-transcribe`.
It's used by Transcribe and by every assistant request, since the assistant transcribes your voice first.

## Retired models are replaced for you

When Auralite loads, it checks your settings for models that OpenAI has retired or [scheduled for retirement](https://developers.openai.com/api/docs/deprecations) and replaces them.
This includes per-action models.
Your other settings and your usage history stay as they are.

| Was set to | Replaced with |
| --- | --- |
| `gpt-4.1`, `gpt-4.1-mini`, `gpt-4.1-nano`, `gpt-4o`, `gpt-4o-mini`, and their dated versions | `gpt-6-luna` |
| `o1`, `o1-mini`, `o3`, `o3-mini`, `o4-mini`, and their dated versions | `gpt-6-luna` |
| `whisper-1`, `gpt-4o-transcribe`, `gpt-4o-mini-transcribe`, and their variants | `gpt-transcribe` |

The GPT-4.1 and GPT-4o models retire on January 14, 2027.
The older transcription models retire on February 26, 2027.

Only these exact model names are replaced.
If you set a different model yourself, Auralite leaves it alone.

## Using a different model

The settings tab offers only the default models.
If `data.json` names another model, for example one you set before upgrading, the setting becomes a menu with that model and the default, so you can switch back.

The assistant needs a model that supports the Chat Completions API with structured outputs, because it uses them to choose an action.

## Models by action

When the assistant model isn't the default, or you already have per-action models, a **Models by action** group appears.
It lets the write, create note, edit, and QuickAdd actions each use their own model.
Each one defaults to **Use global model**.

Choosing the action always uses the assistant model.
Transcription always uses the transcription model.

## Token usage

With **Track token usage locally** on, Auralite records every OpenAI request in `data.json`: when it ran, which model and action it was for, how many tokens it used, and how long it took.
It keeps the latest 1,000 requests.

In **Settings → Auralite → Statistics**, select **View** to open the report.
The **Report** menu switches between these views:

| View | Shows |
| --- | --- |
| **Summary** | Totals, usage by model and by operation, and the ten latest requests |
| **Daily**, **Weekly**, **Monthly** | Token totals per period, with a chart |
| **Performance** | Request durations, overall and by model |
| **Errors** | Failed requests, counted by error type |

**Export CSV** writes the full history to a file such as `auralite-telemetry-2026-12-21T09-41-07.000Z.csv` in the root of your vault.

Costs in the report are estimates from prices built into Auralite and can differ from your OpenAI bill.
Two labels mark the rougher estimates:

- **Estimated tokens**: OpenAI didn't report usage, so Auralite counted the tokens itself. Transcriptions are always counted this way.
- **Fallback rates**: Auralite has no price for that model and used a generic rate.
