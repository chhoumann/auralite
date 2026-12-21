---
title: Run QuickAdd choices
description: Trigger QuickAdd captures, templates, and macros by voice, with their variables filled in from what you said.
---

If you use [QuickAdd](https://quickadd.obsidian.guide/), the assistant can run your choices for you.
Say "add buy oat milk to my shopping list" and Auralite runs your shopping list capture with "buy oat milk" as its value.

## Requirements

QuickAdd must be installed and enabled.
Auralite looks for it when Auralite loads, so if you enable QuickAdd later, turn Auralite off and on again in **Settings → Community plugins**.

## Which choices it can run

The assistant can run every Capture, Template, and Macro choice, including choices inside Multi folders.
Choices in a folder are listed by their full path, like `Journal > Gratitude`.

The list of choice names goes to the model with every assistant request, so it can tell when a request matches one.
Naming a choice outright, as in "run my Gratitude capture", makes the match certain.

## How values are filled in

When a choice uses `{{VALUE}}` or a named value like `{{VALUE:project}}`, Auralite asks the model to fill each one from your request.
It looks for them in these parts of the choice:

- the capture format,
- the file to capture to,
- the "insert after" line,
- the template for a file that doesn't exist yet,
- the file name format,
- the template path.

For example, this capture format has two values:

```md
- [ ] {{VALUE:task}} #{{VALUE:project}}
```

Saying "add renew the passport to my tasks for the travel project" fills `task` with "renew the passport" and `project` with "travel".

Other placeholders, such as `{{DATE}}`, work as they always do in QuickAdd.
Anything QuickAdd still needs, it asks for in its usual prompt.

## Good to know

- Auralite runs the chosen choice by name. If two choices share a name in different folders, give them unique names.
- Auralite remembers which values a choice needs the first time it runs it. After you add a `{{VALUE:...}}` to a choice, restart Obsidian so Auralite sees it.
