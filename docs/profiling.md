# Profiling and tracing

How to answer "why is X slow?" and "why is this mark here?" in this repository. Four tools, in the order to reach
for them:

1. **Traces** say how many draws something made and what each cost, by stage.
2. **Observe events** say what happened inside the work: each layout pass's boxes, the look rule that styled a mark,
   the kernel's slices, what a fiber waited on, one wide event per draw.
3. **CPU profiles** say which functions the time went to.
4. **Microbenchmarks** time one stage on one input, to compare before and after.

Everything here is off unless asked for. With no knob or flag set, no tracer is installed, no telemetry code is
loaded, and the library's events cost one comparison at each place they would be made.

## The switches

One set of environment variables turns telemetry on in every runtime.

| Variable             | What it does                                                                                                                                                     |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ED_OTLP_URL`        | Send traces to an OpenTelemetry collector at this URL. `config` reads the standard `OTEL_EXPORTER_OTLP_*` instead.                                               |
| `ED_OTLP_FORMAT`     | How OTLP is encoded: `json` (the default) or `protobuf`.                                                                                                         |
| `ED_DEVTOOLS_URL`    | Send traces to Effect DevTools at this WebSocket URL.                                                                                                            |
| `ED_LOG_FORMAT`      | `json`, `logfmt` or `pretty`: each log line on stderr, with the trace and span it was written in, in place of Effect's console logger.                           |
| `ED_RUNTIME_METRICS` | `1`: the fiber runtime's own metrics too.                                                                                                                        |
| `ED_METRICS`         | Write the metrics as OpenMetrics text to this file when the run ends, with exemplars.                                                                            |
| `ED_SPAN_LOG`        | Write every span as a JSON line, for `effect-diagram dev`. A folder, or `1` for `.cache/telemetry`.                                                              |
| `ED_SPAN_LOG_MAX`    | The most UTF-8 bytes one process's log holds (`512MiB`). Spans past it, and spans that end faster than they are written (65,536 waiting), are counted, not kept. |
| `ED_OBSERVE`         | Keep the run's trace as it happens: its spans and the events of these categories (`pass,match`, `all`; `1`: `flight`).                                           |
| `ED_BUNDLE`          | Write that trace as a bundle when the run ends: a file, or a folder (`1` for `.cache/telemetry`).                                                                |
| `ED_FIBERS`          | `1`: each fiber's start, waits and end, as `fiber` events.                                                                                                       |
| `ED_WATCHDOG_MS`     | When no fiber starts, waits, wakes or ends for this long, print every fiber and its stack, and keep it by the bundle.                                            |
| `ED_SCHEMA_JIT`      | `1`: compile the dev tools' decoders ahead. `effect-diagram dev` reads it too.                                                                                   |

The first six are the published command's own knobs; the command sends a collector traces, metrics and logs. The dev
runtimes read `ED_OTLP_URL`, `ED_DEVTOOLS_URL`, `ED_METRICS` and the seven below them, and send a collector traces
alone, as OTLP JSON. They don't read `ED_OTLP_FORMAT`, `ED_LOG_FORMAT` or `ED_RUNTIME_METRICS`. `ED_METRICS` writes
different metrics in each (see [Metrics](#metrics)).

In the command, each exporter is added over the one before, and none takes another's place: the log format, then
OTLP, whose logger is added beside the format's, then DevTools, whose tracer wraps OTLP's so both get every span,
then the metrics file and the capture. `ED_LOG_FORMAT` takes the place of Effect's console logger only: Effect's
`tracerLogger` stays, so each log line is still an event of its span, and a span sent carries its log lines.

The dev runtimes post to a collector through a circuit breaker. Three failed posts in a row (no answer in 10 s, a
refused connection, HTTP 5xx or 429) open it: posts are refused at once for a second, then a probe is let through; the
wait doubles up to a minute, or is what the collector's `Retry-After` asks. Each change is said on stderr. Up to
1,048,576 spans wait to be sent; more are dropped and counted (`otlp: N spans dropped, not sent`). With
`ED_OTLP_URL=config`, that queue length is the default the `OTEL_BSP_MAX_QUEUE_SIZE` and `OTEL_BLRP_MAX_QUEUE_SIZE`
variables override.

| Runtime                                       | How it is wired                                                           | Service name            |
| --------------------------------------------- | ------------------------------------------------------------------------- | ----------------------- |
| The command (`effect-diagram`)                | `apps/cli/src/telemetry.ts`; also `--otlp[=url]` and `--devtools[=url]`   | `effect-diagram`        |
| Bench scripts (`soak`, `measure`, `ready`, …) | `bench/lib/host.ts` provides `apps/cli/src/dev/telemetry.ts`              | `effect-diagram-bench`  |
| Tests under vitest                            | `apps/cli/test/dev/setup.ts`, a setup file loaded only when a knob is set | `effect-diagram-vitest` |

```sh
# A soak run, traced to gpu's Jaeger and to a span log
ED_OTLP_URL=http://127.0.0.1:14318 ED_SPAN_LOG=1 bun run soak --seeds 1 --from 910001 --types packet,usecase

# One test file (vitest needs the login shell's Node)
bash -lc 'ED_OTLP_URL=http://127.0.0.1:14318 bunx vitest run packages/effect-diagram/test/laws/toy.test.ts'

