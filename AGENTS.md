# AGENTS.md

## Testbed lifecycle

This repository is a repeatable testbed for `crew` / `implement-spec`.

- **Never merge into `main`** and never push directly to `main`.
- **Never close, edit, or relabel** the spec or ticket issues directly; work closes only through a pull request body (`Closes #N`).

## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues for `javrasya/crew-implement-spec-test-bed`, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Uses the five default triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: glossary in `GLOSSARY.md`, ADRs in `docs/adr/`. See `docs/agents/domain.md`.

## Testing

All tests go through the HTTP seam (`createServer({ now })` on port 0, called with `fetch`). See `docs/testing.md`.
