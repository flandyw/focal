# Desktop Scrolling

The Tauri desktop entry sets `html[data-desktop]` so the document, body, and app root lock to the window height instead of scrolling as a page. The flex shell allocates the remaining height to `#main-content`, the sidebar scrolls independently, shared page headers and Calendar's month header stick inside the main pane, and any full-height split view passes height directly to its inner scroll list.

## Overscroll Behaviour

Every descendant on desktop (including portaled dialogs, sheets, popovers, menus, command palettes, textareas, and wide tables) sets `overscroll-behavior: none`. Unlike `contain`, `none` prevents both local rubber-band bounce and scroll chaining to parent containers. Wheel, touch, and keyboard events are never intercepted, preserving native trackpad momentum, keyboard scrolling, focus scrolling, anchor links, and `scrollIntoView`.

Route scroll restoration and re-tapping an active mobile tab target `#main-content` on desktop, while browser and embedded views retain standard window scrolling. Modern WKWebView supports CSS `overscroll-behavior` without native overrides or extra packages (see [WebKit's Safari 16 release notes](https://webkit.org/blog/13152/webkit-features-in-safari-16-0/)). Tauri's `preventOverflow` window option affects window placement, not scroll bounce.

## Scroll Regions by Page

| Pages | Scroll Owner and Nested Regions |
| --- | --- |
| Today, Subjects | Main pane with sticky page header |
| Calendar | Main pane with sticky month header; split day panel scrolls independently |
| Timetable | Main pane; wide timetable retains horizontal scroll |
| Practice, Papers | Main pane; tables, paper details, and editors scroll independently |
| Mistakes | Main pane; review history, import previews, bulk editors, and dialogs scroll independently |
| Study timer | Main pane; workspace and marking dialogs scroll independently |
| Progress | Main pane; analytics tables and charts retain horizontal scroll |
| ATAR, Benchmarks, Predictor | Main pane with sticky headers and tables |
| Friends | Main pane; member pickers and detail sheets scroll independently |
| Settings | Main pane; previews and dialogs scroll independently |
| Onboarding | Height-bounded dialog; root stays locked behind it |

## Manual macOS Verification

Linux builds cannot exercise WKWebView or macOS trackpad inertia. On a Mac, run `bun run tauri dev` and test at both minimum and maximised window sizes in light and dark themes:

1. Open scrollable pages and fling vertically and horizontally past both edges. The window background should stay fixed with no rubber-band gap while the sidebar and header remain pinned.
2. Scroll the sidebar, modals, popovers, wide tables, and Calendar's split day panel past their edges; confirm no bounce or scroll chaining into the main pane.
3. Use the skip link to jump to `#main-content`, then test arrow keys, Space, Page Up/Down, Home/End, and Tabbing into lower dialog fields. Navigate away and back to confirm scroll restoration.
4. Reopen onboarding from Settings in a short window and verify all buttons remain reachable.
5. Run `bun run dev` in a browser to confirm standard window scrolling, mobile tabs, and embedded exam views remain unaffected.
