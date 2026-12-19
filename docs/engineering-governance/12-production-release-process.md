# production release process

Stop before promotion if git merge-base origin/main origin/qa fails or if production-only files would be removed. Review git diff origin/main...origin/qa and both tip trees. Include production backups, provider routing, auth and QA-only controls in review. Prepare a separately approved ancestry reconciliation before any routine promotion.

Capture the accepted QA SHA, migrations, verification queries, rollback owner, prior release and monitoring window. Require authorized independent approval and a merge commit. Only the release maintainer may merge. Observe service health and stop further releases on regressions. Emergency work needs a written exception and synchronization back to qa.

Release hold. A fresh non-shallow metadata clone found no common ancestor between c9b246d and 1e7e489. Preserve both histories. Prepare an integration candidate from main with reviewed, scoped ports and a new QA validation cycle. Reconcile the branch model under a separate owner-approved plan before enabling recurring promotions. Preserve the scheduled production backup workflow.
