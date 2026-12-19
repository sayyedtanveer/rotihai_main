# branching strategy

Start with git fetch origin and git switch -c feature/rh-123-checkout origin/qa. Replace the example ticket. Other prefixes are bugfix, hotfix, docs and refactor. Use release/1.2.3 only when needed. Do not start a new develop line. Keep Rider dev until ownership review.

Squash short-lived work into qa. Merge qa into main by merge commit only after reconciling ancestry and environment gates. Sync an approved emergency fix back to QA before normal work resumes. Never resolve divergence by overwriting either branch.
