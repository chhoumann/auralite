---
title: Edit notes
description: Ask for a change to the open note, review the side-by-side diff, then accept or reject it.
---

The edit action changes the note you have open.
Nothing is written until you approve the change in a review tab.

## Make an edit

1. Open the note you want to change.
2. Start the assistant and describe the change:
   - "Add a section about cats at the end."
   - "Rewrite the second paragraph to be more concise."
   - "Add `status: done` to the properties."
3. Stop the recording.

The model receives the whole note and your instructions.
It's told to change only what you asked for and keep the rest of the note, including its formatting, exactly as it was.
It can edit properties in the frontmatter too.

## Review the change

A **Review File Changes** tab opens with the original on the left and the proposed version on the right.
Changed lines are highlighted, and both sides scroll together.

- Select the eye icon to compare the rendered notes instead of the Markdown source. Select it again to go back.
- **Accept Changes** writes the new version to the note.
- **Reject Changes** discards it.

Closing the tab counts as rejecting.
So does **Auralite: Cancel Ongoing Operation**.

## Editing while you review

You can keep working on the note while the review tab is open.
When you accept, Auralite merges the proposed change with the edits you made in the meantime.

If you changed the same lines the assistant did, Auralite can't merge the two and leaves the note unchanged.
Make the request again on the current version.

Line endings and the note's final newline are kept as they were.