# The command
ED_OTLP_URL=http://127.0.0.1:14318 bun apps/cli/bin/effect-diagram.ts draw flow.mmd
```

`bun run soak` runs its checks with `--conditions=@effect-diagram/source`, so on the packages' TypeScript; a script run
without that condition runs the packages' `dist`, so run `bun run build` after changing a package. Each check (a type
over a few seeds) is a process of its own (`bench/soak/check.ts`), which takes the knobs, so a soak writes a span log
or a bundle a process: name a folder for `ED_BUNDLE`, not a file.

## What a trace holds

The library already makes the spans; telemetry only installs a tracer to receive them.

| Span                       | Attributes               | Meaning                                                                         |
| -------------------------- | ------------------------ | ------------------------------------------------------------------------------- |
| `effect-diagram/law`       | `law`, `seed`, `type`    | One law checked over its models.                                                |
| `effect-diagram/law/model` | `run`                    | One model checked. `run` counts from 0 over given, generated and shrunk models. |
| `effect-diagram/draw`      | `type`, `width`, `marks` | One draw, and how many marks its scene holds.                                   |
| `effect-diagram/measure`   |                          | Preparing the text measure for the look.                                        |
| `effect-diagram/layout`    |                          | One fitting pass: the type's layout and the fit to the width.                   |
| `effect-diagram/engine`    |                          | A graph placed by an engine of your own, or a solver.                           |
| `effect-diagram/paint`     |                          | Finishing the scene: styles, lint, bounds.                                      |
| `effect-diagram/check`     |                          | Salvaging unknown input (`drawUnknown`).                                        |

Every span under a law also carries that law's `law`, `seed`, `type` and `run`, so a draw can be found by the law
that asked for it.

Under vitest (`apps/cli/test/dev/setup.ts`), each test body of `@effect/vitest`'s `it.effect`, `it.live`, `it.layer`
and `layer(...)` runs with the telemetry: its tracer, the capture's sink (`Observe.Current`), its loggers and error
reporters where the test gives none of its own, and the fibers' supervisor. Each test is a root span named for its
describes and its name (`render > draws a packet`), with the attributes `test` and `file`, so tests run at once each
keep their own trace. A failure a test ends in is reported, so the capture keeps it and freezes there. A plain `it`
that runs an effect itself (`Effect.runPromise`) traces with the telemetry's tracer for the file's length; each of
its spans with no parent goes under a span named for the test, and plain tests run at once share the span of whichever
began last. Spans are timed by the wall clock, since `it.effect` runs on a test clock that stands still. What the
knobs ask to be written is written after the file's last test.

## Observe: the library's events

Spans say how long; events say what happened. `effect-diagram/Observe` (`@effect-diagram/doc/Observe` inside the
packages) is the contract every package reports into. A sink takes the events of the categories its mask holds:

| Category      | Events                                                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------------- |
| `pass`        | Each layout pass's and fitting rung's boxes, routes and moves: what `slice` and the scrubber read.      |
| `match`       | Look rules matched, missed and overridden, and which rule gave a mark each property.                    |
| `cache`       | Hits, misses, stores, evictions and clones of the visual's, the solver's and the assets' caches.        |
| `kernel`      | The kernel's slices: units, wall time, the quantum, overruns.                                           |
| `solver`      | Engine and solver rounds and their measure (crossings, stress, residual), detours and their tries.      |
| `interactive` | Drag and motion frames, board commits, event log syncs.                                                 |
| `fiber`       | Fibers, scopes and their finalizers.                                                                    |
| `wide`        | One event per unit of work, with every field it knows: a draw, a commit, a drag session, a law's model. |
| `log`         | Log lines, each with the trace and span it was made in.                                                 |

`flight` is kernel, interactive, fiber, wide and log: the cheap categories, at most an event a slice, a frame or a
unit of work. `all` is every category.

The sink in effect is `Observe.Current`, unset unless a host provides one. Work reads it once where it starts and makes
an event only when there is a sink and it takes the category, so with none a draw allocates nothing more. A flight
recorder keeps the last events in constant memory, and a tail trigger can freeze it:

```ts
import * as Observe from "effect-diagram/Observe"

const recorder = Observe.ringBuffer({ mask: Observe.FLIGHT }) // the last 4096 events
const drawn = program.pipe(Observe.withSink(recorder)) // or Observe.layer(recorder)
// later: recorder.snapshot(), Observe.slice, Observe.matchStats, Observe.toPerfetto, Observe.toSpeedscope
```

A recording's entries are read with the functions beside it:

- `Observe.slice(entries, target)` walks back from a mark to its causes: the passes, rungs, engine rounds, look rules,
  detours and caches behind it, back to the draw and the model's parts. The target is a mark's id, a part's JSON
  Pointer (`/nodes/a`, with `~1` and `~0` unescaped) or a part's key (`nodes/a`). To slice many targets of one
  recording, make its causal graph once with `Observe.causalIndex(entries)` and pass that in place of the entries.
- `Observe.matchStats` gives the look rules' and the caches' leaderboards, `Observe.passFrames` each pass with its
  boxes' moves, and `Observe.openScopes` the scopes `Observe.trackScope` saw open and never close, paired by their
  `id`.
- `Observe.assertTrace(entries, rules)` says which rules a trace breaks: a test's check that a repaint ran no layout,
  or that a second draw hit its cache.

Work that is an Effect is told by `Observe.told`, in ms by the fiber's clock, whatever clock the sink keeps.
Plain code that times its own work reads `Observe.clockOf(sink)`. It is a duration clock, in ms from an arbitrary
origin, so only the difference of two readings means anything: the live monotonic clock (`performance.now()`) when
the sink keeps the live clock or none, and the sink's own clock otherwise (a `TestClock` in tests). `Sink.now` is the
clock a recorder stamps what it keeps with, in ms since the epoch. A sink may also have `freeze`, which stops it
keeping what it is handed: `Observe.flightRecorderErrorReporter({ freeze: true })` calls it on a failure, through
`Observe.withMask` and any sink that wraps another (`bind`, `narrow`, `tee`).

What it costs is measured by `bench/micro/observe.bench.ts` (see [Microbenchmarks](#microbenchmarks)).

## Capturing a run

The command keeps a run's trace in memory as it happens (`Observe.makeCapture`: the spans that end, the events under
each, the log lines) and writes it when the run ends, after a failure or an interrupt too. An observed command runs in
`Effect.withErrorReporting`, so a failure it ends in is kept as a `Failure` entry and freezes the recorder: what led
to it is what is written.

```sh
# Every category, to effect-diagram.trace.ndjson
effect-diagram --observe draw flow.mmd

