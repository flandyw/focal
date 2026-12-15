# Focal Documentation

Start with the [main README](../README.md) for a quick overview and initial local setup. Use the guides below for detailed workflows, architecture, and operations.

## User Guides

- [Planning and tracking study](study.md): practice paper prompts, study plans, timers, marking, adaptive planning, saved routines, weekly review, and backups.
- [Studying with friends](friend-study-sessions.md): open desks, shared focus rounds, scheduled group sessions, and privacy controls.
- [Mobile installation and notifications](notifications.md): installing the web app on phones, reminder preferences, desktop alerts, and Web Push setup.

## Development and Operations

- [Development](development.md): prerequisites, Vite+ and Bun scripts, repository layout, and verification rules.
- [Deployment](deployment.md): Supabase setup, web hosting on Vercel or Bun, legal pages, PDF relay, and desktop releases.
- [PostHog analytics](posthog.md): optional product analytics configuration, measured events, and privacy defaults.

## Integrations and Architecture

- [AI chat](ai-chat.md): Vercel AI Gateway backend, Supabase Vault key storage, current UI status, and desktop sidecar distinction.
- [MCP server](mcp.md): connecting MCP clients, configuration, VPS hosting, topic analytics, and tool coverage.
- [Sync protocol](sync-protocol.md): canonical study sessions, offline timing, cursor feed, local IndexedDB outbox, and fragment cleanup.
- [Desktop scrolling](desktop-scrolling.md): fixed-viewport shell, `overscroll-behavior: none`, per-page scroll regions, and macOS checks.
- [Legacy ExamTrack merge](examtrack-merge.md): historical background on merging ExamTrack into Focal and preserving student data.

## Design and History

- [Interface design](web-DESIGN.md), [typography](TYPOGRAPHY.md), and [product context](web-PRODUCT.md): shared UI tokens, fonts, and accessibility standards.
- [App audit](app-audit.md): historical snapshot of the 22 October 2026 code audit and fixes.
- [Interaction improvements](ux-improvements.md): historical list of 50 UI interaction fixes across search, editors, and imports.
- [Mobile improvements](mobile-improvements.md): summary of mobile performance, notification, keyboard, touch, and layout work.
