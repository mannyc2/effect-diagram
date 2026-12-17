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

| Variable             | What it does                                                                                                           |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `ED_OTLP_URL`        | Send traces to an OpenTelemetry collector at this URL. `config` reads the standard `OTEL_EXPORTER_OTLP_*` instead.     |
| `ED_OTLP_FORMAT`     | How OTLP is encoded: `json` (the default) or `protobuf`.                                                               |
| `ED_DEVTOOLS_URL`    | Send traces to Effect DevTools at this WebSocket URL.                                                                  |
| `ED_LOG_FORMAT`      | `json`, `logfmt` or `pretty`: each log line on stderr, with the trace and span it was written in.                      |
| `ED_RUNTIME_METRICS` | `1`: the fiber runtime's own metrics too.                                                                              |
| `ED_METRICS`         | Write the metrics as OpenMetrics text to this file when the run ends, with exemplars.                                  |
| `ED_SPAN_LOG`        | Write every span as a JSON line, for `effect-diagram dev`. A folder, or `1` for `.cache/telemetry`.                    |
| `ED_SPAN_LOG_MAX`    | The most one process's log holds (`512MiB`). Spans past it are counted and reported.                                   |
| `ED_OBSERVE`         | Keep the run's trace as it happens: its spans and the events of these categories (`pass,match`, `all`; `1`: `flight`). |
| `ED_BUNDLE`          | Write that trace as a bundle when the run ends: a file, or a folder (`1` for `.cache/telemetry`).                      |
| `ED_FIBERS`          | `1`: each fiber's start, waits and end, as `fiber` events.                                                             |
| `ED_WATCHDOG_MS`     | When no fiber starts, waits, wakes or ends for this long, print every fiber and its stack, and keep it by the bundle.  |
| `ED_SCHEMA_JIT`      | `1`: compile the dev tools' decoders ahead.                                                                            |

The first six are the published command's own knobs; the command sends a collector traces, metrics and logs. The dev
runtimes read `ED_OTLP_URL`, `ED_DEVTOOLS_URL`, `ED_METRICS` and the rest, and send a collector traces alone.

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

`bun run soak` runs the packages' `dist`, so run `bun run build` after changing a package. A script run with
`bun --conditions=@effect-diagram/source` runs the TypeScript directly.

## What a trace holds

The library already makes the spans; telemetry only installs a tracer to receive them.

| Span                       | Attributes               | Meaning                                                                         |
| -------------------------- | ------------------------ | ------------------------------------------------------------------------------- |
| `effect-diagram/law`       | `law`, `seed`, `type`    | One law checked over its models.                                                |
| `effect-diagram/law/model` | `run`                    | One model checked. `run` counts from 0 over given, generated and shrunk models. |
| `effect-diagram/draw`      | `type`, `width`, `marks` | One draw, and how many marks its scene holds.                                   |
| `effect-diagram/measure`   |                          | Preparing the text measure for the look.                                        |
| `effect-diagram/layout`    |                          | One fitting pass: the type's layout and the fit to the width.                   |
| `effect-diagram/engine`    |                          | Graphs placed by an engine that waits, or by a solver.                          |
| `effect-diagram/paint`     |                          | Finishing the scene: styles, lint, bounds.                                      |
| `effect-diagram/check`     |                          | Salvaging unknown input (`drawUnknown`).                                        |

Every span under a law also carries that law's `law`, `seed`, `type` and `run`, so a draw can be found by the law
that asked for it.

Under vitest, each test is one trace: a span named for the test, with everything the test ran beneath it. Tests that
run concurrently share the span of whichever started last.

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
| `fiber`       | Fibers, pools and their waits, scopes and their finalizers.                                             |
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

