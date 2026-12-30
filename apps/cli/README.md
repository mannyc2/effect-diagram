# effect-diagram-cli

The `effect-diagram` command on Bun: [effect-diagram](https://github.com/mannyc2/effect-diagram#readme)'s verbs
over its 33 diagram types, in a terminal and as an MCP server.

```sh
bun add -d effect-diagram-cli effect
bun add -d @resvg/resvg-wasm                               # only to write PNGs, and to render
bunx effect-diagram guide --need "the steps of a refund"   # what each type is for
bunx effect-diagram check flow.mmd                         # problems with their fixes; exits 1 on an error
bunx effect-diagram draw flow.mmd --png flow.png           # also --svg, --as scene, parts or words, --width, --widths
bunx effect-diagram draw a.mmd b.mmd --cache-dir .cache    # multi-file fair batching & opt-in disk cache (--no-cache skips)
bunx effect-diagram render flow.mmd                        # its build, part by part, as PNG frames in flow-frames/
bunx effect-diagram render flow.mmd --to mp4               # or webm, mov through ffmpeg on PATH; rgba to a pipe
bunx effect-diagram render story.json --to mp4             # a story's JSON (Story.toSpec), its entries in order
bunx effect-diagram film hero.json --to mp4                # a film written as JSON: its cast acting on its page
bunx effect-diagram mcp                                    # the verbs over MCP on stdio
bunx effect-diagram doctor                                 # what it can do here: PNG, pictures, faces, ffmpeg
```

The command is `effect-diagram/Cli`'s, run on `@effect/platform-bun` with every built-in type served, the default
face measured and embedded, and PNGs through resvg in WASM. It writes a file, or a folder of frames, whole or not at
all, and logs only on stderr. `render` also films a story's JSON (`Story.SpecSchema`: a `type`, a `base` and `entries`,
played in order) and a `.ts` module whose default export is a `Frames.Seekable`; ffmpeg is never a dependency. `film` records a film as the agent's `film_plan` tool reads it (a cast of the types served, each
with a script, on a page), or a module's film, on a page of its own: PNG frames, SVG frames (`--to svg`, no
rasterizer needed), raw RGBA or a video.

Two flags, on any subcommand and before any `--`, send what a run did somewhere (`effect-diagram --help` names them,
and `--watch`). `--devtools[=url]` sends traces to
Effect DevTools (`ws://localhost:34437` unless given a URL). `--otlp[=url]` sends traces, metrics and logs to an
OpenTelemetry collector as OTLP JSON over HTTP (`http://localhost:4318` unless given a URL), under the service name
`effect-diagram`, flushed when the command ends.

```sh
bunx effect-diagram draw flow.mmd --devtools
bunx effect-diagram render reel.ts --to mp4 --otlp=http://collector.internal:4318
```

The command's own knobs are environment variables, read once as it starts through `effect/Config`. A flag wins over
its variable, and a malformed value stops the command with one line on stderr. The library reads no environment: a
config file's slots are set in the file.

| Variable          | What it sets                                                                                                            |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `ED_OTLP_URL`     | The collector `--otlp` would name.                                                                                      |
| `ED_DEVTOOLS_URL` | The DevTools URL `--devtools` would name.                                                                               |
| `ED_WORKERS`      | Draw PNG frames on this many worker threads; 0 or less, in place.                                                       |
| `ED_FFMPEG`       | The ffmpeg to run, tried before the one on PATH.                                                                        |
| `ED_LOG_LEVEL`    | The least level logged on stderr (`Info` unless set).                                                                   |
| `ED_CACHE_DIR`    | Folder where `draw` caches rendered pictures between runs (off unless set; overridden by `--cache-dir` / `--no-cache`). |

`doctor` says what the command can do where it runs, and exits 0: the types it serves, the config file it read, and
each optional capability, found or not: PNGs (it draws one, so a missing `@resvg/resvg-wasm` shows), pictures by
address, faces beyond the default face, and ffmpeg on PATH. `types` says the same four after its list, on stderr.

`--config <file>` (by default `./effect-diagram.config.ts`, when there is one) serves more: its default export is a
record of layers, a slot each, checked once built. A type or an engine of a name the command serves already is refused
unless `override` names it.

```ts
// effect-diagram.config.ts
import type * as Cli from "effect-diagram/Cli"
import * as Diagram from "effect-diagram/Diagram"
import { mermaid as orgChart } from "./orgChart.ts"

export default { types: Diagram.register([orgChart]) } satisfies Cli.Config // also fonts, assets, rasterizer, engines
```

`--watch` keeps the command running: it runs once, then again whenever the config file changes (`--config`'s, else
`./effect-diagram.config.ts`, even one written after it starts), or a diagram file it reads, or a module beside either
(what the config imports from its folder). Each run after a change imports the config and those modules anew and
builds the command's services and the config's layers afresh, the rasterizer among them, once the build before is
released: its finalizers run, so what a slot held open, a worker pool or a browser, is closed, not left behind. A
change stops a run still going; a run or a config that fails says why on stderr, and the next change runs it again.
Ctrl-C stops the watch. `mcp` is never run again mid-session: under `--watch` it runs once. A JSON file a flag names
is not watched, and a module the config imports from another folder is read again only with the config.

```sh
bunx effect-diagram draw flow.mmd --png flow.png --watch   # flow.png drawn again each time flow.mmd or the config is saved
```

A config's `assets` slot that leaves its `HttpClient` to the command fetches pictures by address over the command's
own client, which pins each request: it resolves the name itself, refuses it when any address it resolves to is
loopback, link-local or private (a refusal no retry asks again), and connects to the addresses it checked, the next
while one cannot be reached, the name kept for `Host` and TLS, so a name that answers otherwise when asked again (DNS
rebinding) is never reached. `Assets.layerHttp` asks `allow` of the first address and of every redirect, and holds
each picture to `maxBytes` (20 MiB), `maxPixels` (64 million), `maxRedirects` (5) and `timeout` (10 seconds). Under a
host that serves no `HttpClient` (a program of your own running `effect-diagram/Cli` without one), the slot gets a
client that refuses every request, unsent. `Cli.Config` types a slot that takes the command's client:

```ts
// effect-diagram.config.ts
import * as Assets from "effect-diagram/Assets"
import type * as Cli from "effect-diagram/Cli"

export default {
  assets: Assets.layerHttp({ allow: (url) => url.hostname === "img.example.com" })
} satisfies Cli.Config
```

MIT licensed.