# The cheap categories, as a bundle at a path, and the same trace for ui.perfetto.dev
effect-diagram --observe=flight --flight-recorder=run.ndjson --perfetto=run.json draw flow.mmd
```

- The flags may go anywhere before a `--`. `--observe` takes category names after `=` (`pass,match`, `flight`,
  `all`); with none, or an empty value, it keeps every category. A name it does not know stops the command before
  anything runs, with one line on stderr and exit code 1:
  `effect-diagram: --observe: unknown categories bogus: name some of pass, match, …`.
- `--observe` or `--flight-recorder` writes the bundle, to `effect-diagram.trace.ndjson` unless
  `--flight-recorder=<file>` names another. `--perfetto` writes the Chrome trace, to `effect-diagram.perfetto.json`
  unless `--perfetto=<file>` names another. Both together write both; `--perfetto` alone writes only the Chrome
  trace. Given without `--observe`, either keeps every category.
- Each file is written whole: beside it first, then moved over it. A bundle line longer than 16 MiB is left out and
  counted in the footer's `dropped`.
- The bundle's `meta` holds the command's arguments, how the run ended, and the clock anchor that lines a CPU profile
  up with the spans (see [A profile over a run's spans](#a-profile-over-a-runs-spans)).
- One line on stderr says what was kept and where:
  `observe: 212 spans, 3480 events (12 lost), frozen at a failure in effect-diagram.trace.ndjson`.

The dev runtimes do the same under `ED_OBSERVE` and `ED_BUNDLE`, with the same clock anchor. A folder gets one bundle
per process, `<service>-<run>-<pid>.ndjson`. Under vitest each test file writes its own, the file's path (each `/`
as `-`) before the extension: `<service>-<run>-<pid>.<test-file>.ndjson` in a folder, `<name>.<test-file>.ndjson`
beside a file named. They keep only sampled spans, and decode a library event a span was given (`ed.obs.<Tag>`) only
when the capture takes its category. A failure the runtime reports freezes the recorder; the first defect also
writes `repro-<pid>.zip` (`repro-<pid>.<test-file>.zip` under vitest) in the bundle's folder.

```sh
# A traced soak slice, with each fiber's waits and a hang watchdog
ED_OBSERVE=all ED_BUNDLE=1 ED_FIBERS=1 ED_WATCHDOG_MS=30000 bun run soak --seeds 1 --from 910001 --types packet
bun run devtools anomalies
```

`ED_WATCHDOG_MS` dumps every fiber and its stack on stderr and in `hang-<pid>.txt` in the bundle's folder
(`.cache/telemetry` without `ED_BUNDLE`) when no fiber starts, waits, wakes or ends for that long; at most 3 dumps in
any minute, and a line saying so past them. It runs on the program's own event loop, so it finds fibers that wait
forever (a deadlock, a deferred never completed, I/O that never answers) but not code that never yields: a synchronous
stall holds the loop, and no dump is made. A profiler finds those (see [CPU and heap profiles](#cpu-and-heap-profiles)).

## Jaeger

gpu runs a Jaeger at `http://127.0.0.1:14318` (OTLP in) and port 16686 (the UI). Run `dev-url 16686` for the link to
open on the Mac. It is shared with other projects: don't restart or reconfigure it.

- It keeps traces in memory and takes only traces, which is why the dev runtimes send only traces.
- The command sends metrics and logs as well, so against this Jaeger it warns once that `/v1/metrics` answered 404.
  The traces still arrive.
- A law over 50 models is a trace of a few thousand spans. A full soak seed is several hundred thousand spans, so
  narrow a traced run with `--types` and `--runs`, or use the span log instead.
- `effect-diagram dev` reads traces back from Jaeger's query API at `http://127.0.0.1:16686` (the `jaeger:` and
  `trace:` sources below). `ED_JAEGER_URL` names another.

## Effect DevTools

`ED_DEVTOOLS_URL=ws://localhost:34437` sends spans to the server that the Effect VS Code extension runs. That server
listens wherever the extension runs:

- **Remote-SSH into gpu:** the extension runs on gpu, so the default URL works.
- **An editor on the Mac:** forward the port first with `ssh -R 34437:localhost:34437 gpu`, then use the default URL.

