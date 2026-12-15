# Focal macOS Widgets

Five native SwiftUI widgets for macOS 14+: **Up Next** and **ATAR** (small, medium, large), plus **Exam Countdown**, **Study Today**, and **Review Queue** (small, medium). Clicking any widget opens the corresponding screen in Focal.

## How Data Syncs to Widgets

Focal writes a compact JSON snapshot from your synced account data: classes and calendar events, tracked exams and SACs, actual study minutes (merging overlapping sessions), daily targets, due mistake cards, and an ATAR estimate paired with your active ATAR goal.

On the **ATAR** page, the **Desktop widget** card shows what was published and lets you choose the data source (latest saved scenario, live Focal estimate, or a pinned scenario), toggle displayed details, set a target, or refresh manually. Widget preferences stay local to that Mac, and clicking the ATAR widget opens this card. The widget extension never receives Supabase tokens or credentials, signing out clears the snapshot, and gallery previews use sample data.

While Focal is open and synced, snapshots update shortly after data changes and study minutes refresh every minute (WidgetKit controls exact redraw timing). While Focal is closed, widgets read the cached snapshot and still advance upcoming event transitions, review due dates, and midnight rollovers; stale snapshots prompt you to reopen Focal to sync fresh data.

## Building and Bundling

`bun run tauri build` automatically compiles and bundles both the WidgetKit extension and the Swift publisher on macOS (including CI jobs) without requiring a paid Apple Developer account, provisioning profiles, extra dependencies, or CI secrets. Windows and Linux builds are unaffected.

To build the widget binaries standalone on a Mac with Xcode installed:

```sh
bun scripts/build-macos-widget.ts
```

Outputs are written to `src-tauri/target/widget/`:

- `FocalWidget.appex` (bundled into `Focal.app/Contents/PlugIns/`)
- `focal-widget-publisher` (bundled into `Focal.app/Contents/MacOS/`)

The publisher atomically writes a private (`0600`) snapshot to `~/Library/Application Support/com.andy.focal/widgets.json` and requests a WidgetKit reload. The sandboxed extension carries a read-only entitlement exception for that file so ad-hoc signing works (switch to an App Group if distributing with a team signing identity). Neither binary stores account secrets; ad-hoc signatures do not provide Developer ID trust or notarisation.

## Installing and Troubleshooting

Copy `Focal.app` to `/Applications`, launch it, and let your account sync. Open **Edit Widgets** on macOS and search for **Focal** (the legacy preview widget kind maps to **Up Next**).

If widgets fail to appear, check plugin registration and signing:

```sh
pluginkit -m -A -D -v -i com.andy.focal.widget
codesign --verify --deep --strict --verbose=2 /Applications/Focal.app
codesign -d --entitlements :- /Applications/Focal.app/Contents/PlugIns/FocalWidget.appex
```

Verify widget rendering and click-through links on an actual macOS install separately from compilation, and test Intel builds on matching hardware when updating CI.
