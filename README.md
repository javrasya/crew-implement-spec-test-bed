# crew-implement-spec-test-bed

A repeatable testbed repository for running `crew run implement-spec --spec 1`.

## How it stays repeatable

- `main` holds only the HTTP server skeleton, agent docs, and a passing health test. It is protected by a no-bypass ruleset and never merges feature PRs.
- Issue `#1` is the Event RSVP specification; issues `#2`–`#7` are its vertical-slice tickets with native GitHub sub-issue and blocking edges, labelled `ready-for-agent`.
- Each `implement-spec` run cuts its own branch and opens a draft PR referencing `Closes #…`.
- After a run finishes (or whenever you want a clean slate), close any open PRs unmerged and run `./scripts/reset.sh`. Because PRs are never merged, GitHub keeps every issue open and `main` untouched.

## Scripts

```bash
npm run format:check
npm run lint
npm run typecheck
npm test
npm run check
```
