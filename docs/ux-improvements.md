# Interaction Improvements (Historical)

This note catalogues 50 code-reviewed UI interaction fixes made while keeping existing storage keys, data formats, sync contracts, theme colours, friends features, analytics, and the six protected commits (`90fbd5d` through `2e6f0be`) untouched.

## Search (`app-command-menu.tsx`, `exam-table.tsx`, `exam-library.tsx`)

1. Label sidebar search "Search pages and actions" and disable spellcheck and autocorrect for command queries.
2. Pressing `Escape` closes sidebar search and blurs the input so it reopens cleanly.
3. Clamp the search popup inside the viewport even when the sidebar input is wider than available space.
4. Match exam-table search terms in any word order.
5. Include exam year and completion date in logged-exam search with matching empty-state guidance.
6. Match library search terms in any word order.
7. Include provider and normalised paper names (including VCAA NHT) in library search.
8. Show **Clear filters** beside library filters whenever filters are active, even when results exist.
9. Treat an empty library subject filter as **All subjects** instead of showing an empty list.
10. Give library completion toggles paper-specific accessible names and expose pressed state.

## Subject Selection (`subject-combobox.tsx`)

11. Keep a selected subject visible even when absent from the current suggestion list.
12. Treat "All subjects" as a special option only in controls that support filtering.
13. Explain that typing a custom subject is supported when no suggestion matches.

## Assessment Breakdown (`question-results-editor.tsx`)

14. Require an item label so blank questions cannot pass native form validation.
15. Require earned and maximum mark fields instead of accepting blank numeric inputs.
16. Set the question maximum as the native `max` attribute on earned marks.

## Linking Topics (`stoplight-item-picker.tsx`)

17. Match subjects using the shared normalisation helper so aliases do not hide matching skills.
18. Mark topic-removal buttons as `type="button"` inside assessment forms.
19. Explain the three-item limit, when all available items are already linked, and where to create missing topics.

## Error Recovery (`error-boundary.tsx`)

20. Surface backup-export errors directly on the recovery screen instead of only logging to the console.
21. Offer **Try again** after an uncaught UI error without forcing a full page reload.

## Logging Past Study (`planning/PastStudyForm.tsx`)

22. Clear stale submission errors when the student edits form fields.
23. Disable saving when no subjects exist and explain how to add one.

## Mistake JSON Imports (`mistake-json-import.tsx`)

24. Add an explicit **Cancel** button and guard pasted JSON on Cancel, Escape, backdrop, and close dismissal.
25. Preserve pasted JSON and display a recoverable error if the import callback throws.
26. Reset JSON, preview, exam, and selection after a successful import.
27. Focus the JSON input when the dialog opens.
28. Expose invalid JSON state to assistive technology via `aria-invalid`.

## Calendar Imports (`calendar-chatbot-import.tsx`)

29. Guard async submission immediately against concurrent runs while preserving partial-import tracking.
30. Display a selectable prompt fallback when clipboard access fails.
31. Wrap long imported titles and preview rows cleanly on narrow screens.
32. Show the resolved subject in each previewed item.

## Chatbot Revision (`stoplight-revise.tsx`)

33. Resolve numbered ratings against the items from the last copied prompt even if group selection changed.
34. Lock group changes and prompt replacement while a reply is entered, showing the prompt's item count and how to start a new round.
35. Guard pasted rating replies against accidental close or cancel.
36. Preserve the pasted reply and show a save error if applying ratings throws.
37. Confirm the count of updated items after saving.

## Bulk AI Editing (`mistake-bulk-edit-dialog.tsx`)

38. Guard generation against concurrent runs and empty instructions.
39. Show "Preparing edit preview..." immediately and clear prior run progress.
40. Display generation and save errors inline, keep the preview on save failure, and avoid reporting failed generation as "nothing to change".
41. Rename **Back** to **Change instruction** to clarify the recovery action.

## Checklist Imports (`stoplight-import.tsx`)

42. Reset copied state and preview when the subject changes so the new subject must be reviewed.
43. Preserve reply and preview if the import callback throws.
44. Clear reply, preview, and error when confirming **Discard changes**.
45. Disable checklist review until a subject is selected.

## Study-Session Editing (`study-session-dialog.tsx`)

46. Guard unsaved session edits when dismissing or cancelling the dialog.
47. Preserve a planned block's duration when changing its start time while keeping historical timestamps independently editable.
48. Highlight the active duration preset and expose its pressed state.
49. Provide **Keep session** to cancel an armed delete without closing the editor.
50. Prevent **Continue** from ignoring unsaved edits and prompt the student to save first.

## Verification

Checked with `bun run check`, `bun run build`, `bun run build:desktop`, and diff review against the six protected commits. No new tests or dependencies were added; physical devices, live clipboard permissions, account sync, and native Tauri packaging were not exercised in this pass.