Nothing listens on 34437 on gpu by default.

## The dev tools: `effect-diagram dev`

The dev tools are subcommands of the command itself, under `dev`. They live in `apps/cli/src/dev/`, which is not in
the package's `files`: the published command has no `dev`. In the repository, `bun run devtools` is
`bun apps/cli/bin/effect-diagram.ts dev`.

`ED_SPAN_LOG` writes each span that ends as one JSON line, with the log lines made inside it. Each run gets a folder
of its own, with one file per process: `.cache/telemetry/<service>-<run>/<pid>.jsonl`. `ED_BUNDLE` and the command's
`--flight-recorder` write a trace bundle: the spans and the events filed under them. The questions are asked of
either:

```sh
bun run devtools logs                     # the runs there are, the latest first
bun run devtools laws                     # each law's cost: models, draws per model, ms per draw, by stage
bun run devtools count --by name,type     # totals by any fields
bun run devtools list --name draw --where type=packet --where law=fitSound --sort slowest --limit 5
bun run devtools get --index 3769         # one span, its log lines, and the spans under it
bun run devtools diff --before <run> --after <run> --by name,type
bun run devtools anomalies                # what is worth a look, the worst first
bun run devtools slice --from run.ndjson --target /nodes/api
bun run devtools list --help              # every flag of a question
```

| Question        | What it answers                                                                                            |
| --------------- | ---------------------------------------------------------------------------------------------------------- |
| `logs`          | The runs there are, the latest first: each a source the others take as `--from`.                           |
| `laws`          | Each law's cost by type: models, draws per model, a draw's time and its stages.                            |
| `count`, `list` | The spans a filter picks: totalled by fields, or a page of them.                                           |
| `get`           | One span by index, with its log lines and the spans under it.                                              |
| `diff`          | Two runs by fields, with Mann-Whitney U, Cliff's delta and a bootstrap interval to tell change from noise. |
| `slice`         | Why a mark is where it is and looks as it does: its causes, back to the model's parts.                     |
| `passes`        | Each layout pass and fitting rung, its boxes and how far they moved.                                       |
| `match-stats`   | Each look rule's matches, misses and overrides, and each cache's hit rate.                                 |
| `critical-path` | The chain of spans that bounds the run's time, through parents and span links.                             |
| `fibers`        | Fibers' waits, deadlocks, unjoined defects, starvation (`ED_FIBERS=1`).                                    |
| `wide`          | The wide events, one per unit of work.                                                                     |
| `anomalies`     | Slow spans by robust z-score, failures, overruns, dropped frames, collapsing caches, change points.        |
| `flamegraph`    | Where the time went, span by span: a tree, folded stacks, SVG or speedscope; differential with `--diff`.   |
| `perfetto`      | The run as a Chrome trace for ui.perfetto.dev, with flow arrows and counter tracks.                        |
| `repro`         | One zip to attach to an issue: the bundle, its Perfetto, speedscope and Jaeger forms, CSVs, the report.    |

- A question that names no `--from` is asked of the latest run. `diff` takes two runs instead: `--before` and
  `--after`.
- `--from` takes a bundle (`.ndjson`, `.json`, `.bin`), a span log (`.jsonl`) or a folder. A folder is every span log
  and bundle under it (a `.json` only if it reads as a bundle), read as one run. When its files come from more than
  one process (`meta.pid`), each fiber id is qualified by its process (`123:#3`), so two processes' fibers never meet.
- `--from` also takes `jaeger:<service>` (a service's latest 20 traces of the last hour in Jaeger;
  `jaeger:<service>?limit=50&lookback=6h` asks for others) and `trace:<id>` (one trace). This is how the command's own
  traces are read. The id must be a plain id: no `/`, `\`, `?`, `#`, whitespace or `..`. `laws`, `count`, `list` and
  `get` also take the source as `--log`, the name the `ed_spans_*` tools gave it.
- The span filters are `--name`, `--where key=value` (repeat it for more), `--min-ms`, `--failed`, `--logged` and
  `--trace`.
- A field of a question is a flag of its name (`minMs` is `--min-ms`). A switch is true as `--failed` and false as
  `--no-failed`. A whole number (`--limit`, `--depth`, `--width`) is 0 or more. A list is comma-separated, and
  `--by ""` names no field, which totals by `name`. A `--where` pair needs a key and a value.
- `--json` prints the answer as JSON.
- `ED_SCHEMA_JIT=1` compiles the bundle codecs before the first read. A value that is not a boolean is an error.

Each question is defined once, in `apps/cli/src/dev/questions.ts`, with a Schema for what it takes and gives. Its
flags are read off that Schema, and so are the MCP tools and the workbench's API, so the three answer alike.
`effect-diagram dev mcp` serves the questions to an agent over stdio as `ed_obs_<question>` (`ed_obs_critical_path`),
and `logs`, `laws`, `count`, `list`, `get` and `diff` also as `ed_spans_<question>`. Every answer is bounded by a
limit, so a log of a million spans can be asked about; `more` counts the rows left out.

Each question says what answering it writes, and its MCP tool's hints follow. `repro` always writes a file:
`repro-<run>.zip` in the working directory, unless `--out` names another. `perfetto` and `flamegraph` write the file
`--out` names, and answer with the text when given none. The rest write nothing and are marked read-only. Every tool
is marked idempotent and closed-world.

