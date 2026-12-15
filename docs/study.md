# Planning and Tracking Study

This guide covers Focal's core study workflows across the shared web and desktop app.

## Study Plans and the Timer

Create study plans from **Calendar** or **Study timer** with a subject, notes, linked topics, and up to 100 non-overlapping blocks (each up to 24 hours). The timer groups plans into all, today, overdue, and upcoming, with search, editing, duplicating, deleting, and quick rescheduling. Folio supports the same fields and actions in its Study screen and sessions panel, and its editor timer can start shared plans.

Starting a session from a calendar block runs that exact session ID rather than creating a duplicate copy. Real measured work intervals replace the scheduled blocks, while the original schedule remains in metadata as a duration goal. Paused time is never counted, and passing your goal duration does not stop the timer automatically. Focal can also pick up or finish sessions started in Folio.

Everything works locally when signed out. When signed in, session commands are written to an IndexedDB outbox before hitting the network, so queued changes appear immediately. The last canonical session list for the account is cached in IndexedDB for offline launches. Pending starts, pauses, and resumes stay ordered, and edits based on a stale revision are rejected instead of overwriting newer work (Folio keeps a refused draft so you can review and save again).

## Practice Paper Generator

On **Practice**, select **Generate practice paper**, choose a subject, Exam or SAC, a paper label, and writing time (plus an area of study for SACs). Copy the generated prompt into a chatbot that can compile XeLaTeX. The prompt bundles a VCAA-style template, links to official exams, specifications, and examiner reports, and your current weak areas.

After finishing the paper, upload your work in the same chat and paste the marking JSON back into Focal to save the attempt, per-question marks, and mistakes. AI marking is unofficial, so verify rubrics and feedback against VCAA examiner reports.

## Faster Marking and Mistake Cards

Both exam entry and timed-paper marking accept pasted spreadsheet tables (TSV or CSV) in the question breakdown:

- Full format: `item, earned, out of, topic, feedback` (`topic` and `feedback` are optional)
- Minimal format: `earned, out of`

Focal previews the row count and total before adding rows. Use `Enter` and `Shift+Enter` to move between earned-mark fields, and select **Use as overall mark** to copy the breakdown total into the attempt result.

**Use previous layout** copies question labels, maximum marks, and topic links from your most recently logged copy of the same subject, provider, year, and paper, leaving earned marks empty. Layouts come from your own logged papers rather than an official question-mark dataset. After saving, any question where you lost marks (and do not already have a mistake card) can be converted into an editable revision card by adding what went wrong and how to fix it.

## Adaptive Planning and Calendar Exports

**Auto-plan** on **Calendar** (also available as **Plan this week** on a Skills subject, or via the `plan_revision` MCP tool) schedules the next 14 days:

- Adds three prep sessions before each upcoming SAC, assessed calendar event, or tracked VCAA exam, focusing on that subject's red skills.
- Places red, amber, and due-for-recheck skills (prioritising the strongest weakness signals) before that subject's next assessment.
- Computes each day's available minutes from your daily study target on study days plus any Free, Study, or Spare periods in your school timetable, minus tasks, sessions, SACs, and events already scheduled that day.
- Assigns tasks to the lightest day with room while spreading the same subject across separate days.

Re-running Auto-plan moves unstarted planner tasks (including overdue ones) to match the updated schedule, archives tasks whose skill turned green or whose assessment has passed, and flags items that do not fit.

You can also preview upcoming plan items, export them as a standard `.ics` calendar file, and save **routines** that jump to a preset view, subject, and comparison year from the command menu or at app launch. School holidays appear as highlighted date ranges in Calendar and Today.

## Skills, Command Terms, and ATAR Scenarios

- **Skills:** Rate curriculum topics as red, amber, or green, and edit, archive, or restore items directly on the Skills page.
- **VCE command terms:** Use the built-in command terms guide and drill to practise how VCAA verbs (such as analyse, evaluate, and justify) map to expected responses.
- **Completed subjects and ATAR:** Completed subjects show year-by-year results with completion-year VTAC scaling and SAC results. The ATAR calculator supports score sliders, live VTAC charts, target scenarios, and mock study-score estimates derived from SAC marks or school-result rank percentiles.

## Weekly Review

**Progress** opens with a Monday to Sunday review, defaulting to the last full week. It combines calendar records, study sessions, exam results, and mistake reviews to show completed work, recurring mistake patterns, improved topics (with evidence counts), and subjects with no completed work. Historical desktop-only SQLite sessions still appear in the analytics charts below.

**Plan from this review** proposes follow-up tasks whose title, date, and duration you can edit before adding them to Calendar. Running it again skips tasks already created from that review. Because weekly totals read live records, moving or deleting an old plan updates that week's review.

## Backups and Recovery

**Settings -> Backup and recovery** stores recently deleted items and dated snapshots in a separate account-scoped IndexedDB database on the current device. Focal automatically saves the first backup of each active day (up to 14 backups) and retains up to 100 deletion groups for 30 days. **Back up now** captures a snapshot on demand. Local deletions are recorded before committing, and synced deletions are captured when the device receives them.

Restore previews show what will return before anything changes:

- **Default restore:** brings back missing records without overwriting current edits.
- **Full replace (dated backups):** replaces app data and preferences completely, showing before-and-after counts.

Both modes save a safety backup first. Exams, mistakes, SACs, events, tasks, skills, goals, and ATAR estimates keep their original IDs. Existing study sessions remain untouched, while missing sessions return as regular sessions with new IDs (cancelled sessions cannot be reopened). Live timers are never restarted from a backup, and open intervals are frozen at capture time.

Exported dated backups bundle app data and saved study sessions. Importing one adds it to **Dated backups** for preview; importing an older app-data JSON file offers a full replacement after saving a safety copy. Because recovery history stays local to each device, export a backup periodically if you want an off-device copy. Remote changes made while a device was closed can only be recovered if an earlier backup captured them.

## Manual Verification Checklist

When changing study plans or timer sync, verify the following end to end:

1. Create a multi-block plan, then edit, duplicate, and reschedule it.
2. Start it from both Calendar and Study timer, pause, resume, reload the page, and finish.
3. Confirm the session ID, subject, notes, topics, and original schedule stay intact and only measured active time is recorded.
4. Repeat both signed out and signed in offline, reconnect both clients, and confirm one shared session exists.
5. Edit the same plan on a second device while the editor is open and verify the stale save is rejected.
6. Check the timer and session editor at phone width.
