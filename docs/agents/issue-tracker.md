# Issue tracker: GitHub

Issues and specs for this repo live as GitHub issues. Use the `gh` CLI for all operations.

## Conventions

- **Create an issue**: `gh issue create --title "..." --body "..."`. Use a heredoc for multi-line bodies.
- **Read an issue**: `gh issue view <number> --comments`, filtering comments by `jq` and also fetching labels.
- **List issues**: `gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'` with appropriate `--label` and `--state` filters.
- **Comment on an issue**: `gh issue comment <number> --body "..."`
- **Apply / remove labels**: `gh issue edit <number> --add-label "..."` / `--remove-label "..."`

Infer the repo from `git remote -v`; `gh` does this automatically when run inside a clone.

## Closing work

**Work closes only through a pull request.** Reference the spec and ticket issues in the PR body using `Closes #N` (one per issue). **Never close, edit, or relabel spec or ticket issues directly** with `gh issue close` or `gh issue edit`: this repository is a repeatable testbed whose spec and ticket issues stay open across runs until a PR is merged (which never happens on this testbed).

## Pull requests as a triage surface

**PRs as a request surface: no.**

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Run `gh issue view <number> --comments`.

## Sub-issues and blocking edges

- **Sub-issues**: tickets are linked to their parent spec issue as GitHub sub-issues (`repos/<owner>/<repo>/issues/<parent>/sub_issues`).
- **Blocking**: GitHub's native issue dependencies (`repos/<owner>/<repo>/issues/<child>/dependencies/blocked_by`), using the blocker's numeric database `id` (`gh api repos/<owner>/<repo>/issues/<n> --jq .id`).
- **Frontier**: open sub-issues of the spec whose `issue_dependencies_summary.blocked_by == 0` (or whose blockers have all landed on the integration branch during a run).
