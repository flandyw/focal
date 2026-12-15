# Interface Design

Focal shares a single React interface across web and desktop. Theme tokens, light and dark palettes, typography, and surface styles are defined in `src/index.css`, and students can customise appearance in Settings. Reuse components from `src/components/ui/` and match the layout density of the surrounding page.

## Core Standards

- Keep study actions direct, numeric data scannable, and layouts responsive from narrow phones to wide desktop monitors.
- Preserve visible keyboard focus rings, pair every colour-coded status with text, honour `prefers-reduced-motion`, and give charts clear labels or summaries.
- Check dense tables, calendars, and timetables on narrow mobile viewports as well as desktop.
- Avoid decorative chrome such as gradient text, border-left accent stripes, and glassmorphism.

See [Typography](TYPOGRAPHY.md) and [Product context](web-PRODUCT.md).
