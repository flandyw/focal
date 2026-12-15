<h1 align="center">Focal</h1>

<p align="center">
  <strong>A study planner for VCE students, on the web and desktop.</strong><br>
  Plan around your timetable, sit timed papers and turn lost marks into revision.
</p>

<p align="center">
  <a href="https://github.com/flandyw/focal/releases/latest"><strong>Download for desktop</strong></a>
  &nbsp; · &nbsp;
  <a href="docs/study.md">Study guide</a>
  &nbsp; · &nbsp;
  <a href="#run-locally">Run locally</a>
  &nbsp; · &nbsp;
  <a href="docs/README.md">All docs</a>
</p>

<p align="center">
  <img src="docs/screenshots/desktop-today.webp" width="73%" alt="Today on desktop with a study plan, daily goal, recent papers and upcoming assessments">
  <img src="docs/screenshots/mobile-subjects.webp" width="23.3%" alt="Subjects on mobile with practice marks, study time and skills to revisit">
</p>

## From your next SAC to your next study session

| In Focal        | What you can do                                                                                                        |
| --------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Calendar**    | Add your classes, SACs and exams. Auto-plan fits the next two weeks of revision into your free periods and study days. |
| **Study timer** | Start a block straight from your calendar. Pauses don’t count, and you can keep going past your goal.                  |
| **Practice**    | Sit a timed paper, then enter marks question by question or paste them from a spreadsheet.                             |
| **Mistakes**    | Turn a dropped mark into a revision card. Record what went wrong and how you’ll fix it next time.                      |
| **Progress**    | Review the week by subject. See which topics improved, which mistakes keep coming up and what you missed.              |

**You can study without an account.** Focal saves your work locally and lets you export a backup. Sign in to sync across devices and pick up a session you started in Folio.

[Study with friends](docs/friend-study-sessions.md) · [Set up phone reminders](docs/notifications.md) · [Configure AI chat](docs/ai-chat.md)

## Run locally

Install Git, [Node.js](.node-version) and [Bun](https://bun.sh/), then run these commands from a terminal.

```sh
git clone https://github.com/flandyw/focal.git
cd focal
bun install
bun run dev
```

Open [localhost:5173](http://localhost:5173). To try account sync, copy [`.env.example`](.env.example) to `.env.local` and add your Supabase URL and publishable key.

<details>
<summary><strong>Desktop development and deployment</strong></summary>

Web and desktop share one React frontend. Follow the [development guide](docs/development.md) to install the native prerequisites, then run `bun run tauri dev` to launch the desktop app.

- [Deploy the web app, configure Supabase and publish desktop releases](docs/deployment.md)
- [Explore the sync protocol](docs/sync-protocol.md)
- [Connect an MCP client](docs/mcp.md)
- [Configure optional PostHog analytics](docs/posthog.md)

</details>

## Contributing

Pull requests are welcome. Before opening one, run the checks and both frontend builds.

```sh
bun run check
bun run test
bun run build
bun run build:desktop
```

Keep the historical `examtrack` storage keys and sync identifiers intact. [Existing student data](docs/examtrack-merge.md) and Folio depend on them.

<p align="center">
  <a href="https://github.com/flandyw/focal/releases/latest"><img src="https://img.shields.io/github/v/release/flandyw/focal?color=284bc2" alt="Latest release"></a>
  <a href="https://github.com/flandyw/focal/actions/workflows/check.yml"><img src="https://github.com/flandyw/focal/actions/workflows/check.yml/badge.svg" alt="Project checks"></a>
</p>
