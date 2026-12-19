# developer onboarding

1. Verify the developer identity privately, scope, manager and end date. Use individual GitHub and provider accounts with 2FA, store recovery codes offline. Invite only after team and repository approval.
2. Windows users install Git for Windows, GitHub CLI and Node 24. Use PowerShell and npm.cmd. On macOS use Xcode command line tools, GitHub CLI and Node 24. Install Android Studio for Android or Xcode for local iOS.
3. Run gh auth login with HTTPS and the system credential manager, or verify SSH host fingerprints before using a personal SSH key. Run gh repo clone sayyedtanveer/rotihai_main or clone only the assigned repository.
4. Read AGENTS.md. Fetch origin, switch to a ticket branch from origin/qa and run npm ci. Copy .env.example to an ignored local file. Obtain local-only values via an approved vault. Never paste credentials into tickets.
5. Verify local PostgreSQL identity before npm run dev. Mobile developers use npm start and the documented test profile. Run project checks before pushing a single ticket branch.
6. Open a draft PR referencing the issue. Include acceptance steps and rollback. Resolve feedback, rerun checks and obtain an independent review. QA records device, build SHA and expected vs actual result. Remove access at end of assignment.
