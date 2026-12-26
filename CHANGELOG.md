# Changelog

## v1.0.1 — 2026-12-26

- Parallel-engine guard: a request-tail session (`request/header`,
  `request/context`) behind a *streaming* holder is usually prefilling, not
  queued, so it waits out a 20 s grace before the hourglass; behind a silent
  older holder the 3 s fast threshold still applies. Fixes the false hourglass
  on continuous-batching engines.

## v1.0.0 — 2026-12-20

- Initial public release (supersedes internal 0.x development builds).
- Queue marker: a running session whose engine is held by another session
  (serial-pool semantics: streaming, or silent with an older last event) shows
  an hourglass in the row's leading status cell past the per-tail silence
  threshold (3 s for queue-waiting tails such as `user/message`, `step/start`,
  `request/header`, `request/context`; 30 s otherwise). Thinking/prefill
  silence, tool work and `turn/end` keep the native spinner.
- Self-pause marker: a session waiting for its own background job
  (`job/registered` tail) shows hand-laid pause bars past a 10 s grace period.
- Engine-agnostic detection via `sessions.retain` event sources — DSH has no
  `queued` event, so state is inferred from tail type + silence + an occupant
  guard (another session holding the engine).
- Client-only bundle: zero dependencies, trailing-slot tagger + injected CSS,
  DOM contract `data-dsh-session-queue-marker` on `div[data-row-key]` rows.
- Published to npm as `@nuoiosa/dsh-session-queue-marker`; the bundle patch row
  `name` now references the scoped package (row `id` and the `include:` entry
  stay `dsh-session-queue-marker`). Local installs must update the row
  reference and reinstall.
