# Development guide

Maintainer guide. The code is the spec — read `client.js` and its comments for
behavior. This file only records what the code cannot tell you.

## Constraints you must not break

1. **Client-only plugin.** `index.js` is an inert host row; all logic lives in
   `client.js`. The host row exists so the bundle loads on the host side.
2. **Zero imports in `client.js`.** The client bundle runs through
   `window.__ModuleLoader__` and may `require('react')` only. Any npm import
   fails at load (`MODULE_NOT_FOUND`).
3. **Loader id = package name.** Per the DSH client-plugin guide, the
   `window.__ModuleLoader__.load({ id })` value must equal the package name
   (official bundles do the same, e.g. `@deepseek-ai/dsh-api-gateway`). A
   rename that misses this breaks module registration silently.
4. **Rename blast radius.** A package rename touches: `package.json` name,
   `cordis.patch.yml` row `name`, the loader id — then a reinstall (symlink +
   profile `dsh.profile.bundles` entry). The row `id` and the
   `include:dsh-session-queue-marker` entry are the stable targets — keep them.
5. **DOM contract.** Session rows are `div[data-row-key="session:<id>"]`; the
   leading status cell is the first direct-child `span`; the native spinner is
   `span[data-state="ongoing"]`. The injected CSS hides the spinner and paints
   the marker via `::after`. The trailing slot is used only as an anchor —
   there is no slot for the leading cell (documented deviation from the
   ui-plugin guide).
6. **Restart rules.** Code and bundle-config changes need an app restart;
   `client.js` edits are hot-delivered after
   `plugin_manager set_plugin target="include:dsh-session-queue-marker"
   enabled=true`.

## DSH facts relied on (not derivable from this repo)

- `sessions.retain(id, { source })` → `ref.ready` → `binding.eventSource`
  (an ObservableSnapshot of session entries). There is no
  `sessions.binding(id)` method.
- DSH has no authoritative `queued` event: queue state is inferred from the
  tail event type + silence + an occupant guard (another session streaming, or
  silent with an older last event — serial-pool semantics).
- `step/start` fires at step admission (the session is already queued), not at
  stream receipt — hence it is a fast tail, not a working tail.
  `request/header` / `request/context` precede stream admission (queue wait +
  prefill) → fast tails (3 s).
- Prefill silence is indistinguishable from queue silence at the event level,
  so a lone silent session keeps the native spinner; the marker requires
  another session holding the engine.
- `uiSession.sessionStatus` (inject `uiSession.sessionStatus`) provides the
  running state and `pendingInteraction`.
- The sessions service can be swapped (generation change): the watcher must
  release its refs and re-retain.

## Pitfalls

- Emoji glyphs are unstable across fonts/zoom: the job marker is a hand-laid
  SVG data-URL, and `currentColor` does not inherit into `background-image` —
  the pause bars use a fixed fill (`#c9825a`).
- Stale attributes: after a React row swap a stale
  `data-dsh-session-queue-marker` can survive; each tick's sweep removes
  attributes for sessions the store no longer queues.
- E2E testing: a `sleep` background job holds a TOOL slot, not the stream —
  queue scenarios need long generations without tools; the self-pause path
  needs a registered job (`sleep`).
- `turn/end` is never marked (guards against a stuck `running=1` after
  errors/cancels).
- `globalThis.__QM_OBSERVE__` is an inert test hook, undefined in the browser.

## Workflow

1. Edit files here (the profile links this directory via
   `~/.dsh/profiles/desktop/node_modules/@nuoiosa/dsh-session-queue-marker`).
2. Syntax check: `"$DSH_NODE_EXECUTABLE" --check client.js`.
3. Apply: `plugin_manager set_plugin
   target="include:dsh-session-queue-marker" enabled=true` (HMR for
   `client.js`); full app restart for host-side or package changes.
4. Node harness: run `client.js` through `new Function('window', 'document',
   'fetch', src)` with stubs for the sessions service and document, fake
   real-time phases, observe via `__QM_OBSERVE__` (expected phases: idle →
   queue → queue → idle → job).
5. Live check: a long generation in one session + a second prompt → hourglass
   on the second row within ~3 s; a `sleep 20` job → pause bars after ~10 s.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Marker never appears | Loader id ≠ package name after a rename; row disabled; or the engine is genuinely working (prefill/thinking) |
| Hourglass during prefill of a lone session | By design: the occupant guard requires another session holding the engine |
| Marker lingers on a finished session | The sweep drops stale attrs each tick; check the row key still resolves |
| Module load error in the console | An import slipped into `client.js` (zero-import rule) |

## Publishing

Published at `https://github.com/nuoiosa/dsh-session-queue-marker` (git spec
`github:nuoiosa/dsh-session-queue-marker`) and on npm as
`@nuoiosa/dsh-session-queue-marker`. Release flow: bump version + CHANGELOG,
commit, tag, push, `npm publish`. See `LINKS.md` for the full link index.
After any rename/re-publish, existing installs must update the row reference
and reinstall.