window.__ModuleLoader__.load({
  id: '@nuoiosa/dsh-session-queue-marker',
  factory(require) {
    try {
      const React = require('react');
      const h = React.createElement;
      /** How long an active run may stay silent before the row is marked as queued. */
      const THRESHOLD_MS = 30000;
      /** Tails where the native spinner stays even in silence: turn/end — round closed
       *  (guards against stuck running=1 after errors/cancels). A pending background job
       *  (job/registered) is now an internal wait and gets the hourglass past the threshold. */
      const WORKING_TAILS = new Set(['turn/end']);
      /** Grace period before a self-pause (waiting for a background job to settle) is marked. */
      const JOB_PAUSE_THRESHOLD_MS = 10000;
      /** Waiting-for-visible-progress tails: request/header may precede stream admission
       *  (queue wait + prefill), request/context — context assembly before admission;
       *  both get the hourglass after 3 s of silence instead of the native spinner. */
      const FAST_TAILS = new Set(['user/message', 'plugin:timeline/request', 'step/start',
        'system/message', 'agent/inbox/spliced', 'request/header', 'request/context']);
      const FAST_THRESHOLD_MS = 3000;
      /** Tails meaning "request sent to engine, awaiting admission/prefill". On a parallel
       *  engine (continuous batching) a silent session sitting on these tails is usually
       *  PREFILLING, not queued — so while the holder is streaming we wait out a grace. */
      const PREFILL_TAILS = new Set(['request/header', 'request/context']);
      /** Grace before a request-tail session is marked queue behind a streaming holder. */
      const PREFILL_GRACE_MS = 20000;
      /** Tail that means the engine is emitting tokens for this session right now. */
      const STREAM_TAIL = 'assistant/live-chunk';
      /** Re-evaluation period for the silence threshold. */
      const TICK_MS = 2000;
      /** Marked rows: hide the native ongoing spinner and paint an emoji in the leading cell:
       *  "queue" = waiting for the engine behind another session (hourglass),
       *  "job" = self-paused waiting for a background job to ping (pause sign). */
      const CSS = '[data-dsh-session-queue-marker] [data-state="ongoing"],'
        + '[data-dsh-session-queue-marker] > span:first-child > * { display: none !important; }'
        + '[data-dsh-session-queue-marker] > :first-child::after { display: inline-block;'
        + ' font-size: 14px; line-height: 1;'
        + ' font-family: "Apple Color Emoji", "Noto Color Emoji", "Segoe UI Emoji", sans-serif; }'
        // queue = hourglass emoji (\23F3 \FE0F); job = hand-laid pause bars (two rounded
        // rects, warm accent, legible on light and dark themes).
        + '[data-dsh-session-queue-marker="queue"] > :first-child::after { content: "\\23F3\\FE0F" !important; }'
        + '[data-dsh-session-queue-marker="job"] > :first-child::after { content: "" !important;'
        + ' width: 14px; height: 14px; background-repeat: no-repeat; background-position: center;'
        + ' background-size: 14px 14px;'
        + ' background-image: url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 16 16%27%3E%3Crect x=%275%27 y=%274%27 width=%272.4%27 height=%278%27 rx=%271.2%27 fill=%27%23c9825a%27/%3E%3Crect x=%278.6%27 y=%274%27 width=%272.4%27 height=%278%27 rx=%271.2%27 fill=%27%23c9825a%27/%3E%3C/svg%3E"); }';
      const store = { queued: new Map(), listeners: new Set() };
      /** Tail event type plus whether a tool call is still open (tool work in progress). */
      function classify(source) {
        const entries = source?.getSnapshot?.()?.entries ?? [];
        let toolCall = -1;
        let toolResult = -1;
        for (let i = 0; i < entries.length; i += 1) {
          const type = entries[i]?.event?.type;
          if (type === 'tool/call') toolCall = i;
          else if (type === 'tool/result') toolResult = i;
        }
        return { tail: entries.at(-1)?.event?.type, toolOpen: toolCall > toolResult };
      }
      function emit() {
        // Inert test hook: harnesses may observe the queued set; undefined in the browser.
        const observe = globalThis.__QM_OBSERVE__;
        if (observe) { try { observe(store.queued); } catch { /* observer */ } }
        for (const listener of [...store.listeners]) listener();
      }
      function subscribe(listener) {
        store.listeners.add(listener);
        return () => store.listeners.delete(listener);
      }
      /** Trailing-slot tagger: paints the hourglass attribute on the nearest session row. */
      function Marker(props) {
        const ref = React.useRef(null);
        const [, setTick] = React.useState(0);
        const kind = store.queued.get(props.sessionId);
        React.useEffect(() => subscribe(() => setTick(tick => tick + 1)), []);
        React.useEffect(() => {
          const row = ref.current?.closest?.('[data-row-key]');
          if (!row) return undefined;
          if (kind) row.setAttribute('data-dsh-session-queue-marker', kind);
          else row.removeAttribute('data-dsh-session-queue-marker');
          return () => row.removeAttribute('data-dsh-session-queue-marker');
        }, [kind]);
        return h('span', { ref, style: { display: 'none' } });
      }
      return {
        inject: ['sessions', 'slots', 'uiSession', 'uiSession.sessionStatus'],
        apply(ctx) {
          ctx.effect(() => {
            const style = document.createElement('style');
            style.id = 'dsh-session-queue-marker-style';
            style.textContent = CSS;
            document.head.appendChild(style);
            return () => style.remove();
          }, 'queue-marker: style');
          ctx.effect(() => {
            const watchers = new Map();
            let disposed = false;
            let busy = false;
            let gen = null;
            let releaseList = null;
            const releaseWatcher = (id) => {
              const watcher = watchers.get(id);
              if (!watcher) return;
              watchers.delete(id);
              watcher.releaseEs?.();
              watcher.ref?.release?.();
            };
            /** Two wait paths, engine-agnostic:
             *  1) queue: engine held by ANOTHER session (streaming, or silent with an older
             *     lastAt: serial-pool semantics) → mark past the per-tail threshold (fast for
             *     queue tails). On a parallel engine a request-tail session behind a STREAMING
             *     holder is usually prefilling, not queued, so it waits out PREFILL_GRACE_MS;
             *  2) self-pause: the session registered a background job and waits for it to
             *     settle → mark past the grace period. Thinking/prefill silence (engine working
             *     on this very request) keeps the native spinner. */
            const compute = () => {
              if (disposed || busy) return;
              busy = true;
              try {
                const sessions = ctx.get('sessions');
                if (!sessions) return;
                if (sessions !== gen) {
                  // Service generation swap: drop stale refs and resubscribe (retain semantics).
                  for (const id of [...watchers.keys()]) releaseWatcher(id);
                  releaseList?.();
                  gen = sessions;
                  releaseList = sessions.list?.subscribe?.(() => {
                    try { compute(); } catch { /* transient */ }
                  }) ?? (() => {});
                }
                const list = sessions.list?.getSnapshot?.();
                if (!list) return;
                const now = Date.now();
                const state = new Map();
                for (const id of list.ids ?? []) {
                  const row = list.byId?.[id];
                  if (row?.running !== true) {
                    releaseWatcher(id);
                    continue;
                  }
                  let watcher = watchers.get(id);
                  if (!watcher) {
                    let ref = null;
                    try { ref = sessions.retain?.(id, { source: 'dsh-session-queue-marker' }) ?? null; } catch { ref = null; }
                    if (!ref) continue;
                    watcher = { ref, lastAt: now, releaseEs: null, source: null };
                    watchers.set(id, watcher);
                    const attachSource = (binding, attempt) => {
                      if (disposed) {
                        ref.release?.();
                        return;
                      }
                      const entry = watchers.get(id);
                      if (!entry) {
                        ref.release?.();
                        return;
                      }
                      const source = binding?.eventSource;
                      if (!source) {
                        if (attempt < 15) setTimeout(() => attachSource(binding, attempt + 1), 1000);
                        return;
                      }
                      entry.source = source;
                      entry.releaseEs = source.subscribe?.(() => {
                        entry.lastAt = Date.now();
                        try { compute(); } catch { /* transient */ }
                      }) ?? (() => {});
                      try { compute(); } catch { /* transient */ }
                    };
                    Promise.resolve(ref.ready).then(binding => attachSource(binding, 0)).catch(() => {});
                  }
                  const status = ctx.get('uiSession')?.sessionStatus?.getSnapshot?.().get(id);
                  const pending = status?.pendingInteraction !== undefined && status?.pendingInteraction !== null;
                  const info = classify(watcher.source);
                  state.set(id, {
                    src: !!watcher.source,
                    pending,
                    tail: info.tail,
                    toolOpen: info.toolOpen,
                    silence: now - watcher.lastAt,
                    lastAt: watcher.lastAt,
                    threshold: FAST_TAILS.has(info.tail) ? FAST_THRESHOLD_MS : THRESHOLD_MS,
                  });
                }
                const next = new Map();
                for (const [id, s] of state) {
                  if (!s.src || s.pending) continue;
                  let holder = false;
                  let holderStreaming = false;
                  for (const [oid, o] of state) {
                    if (oid === id || o.toolOpen || o.pending) continue;
                    if (o.tail === STREAM_TAIL) { holder = true; holderStreaming = true; }
                    else if (o.silence > o.threshold && o.lastAt < s.lastAt) { holder = true; }
                  }
                  if (holder) {
                    // Parallel-engine guard: a request-tail session behind a STREAMING holder is
                    // usually prefilling, not queued — wait out the grace before marking it.
                    const grace = holderStreaming && PREFILL_TAILS.has(s.tail)
                      ? PREFILL_GRACE_MS : s.threshold;
                    if (!s.toolOpen && !WORKING_TAILS.has(s.tail) && s.silence > grace) {
                      next.set(id, 'queue');
                    }
                  }
                  if (s.tail === 'job/registered' && s.silence > JOB_PAUSE_THRESHOLD_MS) {
                    // Self-pause: background job pending, engine idle on this request.
                    next.set(id, 'job');
                  }
                }
                emit();
                const same = next.size === store.queued.size
                  && [...next].every(([id, kind]) => store.queued.get(id) === kind);
                if (same) return;
              store.queued = next;
              // Self-heal: drop the attribute from rows the store no longer queues
              // (stale attrs survive React row swaps until the sweep removes them).
              for (const el of document.querySelectorAll('[data-dsh-session-queue-marker]')) {
                const key = el.getAttribute('data-row-key') ?? '';
                const sid = key.includes(':') ? key.slice(key.indexOf(':') + 1) : key;
                if (!next.has(sid)) el.removeAttribute('data-dsh-session-queue-marker');
              }
              emit();
              } finally { busy = false; }
            };
            const timer = setInterval(() => {
              try { compute(); } catch { /* transient */ }
            }, TICK_MS);
            try { compute(); } catch { /* transient */ }
            return () => {
              disposed = true;
              releaseList?.();
              clearInterval(timer);
              for (const id of [...watchers.keys()]) releaseWatcher(id);
              store.queued = new Map();
              emit();
            };
          }, 'queue-marker: watcher');
          ctx.slots.inject('sidebar.session.row.trailing', () => ctx.slots.register({
            name: 'sidebar.session.row.trailing', id: 'queue-marker', order: 10,
          }, Marker));
        },
      };
    } catch { /* module load failed; keep the app running */ }
  },
});
