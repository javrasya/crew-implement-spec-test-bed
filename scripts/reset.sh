#!/usr/bin/env bash
set -euo pipefail

# Reset the testbed after an implement-spec / crew run:
# - Close all open pull requests unmerged (so GitHub never auto-closes issues)
# - Delete all remote branches except main
# - Delete all local branches except main and prune stale refs/worktrees

repo="$(gh repo view --json nameWithOwner --jq .nameWithOwner)"
echo "Resetting ${repo}..."

# 1. Close any open PRs unmerged
open_prs="$(gh pr list --state open --json number --jq '.[].number')"
for pr in ${open_prs}; do
  echo "Closing PR #${pr} (unmerged)"
  gh pr close "${pr}" --comment "Resetting testbed for the next run."
done

# 2. Delete all remote branches except main
git fetch --prune origin
remote_branches="$(git branch -r --format='%(refname:short)' | grep '^origin/' | grep -v '^origin/main$' | grep -v '^origin/HEAD$' || true)"
for ref in ${remote_branches}; do
  branch="${ref#origin/}"
  echo "Deleting remote branch ${branch}"
  git push origin --delete "${branch}"
done

# 3. Clean up local worktrees and non-main branches
git checkout main
git reset --hard origin/main
git worktree prune
local_branches="$(git branch --format='%(refname:short)' | grep -v '^main$' || true)"
for branch in ${local_branches}; do
  echo "Deleting local branch ${branch}"
  git branch -D "${branch}"
done

echo "Reset complete. main is clean and all spec/ticket issues remain open."
