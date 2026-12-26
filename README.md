# Session queue marker

[![Awesome DSH Plugin](https://beancookie.github.io/awesome-dsh-plugin/badge.svg)](https://beancookie.github.io/awesome-dsh-plugin)

![Sidebar markers preview](docs/preview.svg)

[English](#english) · [Русский](#русская-версия)

**English:** [Purpose](#purpose) · [How it works](#how-it-works) · [Install](#install) · [Limitations](#limitations)

**Русский:** [Цель](#цель) · [Как работает](#как-работает) · [Установка](#установка) · [Ограничения](#ограничения)

---

## English

Replaces the native spinner in sidebar session rows with an honest marker for
the two wait states: a session queued behind the model stream, and a session
self-paused on its own background job.

### Purpose

In the DSH sidebar, a session whose run is active but not producing output
keeps the native spinner — indistinguishable from real work. This plugin
marks the two wait states in the row's leading status cell:

- **queue** — the session's engine is held by another session (serial pool):
  an hourglass ⏳;
- **self-pause** — the session registered a background job and waits for it
  to settle: pause bars.

Actively working sessions (streaming, tool calls, thinking/prefill) and idle
sessions keep the native spinner.

### How it works

- A client-side watcher retains each running session's event source and
  re-evaluates every 2 s; engine-agnostic, no DSH core changes.
- DSH has no `queued` event, so the state is inferred from the tail event
  type, silence, and an occupant guard (another session is streaming, or is
  silent with an older last event). Queue-waiting tails (`user/message`,
  `step/start`, `request/header`, `request/context`, …) mark after 3 s of
  silence; other tails after 30 s; `turn/end` is never marked.
- Parallel-engine guard: a session sitting on a request tail
  (`request/header`, `request/context`) behind a *streaming* holder is usually
  prefilling, not queued, so it waits out a 20 s grace before marking; behind
  a silent older holder the 3 s fast threshold still applies.
- Self-pause: the `job/registered` tail plus a 10 s grace period.
- Rendering: a trailing-slot tagger sets
  `data-dsh-session-queue-marker="<kind>"` on the row; injected CSS hides the
  ongoing spinner and paints the marker (queue → ⏳ emoji; job → hand-laid SVG
  pause bars, warm accent, legible on light and dark themes).
- Zero dependencies; nothing is written to disk.

### Install

Requires DSH ≥ 0.3.0 (client bundle). Install from this repository:

- GUI: **Settings → Plugins** → install from spec:
  `github:nuoiosa/dsh-session-queue-marker`
- Agent: `plugin_manager install_bundle target="github:nuoiosa/dsh-session-queue-marker"`
- npm: `plugin_manager install_bundle target="@nuoiosa/dsh-session-queue-marker"`

No configuration: installs enabled with defaults. Changes take effect after
an app restart (client.js edits are hot-delivered via HMR while developing).

### Limitations

- Queue detection assumes serial-pool semantics; the parallel-engine grace
  (20 s behind a streaming holder) suppresses the common prefill false
  positive, but a genuinely queued request-tail session is then marked only
  after the grace expires.
- The marker reads another plugin's row DOM and overrides the native spinner
  CSS — there is no slot for the leading status cell (documented deviation).
  A DSH UI redesign may require updating the DOM contract (`data-row-key`,
  first-cell span, `[data-state="ongoing"]`).
- The ⏳ glyph renders with the system emoji font; the pause bars are a
  theme-independent fixed-color SVG.

Maintainer docs: [DEVELOPMENT.md](DEVELOPMENT.md).

---

## Русская версия

Заменяет нативный спиннер в строках сессий сайдбара честным маркером для двух
состояний ожидания: сессия в очереди за потоком модели и сессия на
самостоятельной паузе ради фоновой задачи.

### Цель

В сайдбаре DSH сессия, run которой активен, но не выдаёт вывод, сохраняет
нативный спиннер — неотличимо от реальной работы. Плагин маркирует два
состояния ожидания в левой статус-ячейке строки:

- **queue** — движок сессии занят другой сессией (серийный пул): песочные
  часы ⏳;
- **self-pause** — сессия зарегистрировала фоновую задачу и ждёт её
  завершения: пауза-бары.

Активно работающие сессии (стрим, tool-вызовы, thinking/prefill) и idle
сохраняют нативный спиннер.

### Как работает

- Клиентский watcher удерживает event source каждой running-сессии и
  пересчитывает состояние каждые 2 с; движок-агностично, изменения в ядре DSH
  не нужны.
- События `queued` в DSH нет, поэтому состояние выводится из типа tail-события,
  тишины и стража занятости (другая сессия стримит или затихла раньше —
  семантика серийного пула). Хвосты ожидания очереди (`user/message`,
  `step/start`, `request/header`, `request/context`, …) помечаются через 3 с
  тишины; остальные — через 30 с; `turn/end` не помечается никогда.
- Страж параллельного движка: сессия на хвосте запроса (`request/header`,
  `request/context`) за стримящимся держателем обычно префиллится, а не стоит
  в очереди, поэтому ждёт 20 с льготного периода; за молчащим старым
  держателем действует быстрый порог 3 с.
- Self-pause: хвост `job/registered` плюс 10 с льготного периода.
- Рендер: tagger в trailing-слоте ставит на строку
  `data-dsh-session-queue-marker="<kind>"`; инжектированный CSS скрывает
  спиннер и рисует маркер (queue → эмодзи ⏳; job → вручную уложенные SVG
  пауза-бары, тёплый акцент, читаемы на светлой и тёмной темах).
- Ноль зависимостей; на диск ничего не пишется.

### Установка

Нужен DSH ≥ 0.3.0 (клиентский бандл). Установите из этого репозитория:

- GUI: **Настройки → Плагины** → установка из спека:
  `github:nuoiosa/dsh-session-queue-marker`
- Агент: `plugin_manager install_bundle target="github:nuoiosa/dsh-session-queue-marker"`
- npm: `plugin_manager install_bundle target="@nuoiosa/dsh-session-queue-marker"`

Без настроек: устанавливается включённым по умолчанию. Изменения вступают в
силу после перезапуска приложения (правки `client.js` доставляются по HMR в
разработке).

### Ограничения

- Детекция очереди предполагает семантику серийного пула; льготный период
  параллельного движка (20 с за стримящимся держателем) гасит типичный ложный
  ⏳ в префилле, но реально стоящая в очереди запросная сессия помечается
  лишь по истечении льготного периода.
- Маркер читает DOM чужой строки и переопределяет CSS нативного спиннера —
  слота для левой статус-ячейки не существует (задокументированное отклонение).
  Редизайн UI DSH может потребовать обновления DOM-контракта (`data-row-key`,
  span первой ячейки, `[data-state="ongoing"]`).
- Глиф ⏳ рисуется системным emoji-шрифтом; пауза-бары — SVG фиксированного
  цвета, не зависящий от темы.

Документация для сопровождающих: [DEVELOPMENT.md](DEVELOPMENT.md).
