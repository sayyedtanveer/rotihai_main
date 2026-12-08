# Business Operations UX acceptance

The existing RotiHai layout, queue, readiness cards and Finance workspace remain in use. The sidebar now gives verified role-based entry points, accessible mobile navigation labels, current-page indication and closes after navigating. Account recovery points to the authorized operator workflow.

Screenshots of the built Admin at 390 px and 1280 px were inspected. The earlier run exposed page overflow at 1280 px. The final real-data browser run verified the document width stays within the viewport while the table can scroll inside its panel.

The browser exercises real Admin login, Super Admin and Manager navigation, viewer deep-link denial, the six Operations views, eleven Finance views, queue forms, empty Finance data, the missing-schema states and narrow-width page containment at 390 px. Desktop role screens run at 1280 px.

Common Finance actions use labelled fields for IDs, revisions, decisions and references. Mobile queues start with the dashboard collapsed to put work above counters. The Finance table has a keyboard-focusable scroll region, readable timestamps and explicit INR labels. Settlement detail shows food, delivery, adjustments, posted and outstanding amounts. Complex tax preparation, invoice preparation and liability selection still require reviewed payloads. Full keyboard-only sign-off, formal accessibility audit, physical-phone PDF sharing and approved scanner operator testing remain to be done.
