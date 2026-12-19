
## RH-1 engineering workflow

Use an individual GitHub account with 2FA and a credential manager or SSH. Install Git, GitHub CLI and Node 24 on Windows or macOS. Authenticate with gh auth login. Clone your assigned repository and run git fetch origin followed by git switch -c feature/rh-123-description origin/qa. Use your actual issue ID.

Run npm ci with a local ignored environment. Use a disposable local PostgreSQL database with reviewed setup. Run npm run dev, npx tsc --noEmit and npm run build.

Commit a single purpose with a ticket reference. Open a PR into qa. Resolve conflicts manually, especially identity, orders, money, schema, APIs and deploy settings. Request fresh independent review. Squash into qa. Promote qa to main with a merge commit only after release owner review and documented QA acceptance. No self approval or force pushes. Report failures with build, device and sanitized reproduction steps.
