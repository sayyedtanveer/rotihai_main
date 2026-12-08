# Rider onboarding experience

Before this change, the Rider app had a sign-in screen and applicants received an Admin invitation to a shared form. The web welcome now has a delivery illustration, a short preview, a language control, and clear registration, resume, invitation and Rider sign-in paths. The native app now uses a dedicated welcome screen with a single brand hero, Start Registration, Continue Application, an invitation link and a separate Rider sign-in. Each action opens the relevant web stage. Returning from the approved application opens native sign-in. The small-screen web registration steps use a compact brand header so the active form remains prominent.

The wizard reuses the Partner progress meter, responsive step cards, save bar, keyboard focus styles, reduced-motion support, correction and review status, and honest offline messaging. Bicycle and Motorbike use the same guided journey with different required evidence. Rider English and Hindi/Hinglish welcome copy lives in `client/src/pages/onboarding/strings.ts`.

| Token | Value |
|---|---|
| Orange | `#FF7A18` |
| Amber | `#F9A826` |
| Coral | `#F25442` |
| Deep rose | `#AF002D` |
| Cream | `#FFF8F2` |
| Ink | `#2E1A12` |
| Muted | `#6F5B53` |

Shared reusable styles in `partner-onboarding.css` include `rh-hero`, `rh-primary`, `rh-secondary`, `rh-card`, `rh-soft-card`, `rh-meter` and `rh-savebar`. The separate native app uses matching colors in its registration card.