What it costs is measured by `bench/micro/observe.bench.ts` (see [Microbenchmarks](#microbenchmarks)).

## Capturing a run

The command keeps a run's trace in memory as it happens (`Observe.layerCapture`: the spans that end and the events
under each) and writes it when the run ends, after a failure or an interrupt too. A failure the runtime reports
freezes the recorder, so what led to it is what is written.

```sh
# Every category, to effect-diagram.trace.ndjson
effect-diagram --observe draw flow.mmd

# The cheap categories, as a bundle at a path, and the same trace for ui.perfetto.dev
effect-diagram --observe=flight --flight-recorder=run.ndjson --perfetto=run.json draw flow.mmd
```

The flags may go anywhere before a `--`. `--observe` takes category names after `=` (`pass,match`, `flight`, `all`);
`--flight-recorder` and `--perfetto` take a file the same way.

The dev runtimes do the same under `ED_OBSERVE` and `ED_BUNDLE`. A folder gets one bundle per process,
`<service>-<run>-<pid>.ndjson`. A defect the runtime reports also writes `repro-<pid>.zip` beside it.

```sh
# A traced soak slice, with each fiber's waits and a hang watchdog
ED_OBSERVE=all ED_BUNDLE=1 ED_FIBERS=1 ED_WATCHDOG_MS=30000 bun run soak --seeds 1 --from 910001 --types packet
bun run devtools anomalies
```

## Jaeger

gpu runs a Jaeger at `http://127.0.0.1:14318` (OTLP in) and port 16686 (the UI). Run `dev-url 16686` for the link to
open on the Mac. It is shared with other projects: don't restart or reconfigure it.

- It keeps traces in memory and takes only traces, which is why the dev runtimes send only traces.
- The command sends metrics and logs as well, so against this Jaeger it warns once that `/v1/metrics` answered 404.
  The traces still arrive.
- A law over 50 models is a trace of a few thousand spans. A full soak seed is several hundred thousand spans, so
  narrow a traced run with `--types` and `--runs`, or use the span log instead.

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

- A question that names no `--from` is asked of the latest run.
- `--from` also takes `jaeger:<service>` (a service's latest traces in Jaeger) and `trace:<id>` (one trace). This is
  how the command's own traces are read. The first six still take it as `--log` too.
- The span filters are `--name`, `--where key=value` (repeat it for more), `--min-ms`, `--failed`, `--logged` and
  `--trace`.
- `--json` prints the answer as JSON.

Each question is defined once, in `apps/cli/src/dev/questions.ts`, with a Schema for what it takes and gives. Its
flags are read off that Schema, and so are the MCP tools and the workbench's API, so the three answer alike.
`effect-diagram dev mcp` serves the questions to an agent over stdio as `ed_obs_<question>` (`ed_obs_critical_path`),
and the first six also as `ed_spans_<question>`. Every answer is bounded by a limit, so a log of a million spans can
be asked about.

```json
{
  "mcpServers": {
    "effect-diagram-devtools": { "command": "bun", "args": ["apps/cli/bin/effect-diagram.ts", "dev", "mcp"] }
  }
}
```

### The workbench: `dev viz`

```sh
bun run devtools viz --from run.ndjson --port 24817            # then `dev-url 24817` for the Mac's link
bun run devtools viz --from after.ndjson --against before.ndjson --port 24817
bun run devtools viz --from run.ndjson --html report.html      # one standalone file, nothing served
```

The page scrubs a run's passes box by box, with their moves and detour rays, and slices any mark clicked. It also
shows the match-stats and cache leaderboards, the critical path, the flamegraph and, with `--against`, an A/B view of
two runs. `/api/<question>` answers every question as JSON, with its fields as query parameters, and
`/api/questions` lists them with their JSON Schemas. `/api/live?from=<file.ndjson>` tails a bundle being written as
Server-Sent Events. `/metrics` is the server's own metrics as Prometheus text.

The server binds `localhost`. Give it a port in the range the Mac mirrors (1024–32767): the default, `0`, picks any
free port, which may fall outside it.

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

The telemetry counts in Effect's own `Metric`s, from the spans as they end. The library's code counts nothing.

| Metric                            | Labels         | Meaning                                                       |
| --------------------------------- | -------------- | ------------------------------------------------------------- |
| `effect_diagram_span_ms`          | `span`, `type` | A histogram of each span's time, so of a draw and each stage. |
| `effect_diagram_draws_total`      | `type`, `law`  | Draws.                                                        |
| `effect_diagram_law_models_total` | `type`, `law`  | Models checked. Draws over this is the draws per check.       |
| `effect_diagram_scene_marks`      | `type`         | A histogram of the marks in each scene.                       |

`ED_METRICS=<file>` writes them as OpenMetrics text when the run ends. Each bucket of `effect_diagram_span_ms` keeps
an exemplar, the trace of a span that fell in it, so the slow bucket names a trace to open. `ED_RUNTIME_METRICS=1`
adds the fiber runtime's own metrics.

## CPU and heap profiles

```sh
# A bun script. --source runs the packages' TypeScript, so the profile names source lines.
bun run devtools profile run --source --name packet-soak -- bench/soak.ts --seeds 1 --from 910001 --types packet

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

These complement the yardstick; they don't replace it. `bench/measure.ts` and `bench/budgets.json` still hold the
figures a release is checked against.

### What observing costs: `observe.bench.ts`

```sh
bash -lc 'bunx vitest bench --config bench/micro/vitest.config.ts bench/micro/observe.bench.ts -t overhead'
```

It times each type's corpus input in four modes: `off` (no sink), `flight` (a recorder of the `flight` categories),
`full` (every category) and `capture` (what `--observe` keeps, spans too). It times two forms: the plain stages, which
are handed the sink, and the whole Effect draw, which reads it from `Observe.Current`.

The "overhead" test runs every mode in rounds, a batch of 25 calls at a time, and turns the order each round. Each
mode's batch is divided by the `off` batch of its own round, so load the round shares divides out. The figure is the
median of those ratios, with a 95% bootstrap interval. It also measures the bytes one call allocates: the heap in use
before and after a single call on a collected heap, the median of 201. The results go to `bench/runs/observe.json`.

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
code before against a checkout of this commit, never against `off`, and compare two checkouts of one commit first
(the file's header shows how). Processes that alternate are the surer test: `bench/measure.ts` with `--worktree`,
or one process for each checkout.
