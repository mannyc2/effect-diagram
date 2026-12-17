# Profiling and tracing

How to answer "why is X slow?" in this repository. Three tools, in the order to reach for them:

1. **Traces** say how many draws something made and what each cost, by stage.
2. **CPU profiles** say which functions the time went to.
3. **Microbenchmarks** time one stage on one input, to compare before and after.

Everything here is off unless asked for. With no knob set, no tracer is installed and no telemetry code is loaded.

## The switches

One set of environment variables turns telemetry on in every runtime.

| Variable          | What it does                                                                                        |
| ----------------- | --------------------------------------------------------------------------------------------------- |
| `ED_OTLP_URL`     | Send traces to an OpenTelemetry collector at this URL.                                              |
| `ED_DEVTOOLS_URL` | Send traces to Effect DevTools at this WebSocket URL.                                               |
| `ED_SPAN_LOG`     | Write every span as a JSON line, for `effect-diagram dev`. A folder, or `1` for `.cache/telemetry`. |
| `ED_METRICS`      | Write the metrics as Prometheus text to this file when the run ends.                                |
| `ED_SPAN_LOG_MAX` | The most one process's log holds (`512MiB`). Spans past it are counted and reported.                |

The first two are the published command's own knobs. The other three are read only by the dev runtimes, which send
a collector traces alone.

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
without that condition runs the packages' `dist`, so run `bun run build` after changing a package.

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
of its own, with one file per process: `.cache/telemetry/<service>-<run>/<pid>.jsonl`. The questions are asked of a
log:

```sh
bun run devtools logs                     # the runs there are, the latest first
bun run devtools laws                     # each law's cost: models, draws per model, ms per draw, by stage
bun run devtools count --by name,type     # totals by any fields
bun run devtools list --name draw --where type=packet --where law=fitSound --sort slowest --limit 5
bun run devtools get --index 3769         # one span, its log lines, and the spans under it
bun run devtools diff --before <log> --after <log> --by name,type
bun run devtools list --help              # every flag of a question
```

- A question that names no `--log` is asked of the latest run.
- `--log` also takes `jaeger:<service>` (a service's latest traces in Jaeger) and `trace:<id>` (one trace). This is
  how the command's own traces are read.
- The filters are `--name`, `--where key=value` (repeat it for more), `--min-ms`, `--failed`, `--logged` and
  `--trace`.
- `--json` prints the answer as JSON.

Each question is defined once, with a Schema for what it takes. Its flags are read off that Schema, and so are the
MCP tools: `effect-diagram dev mcp` serves the same questions to an agent over stdio (`ed_spans_logs`,
`ed_spans_laws`, `ed_spans_count`, `ed_spans_list`, `ed_spans_get`, `ed_spans_diff`). Every answer is bounded by a
limit, so a log of a million spans can be asked about.

```json
{
  "mcpServers": {
    "effect-diagram-devtools": { "command": "bun", "args": ["apps/cli/bin/effect-diagram.ts", "dev", "mcp"] }
  }
}
```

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

`ED_METRICS=<file>` writes them as Prometheus text when the run ends.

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
