# Product

<!-- impeccable:product-schema 1 -->

## Platform

Web and Tauri desktop (shared React frontend in `src/`).

## Users

VCE students planning their week, sitting practice exams and SACs, and revising from past mistakes.

## Product Purpose

Focal is a calm, practical study app that helps VCE students organise study around their school timetable, time sessions and practice papers, and turn mistakes into lasting revision.

## Operating Context

Students use Focal in a browser (including as an installable phone PWA) or as a Tauri desktop app. They plan study around classes, holidays, and calendar events, time work, track progress, estimate ATAR scenarios, and consult official VCAA and VTAC reference data.

## Capabilities and Constraints

With a Focal account, study data syncs across devices and with Folio. Students can export backups at any time, and recovery snapshots stay available locally. Historical `examtrack` storage keys and sync identifiers must remain intact so existing student data and Folio stay compatible.

## Brand Commitments

Focal should feel warm, clear, calm, and practical: a study workspace that respects a student's time and attention.

## Evidence on Hand

Official VCAA and VTAC reference datasets live in `public/`, and workflows are documented in `docs/`.

## Product Principles

- Keep everyday study tasks fast and low-friction.
- Present progress and mistake patterns clearly without overwhelming the student.
- Protect existing student data and maintain Folio compatibility.
- Treat accessibility as a baseline requirement.

## Accessibility and Inclusion

Maintain WCAG AA contrast in both light and dark themes, visible keyboard focus indicators, reduced-motion support, and status cues that never rely on colour alone.

## Design Context

### Brand Personality

Warm, clear, and grounded: like a well-kept study notebook and reliable desk companion. Copy and UI should feel human and direct without getting in the way.

### Aesthetic Direction

- **Visual tone:** clean, readable, and calm, with deliberate spacing and clear numbers.
- **Theme:** light and dark modes receive equal care, following system preference with a quick toggle.
- **Typography:** Instrument Sans by default, with optional Newsreader headings and user-selectable fonts in Settings, wired through Tailwind v4 `@theme` tokens.
- **Colour:** muted neutral surfaces with a single primary accent colour highlighting deadlines, due counts, and primary actions.
- **Motion:** brief and purposeful transitions that clarify state changes without slowing interaction.

### Design Principles

1. **Keep common paths short:** logging a paper, starting a timer, or reviewing a mistake should take minimal clicks.
2. **Clarity through restraint:** rely on spacing, hierarchy, and plain language rather than extra chrome.
3. **Respect each platform:** honour web, mobile PWA, and native desktop conventions while maintaining one coherent identity.
4. **Bake in accessibility:** WCAG AA contrast, clear focus rings, reduced-motion support, and text paired with colour.
5. **Earn every element:** no gradient text, decorative border-left stripes, or glassmorphism.
