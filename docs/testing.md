# Testing

## Single seam

Every test goes through the HTTP seam: start an isolated server instance with `startTestServer({ now })` (from `test/helpers.ts`, bound to port `0` on `127.0.0.1`) and issue real HTTP requests with `fetch`.

- Do not reach into internal store state or unit-test private helper functions when the behaviour is observable over HTTP.
- Each test creates its own server instance and closes it in `t.after(...)` so tests never leak sockets or share in-memory state.

## Deterministic time

Pass a controllable `now` function to `startTestServer({ now })` whenever a test exercises time-dependent rules (future `startsAt`, event already started). Never use `setTimeout` or wall-clock sleeps to cross a timestamp boundary.

## Running checks

```bash
npm run format:check
npm run lint
npm run typecheck
npm test
npm run check
```
