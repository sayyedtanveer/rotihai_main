# merge conflict resolution

Run git status. Preserve local work before git fetch origin and git merge origin/qa on your own feature branch. Use git diff --name-only --diff-filter=U to list conflicts. Review each hunk with the other author. Avoid blanket ours or theirs. Resolve schema order and rollback, permissions, calculations, API compatibility, order transitions, deploy files and shared logic with a domain reviewer. Use git merge --abort if assumptions are unresolved. Stage named files, review git diff --cached, commit and push normally. Repeat CI and obtain fresh approval.