```json
{
  "mcpServers": {
    "effect-diagram-devtools": { "command": "bun", "args": ["apps/cli/bin/effect-diagram.ts", "dev", "mcp"] }
  }
}
```

### The workbench: `dev viz`

```sh
bun run devtools viz --from run.ndjson --port 24817            # prints its address, and the Mac's from dev-url
bun run devtools viz --from before.ndjson --against after.ndjson --port 24817
bun run devtools viz --from run.ndjson --html report.html      # one standalone file, nothing served
```

The page scrubs a run's passes box by box, with their moves and detour rays, and slices any mark clicked. It also
shows the anomalies, the match-stats and cache leaderboards, the critical path, the flamegraph and, with `--against`,
an A/B view of two runs. Its report slices every mark from one causal index of the run (`Observe.causalIndex`).

`--from` is the run the page shows, and A of the A/B view; `--against` is B. A change is read from A to B: the
comparisons' change and verdict, the reports' diff, and the differential flamegraph (red where B took longer). `diff`
asked of the server reads `--from` as its `--before` and `--against` as its `--after`. So for a fix, give the run
before it as `--from` and the run after it as `--against`.

| Route                    | What it answers                                                                                                |
| ------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `GET /`                  | The page, with the run's report inlined. `?from=` and `?against=` name other runs.                             |
| `GET /api/questions`     | Every question: its name, what it answers, its route, what it writes, its MCP tools, its fields' JSON Schema.  |
| `GET /api/report`        | The page's report as JSON, for `?from=` and `?against=` as `/` takes them.                                     |
| `GET /api/<question>`    | A question's answer as JSON, its fields as query parameters (`?from=…&limit=5`). `repro` answers with its zip. |
| `GET /api/live`          | A bundle being written (`?from=<file.ndjson>`), tailed as Server-Sent Events.                                  |
| `GET /metrics`           | The process's metrics as Prometheus text.                                                                      |
| `POST /otlp/v1/<signal>` | Under `--otlp-proxy <url>`: OTLP a browser exports, passed on to the collector at `<url>`.                     |

A question's fields default to the server's runs: `from` to `--from`, and `diff`'s `before` and `after` to `--from`
and `--against`. A parameter given empty counts as not given. A field is named as the flag is or as the field is
(`min-ms` or `minMs`). Every JSON answer and the page carry a strong ETag (the SHA-256 of the body) and answer a
matching `If-None-Match` with 304; `*` alone matches any.

A `GET` never writes a file. A question that writes one refuses `out` with a 400, and `GET /api/repro` answers with
the zip as a download (`repro-<run>.zip`), written nowhere. To write the file, ask the command.

A question that cannot be answered is an RFC 9457 problem (`application/problem+json`): 400 for its input, 403 for a
path the workbench may not read, 404 for its source or an unknown question, and 405, with `Allow`, for a method the
path does not take. A failure is a 500 whose detail says only that it failed: its cause is on the server's stderr. A
source's read is kept two seconds, so the page and the questions it asks read a large bundle once. Each answer is
counted in `effect_diagram_workbench_answers`, by question and outcome.

The server binds `127.0.0.1`. Give it a port in the range the Mac mirrors (1024–32767): the default, `0`, picks any
free port, which may fall outside it. It prints the Mac's link when `dev-url` gives one, and why not otherwise.
Ctrl+C stops it within a second, live tails and all.

It answers only this machine and its mirror on the Mac:

