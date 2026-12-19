# branch protection policy

Target both permanent branches. Require PRs, no force pushes, no deletion, no bypass, resolved conversations and strict up-to-date successful checks. Use squash on qa and merge commits on main. Register check names and expected GitHub App only after verified runs. Block unauthorized release merges through organization-level update restrictions when available.

Owner decision defers independent approval activation until a verified second reviewer is authorized. Register that reviewer as eligible release owner with write access before requiring CODEOWNERS. Require one independent approval including the last push and dismiss stale approvals. Do not invite writers during this gap. Policy files alone do not enforce restrictions.
