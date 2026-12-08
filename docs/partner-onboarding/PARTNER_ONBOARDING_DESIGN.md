# RotiHai Partner onboarding design

The same responsive wizard serves Partner Web and the Partner Mobile browser handoff. The redesign uses warm color for brand and action, white surfaces for forms, and separate status treatments for saved changes, review, and errors.

## Before and after

| Screen | Before | After |
|---|---|---|
| Welcome | Flat brown block, with the next steps left implicit. | Orange-to-rose hero with a chef icon, clear Start and Continue actions, a lighter invitation link, and a preview of verification, menu setup, and review. [Before](evidence/before-redesign/welcome-small-android-viewport.png) · [After](evidence/welcome-small-android-viewport.png) |
| Wizard | Similar weight across the hero, checklist, inputs, and status messages. | Compact header, percentage and step count, an expandable checklist, one featured task, a save-status pill, and sticky action buttons. [Before](evidence/before-redesign/kitchen-gps-small-android-viewport.png) · [After](evidence/kitchen-gps-small-android-viewport.png) |
| Kitchen location | GPS, address search, and manual entry had similar visual weight. | GPS is the first action, with search and manual pin placement still visible. The map has confirmation instructions, a privacy note, and an exact-coordinate fallback. |
| Food photos and menu | The photo picker followed the form, and price and status shared one line on each card. | Camera and gallery appear first with the crop preview. Menu cards give the image, dish name, price, and review state separate emphasis. Failed uploads keep the selected photo and edits available for retry. [Before](evidence/before-redesign/photo-recovery-small-android-viewport.png) · [After](evidence/photo-recovery-small-android-viewport.png) |
| Tracking and corrections | Short text paragraphs carried most of the state. | Tracking, correction, offline, error, and saved messages use explicit text with consistent icon, color, and surface treatments. [Tablet tracking](evidence/application-tracking-tablet.png) |

## Theme tokens

| Variable | Value and use |
|---|---|
| `--rh-orange`, `--rh-amber` | `#FF7A18`, `#F9A826` for accents and gradient highlights. |
| `--rh-coral`, `--rh-rose` | `#F25442`, `#AF002D` for the warm end of the brand gradient and high-emphasis elements. |
| `--rh-cream`, `--rh-surface` | `#FFF8F2` page background and `#FFFFFF` form cards. |
| `--rh-ink`, `--rh-muted` | `#2E1A12` for main text and `#6F5B53` for supporting copy. |
| `--rh-border`, `--rh-tint` | `#EEDBD1` outlines and `#FFF1E7` inset surfaces. |
| `--rh-brand-gradient` | Amber → orange → coral → deep rose for progress and decorative accents. |
| `--rh-hero-gradient`, `--rh-action-gradient` | Deeper orange and rose variants to keep white titles and CTA labels legible. |
| `--rh-radius`, `--rh-shadow` | Shared card radius and subtle warm shadow. |

## Reusable styles

`.rh-hero` is the gradient header. `.rh-primary`, `.rh-secondary` and `.rh-text-button` style action priority. `.rh-card` and `.rh-soft-card` are the main and inset surfaces. `.rh-control` provides touch-friendly fields. `.rh-meter`, `.rh-pill`, `.rh-alert`, and `.rh-savebar` handle progress, status, feedback, and sticky actions. All styles are scoped to `.rh-setup`. Transitions respect reduced motion, and the kitchen illustration uses an icon already bundled in the application.

[Theme implementation](../../client/src/pages/onboarding/partner-onboarding.css)

## Screen evidence

- Welcome in Android Chrome at [360 dp](evidence/android-emulator-welcome-360dp.png) and [432 dp](evidence/android-emulator-welcome-432dp.png).
- [Desktop welcome](evidence/welcome-desktop.png), [tablet tracking](evidence/application-tracking-tablet.png), and [mobile menu cards](evidence/approved-menu-small-android-viewport.png).
- [GPS confirmation](evidence/kitchen-gps-small-android-viewport.png), [pin positioning with fixture tiles](evidence/kitchen-pin-drag-small-android-viewport.png), and [photo upload recovery](evidence/photo-recovery-small-android-viewport.png).