- The `Host` must be `localhost`, `127.0.0.1`, `[::1]`, `dev-https.test` (the Mac's mirror) or a name given with
  `--allow-host <name>`, on any port. Another is refused (403); one that is no host name is a 400.
- An `Origin` of another host is refused (403). So is a request with `Sec-Fetch-Site: cross-site`, unless it is a
  top-level navigation (a link followed: a `GET` or `HEAD` with `Sec-Fetch-Mode: navigate` and
  `Sec-Fetch-Dest: document`) or an OTLP export to `/otlp/*` from an allowed origin.
- A path a request names (`from`, `against`, `log`, `diff`, `before`, `after`, `folder`, `cpuProfile`, `heapProfile`)
  is resolved through every link and must lie under a folder the workbench may read: `.cache/telemetry`, the folder of
  `--from` and of `--against`, and each `--allow-dir <folder>`. Another is refused (403); a path holding NUL is a 400.
  A `jaeger:` or `trace:` source is no path, and passes. Both flags may be repeated.
- Every response carries a Content-Security-Policy that runs the page's one inline script by its SHA-256, allows
  inline styles (the page's and the flamegraph's) and loads nothing from elsewhere (`default-src 'none'`,
  `connect-src 'self'`, `frame-ancestors 'none'`). It also carries `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY` and `Referrer-Policy: no-referrer`. A report written with `--html` holds the policy in a
  `<meta>` element, with `connect-src 'none'` and no `frame-ancestors`, which a `<meta>` cannot set. `--html` makes
  the file's folder.
- The page puts a run's text in as text. The flamegraph's SVG is rebuilt element by element through an allowlist, its
  ids prefixed per drawing, and its `<style>` kept only when every rule is scoped to `.ed-flame`.

`--otlp-proxy <url>` passes `POST /otlp/v1/traces`, `logs` and `metrics` on to the collector, with CORS for the allowed
origins and their `OPTIONS` preflights. The server makes no span for `/metrics`, `/api/live` or `/otlp/*`.

`/api/live` sends each line of the bundle as an event named for its case (`header`, `span`, `entry`, `footer`, or
`invalid`), whose id is the byte offset just past it. It starts at the `Last-Event-ID` a browser reconnects with, else
at `?at=<bytes>` or `?at=start`, else at the bundle's end. An `at` that is not a whole number of bytes is a 400; such a
`Last-Event-ID` is ignored. An offset past the end starts over at 0, and one inside a line at the line's start. It
looks every 250 ms and reads at most 1 MiB a look. A line longer than 16 MiB is passed over whole. A bundle that shrank
or was replaced (a new inode: an atomic rename) is read again from 0. The page of a live bundle says where its read
ended (`<body data-live-at="<bytes>">`) and tails from there, so it misses no line. It keeps the newest 1,000 passes,
shows the newest 50 lines, draws at most once a frame, and passes over a line that is not JSON.

### Reading `laws`

| Column                         | Meaning                                                                         |
| ------------------------------ | ------------------------------------------------------------------------------- |
| `ms`, `models`, `ms/model`     | The law's whole time, the models it checked, and the mean per model.            |
| `draws`, `draws/model`         | How many draws the law made, in all and per model.                              |
| `ms/draw`, `p50`, `p95`, `max` | One draw's time. A mean far above the median means a few large models dominate. |
| `marks`                        | The mean marks in a scene drawn.                                                |
| `layout`, `paint`, `measure`   | The draws' time by stage, in all.                                               |
| `other`                        | The law's time outside draws: generating models, comparing scenes, motion.      |

For example, packet against usecase on seed 910001 at 50 runs:

| type    | law      |     ms | draws/model | ms/draw |   p50 |   p95 | marks | layout |  paint |
| ------- | -------- | -----: | ----------: | ------: | ----: | ----: | ----: | -----: | -----: |
| packet  | fitSound | 6912.7 |        17.0 |   7.679 | 0.044 |  73.5 |  2351 | 3286.5 | 3324.2 |
| usecase | fitSound |  381.5 |        17.0 |   0.388 | 0.137 | 1.771 |    23 |  261.7 |   40.3 |

Both make 17 draws per model, so packet's cost is per draw. Its median draw is faster than usecase's; a few models
of about 35,000 marks take over 100 ms each and make up most of the total.

## Metrics

The telemetry counts in Effect's own `Metric`s, from the spans as they end. The library's code counts none of these.

| Metric                            | Labels         | Meaning                                                       | Made by          |
| --------------------------------- | -------------- | ------------------------------------------------------------- | ---------------- |
| `effect_diagram_span_ms`          | `span`, `type` | A histogram of each span's time, so of a draw and each stage. | Both             |
| `effect_diagram_draws_total`      | `type`, `law`  | Draws.                                                        | The dev runtimes |
| `effect_diagram_law_models_total` | `type`, `law`  | Models checked. Draws over this is the draws per check.       | The dev runtimes |
| `effect_diagram_scene_marks`      | `type`         | A histogram of the marks in each scene.                       | The dev runtimes |

`ED_METRICS=<file>` writes every metric the process holds as OpenMetrics text when the run ends: in the command,
`effect_diagram_span_ms` beside the metrics Effect and the library keep; in the dev runtimes, all four above too. The
command has no flag for it. Each bucket of `effect_diagram_span_ms` keeps an exemplar: the trace and span ids of the
slowest sampled span that fell in it, so the slow bucket names a trace to open. Each metric above keeps at most 256
label sets (`Observe.cardinalityGuard`); a value past them is recorded with every label `__other__`. The file is written
whole, or not at all: a file that cannot be written is said on stderr (`metrics: not written to <file>: <reason>`), and
the exit code is unchanged.

The command also sends its metrics to a collector when `ED_OTLP_URL` or `--otlp` names one, as OTLP, with no
exemplars. `ED_RUNTIME_METRICS=1` adds the fiber runtime's own metrics (`Metric.enableRuntimeMetricsLayer`) to what the
command exports and writes. The dev runtimes don't read it.

## CPU and heap profiles

```sh
# A bun script. --source runs the packages' TypeScript, so the profile names source lines.
# (A soak's checks are processes of their own: profile one, given its type, runs and seeds.)
bun run devtools profile run --source --name packet-soak -- bench/soak/check.ts packet 50 910001

# A vitest run: each worker is profiled
bun run devtools profile vitest --name toy -- packages/effect-diagram/test/laws/toy.test.ts

# The summary alone, of a file or a folder of profiles
bun run devtools profile top .cache/profiles/packet-soak --match packages/ --limit 15

# Serve one profile to a browser on the Mac
bun run devtools profile open .cache/profiles/packet-soak/<file>.cpuprofile
```

- Profiles land in `.cache/profiles/<name>/`, which git ignores.
- `--heap` adds a heap profile. Node's (the `vitest` verb) is a sampling profile with call stacks. Bun's is a heap
  snapshot of the live objects at exit, with no call tree.
- `--match packages/` leaves the runtime's frames out of the summary.

- `open` prints a speedscope link and the route into Chrome DevTools (Performance → Load profile).

The summary has two tables. **Self** is the time in a function's own code: look here for a hot loop. **Inclusive**
adds everything the function called, with recursion counted once: look here for which part of the pipeline the time
is under.

Line numbers are the runtime's. Bun's are within a line or two of the TypeScript; under vitest they are lines of the
transformed module, tens of lines before the source. Function names are exact in both.

### A profile over a run's spans

```sh
# Each span's CPU samples and the functions they were taken in, the most time first
bun run devtools flamegraph --from run.ndjson --cpu-profile .cache/profiles/packet-soak/<file>.cpuprofile

# The functions that allocated the most bytes of a sampling heap profile (Node's, from `profile vitest --heap`)
bun run devtools flamegraph --heap-profile .cache/profiles/toy/<file>.heapprofile --limit 20
```

`--cpu-profile` lays a V8 CPU profile over the run's spans: each sample goes to the innermost span open at its time,
counted up to that span's end, and each span that took samples is a row with the functions most of them were taken in. A
profile's clock is not the spans', so its times are moved by an offset. When the bundle's `meta` holds a clock anchor
(`clock.wallMs`, the spans' clock, and `clock.monotonicUs`, the profiler's, read at one moment), the offset is the
anchor's. Every bundle the command and the dev runtimes write holds one, and so does the dev runtimes'
`repro-<pid>.zip`. A bundle without one (an older one, or a span log) has the profile's start lined up with the run's
earliest span. Record the profile and the bundle in one run (a bench script under `profile run`, with `ED_BUNDLE` set)
so the two cover the same work.

`--heap-profile` needs no run. It takes Node's sampling heap profile; Bun's is a snapshot with no call tree, and is
refused. Give one of the two at a time; `--limit` bounds the rows (40), and `--out` writes the table to a file.

## Microbenchmarks

```sh
bash -lc 'bun run micro'
```

`bench/micro/draw.bench.ts` times `read`, `check`, `layout`, `paint` and the whole `draw` for each type, on a corpus
input and on generated models. Read the `mean` column.

| Variable                           | Meaning                                                                                           |
| ---------------------------------- | ------------------------------------------------------------------------------------------------- |
| `ED_BENCH_TYPES`                   | The types to time: a list, or `all`. The default is flowchart, sequence, pie, packet and usecase. |
| `ED_BENCH_MODELS`, `ED_BENCH_SEED` | How many generated models, and the seed they are drawn from.                                      |
| `ED_BENCH_MS`                      | How long each benchmark samples.                                                                  |

`bench/micro/gantt.bench.ts` times the longest schedule a Gantt chart can ask for, and `bench/micro/text.bench.ts` a
paragraph that changes its font at every character, at two lengths.

These complement the yardstick; they don't replace it. `bench/measure.ts` and `bench/budgets.json` still hold the
figures a release is checked against.

### What observing costs: `observe.bench.ts`

```sh
bash -lc 'bunx vitest bench --config bench/micro/vitest.config.ts bench/micro/observe.bench.ts -t overhead'
```

It times each type's corpus input in five modes:

| Mode        | What is in effect                                                                                    |
| ----------- | ---------------------------------------------------------------------------------------------------- |
| `off`       | No sink.                                                                                             |
| `flight`    | A flight recorder of the `flight` categories, kept across calls as a host keeps one.                 |
| `full`      | A recorder of every category.                                                                        |
| `capture`   | `Observe.layerCapture` of every category, spans too: what `--observe` keeps. Effect draws only.      |
| `capflight` | `Observe.layerCapture` of the `flight` categories: what `--observe=flight` keeps. Effect draws only. |

It times two forms: the plain stages, which are handed the sink and are called in a plain loop, and the whole Effect
draw, which reads the sink from `Observe.Current` and is awaited each call. Each test of each type makes its
recorders and runtimes afresh, so none times what another type left behind.

The "overhead" test runs every mode in rounds, a batch of calls at a time, and turns the order each round. The
warm-up rounds run first, alike, and are dropped. Each mode's batch is divided by the reference mode's batch of its
own round (`off` unless `ED_BENCH_AGAINST` names another), so load the round shares divides out. The figure is the
median of those ratios, with a 95% bootstrap interval. It also measures the bytes one call allocates: the heap in use
before and after a single call on a collected heap, the median of those calls the collector did not run in. That
needs the collector callable (`--expose-gc`, which `bench/micro/vitest.config.ts` gives the workers); without it the
rows say "bytes not measured". The results go to `bench/runs/observe.json`.

| Variable             | Meaning                                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------------------- |
| `ED_BENCH_TYPES`     | The types to time: a list, or `all`. The default is flowchart, architecture, c4, packet and sequence.   |
| `ED_BENCH_ROUNDS`    | The overhead rounds that count (40).                                                                    |
| `ED_BENCH_WARMUP`    | The warm-up rounds run before them and dropped (5).                                                     |
| `ED_BENCH_BATCH`     | The calls in a batch (25).                                                                              |
| `ED_BENCH_ALLOCS`    | The single calls of each mode whose allocation is measured (201).                                       |
| `ED_BENCH_MS`        | How long each benchmark of the `stages` and `draw` tests samples (1000).                                |
| `ED_BENCH_AGAINST`   | The mode every other is set against (`off`): any mode, such as a checkout's label.                      |
| `ED_BENCH_CHECKOUTS` | Other checkouts to time beside this one, `label=path,…`, each a mode of the stages' rounds (see below). |

The counts take whole numbers above 0; another value leaves the default.

Figures from gpu (61 rounds, the first dropped; Node 24): the median overhead over `off`, its interval, and the bytes
a call allocates beyond `off`.

| type         | off, stages | flight, stages             | full, stages   | off, draw | flight, draw               | full, draw    | capture, draw |
| ------------ | ----------: | -------------------------- | -------------- | --------: | -------------------------- | ------------- | ------------- |
| architecture |    0.202 ms | +1.1% [0.2, 3.4], +0.5 KB  | +11%, +48 KB   |  0.228 ms | +4.2% [2.0, 5.5], +3.0 KB  | +19%, +142 KB | +25%, +147 KB |
| c4           |    0.247 ms | +0.8% [−1.2, 3.0], +1.4 KB | +15%, +118 KB  |  0.266 ms | +3.3% [2.0, 4.4], +4.7 KB  | +25%, +203 KB | +29%, +207 KB |
| flowchart    |    0.857 ms | +0.7% [−0.1, 2.3], +0.5 KB | +16%, +254 KB  |  0.918 ms | +1.4% [−0.2, 3.8], +5.8 KB | +19%, +349 KB | +21%, +356 KB |
| packet       |    0.114 ms | +1.2% [0.1, 1.9], +2.9 KB  | +2.4%, +3.6 KB |  0.146 ms | +2.9% [1.2, 4.6], +4.9 KB  | +25%, +182 KB | +30%, +186 KB |
| sequence     |    0.782 ms | +0.8% [−4.6, 26], ±0 KB    | +7.2%, +90 KB  |  0.820 ms | +3.0% [−1.3, 23], +4.0 KB  | +12%, +225 KB | +14%, +229 KB |

- **Off** costs nothing measurable. Against the commit before the instrumentation, in processes that alternate: the
  yardstick's warm draw (`bench/measure.ts --only typeDraw` on Bun, five runs each) moved by −0.05% to +1.4% at the
  median, and the stages and the draw on Node by −2.2% to +2.1%, each inside its runs' own spread (2–8%). A call
  allocates what it did, within the spread of the measure (from 45 KB fewer to 8 KB more, of 0.4–2.7 MB, the sign
  changing from run to run). What is left when off is a read of the sink where a draw or a slice loop starts, and a
  comparison at each place an event would be made.
- **Flight** costs about 1% of the stages. A whole draw pays a further 3–8 µs for what only it records: its kernel
  slices, its wide event, and the trace and span ids they carry. That is 1.4% of a flowchart and 3–4% of the smallest
  corpus draws (0.15–0.27 ms). Sequence's intervals are too wide to say more than the median.
- **Full** and **capture** keep every pass's boxes and every rule decision: 7–30% and up to 360 KB a draw. They are
  for a run being investigated, not for always.

The recorders hold what a host keeps for good: 4096 events, and 1024 spans for the capture. Timing thousands of draws
into a capture as large as one run's would time the collector instead.

`ED_BENCH_CHECKOUTS=label=path,…` adds other checkouts to the stages' rounds, to set this code against the code before.
A checkout loaded beside this one runs as a second copy of the packages, which is slower than the first: so set the
code before against a second checkout of this commit, never against `off`, in two runs, one with the checkouts named
in the other order (the file's header shows how). The middle of the two overheads is the difference: what the order
gives a copy in one run, it takes from it in the other. This checkout itself is refused as a side. Processes that
alternate are the surer test: `bench/measure.ts` with `--worktree`, or one process for each checkout.

## Phase-4 additions (`v3/en-3.0`)

- **Tail-trigger knobs:** `ED_FREEZE_ON_LINT=1`, `ED_FREEZE_ON_JANK_MS=<ms>`, `ED_FREEZE_ON_SKEW_MS=<ms>`,
  `ED_FREEZE_ON_LATENCY_MS=<ms>`, and `ED_FREEZE_ON_P99=1` freeze the flight recorder when the corresponding condition
  fires and record the reason in bundle `meta.triggerReason`.
- **Bundle breadcrumbs & metrics:** Unended spans stay in `TraceBundle.breadcrumbs`, host metric readings stay in
  `TraceBundle.metrics`, and `CorrelatedLine` carries `subsystem`.
- **Host OTLP exemplars:** With `--otlp` / `ED_OTLP_URL=<url>`, span duration histogram exemplars (`Observe.otlpJson`)
  are posted to `/v1/metrics` on flush unless `ED_OTLP_EXEMPLARS=0`.
- **New `dev` commands / MCP tools:**
  - `dev store` (`ed_obs_store`): incremental `.index.json` index and query over trace bundles.
  - `dev repro-run` (`ed_obs_repro_run`): deterministically re-runs a captured reproducer bundle/zip under `TestClock`
    and compares problems/digests.
  - `dev geometry-diff` (`ed_obs_geometry_diff`): visual box diff between passes or runs via `Observe.geometryDiff`.
  - `dev flamegraph --cpu-profile / --heap-profile --stitch`: decodes V8 and JavaScriptCore (`bun:jsc`) CPU & heap
    profiles and stitches them onto spans.
- **Workbench views:** Toggleable R-tree spatial bounds, clickable problem pins (including located `scene/lint`,
  `scene/overlaps`, and `scene/legible` findings), lint scrubber stage, pass-to-pass & A/B visual geometry diff
  vectors, subsystem/fiber swimlanes (with hung-span breadcrumbs), convergence curves, and root `seed` slice steps.
