# effect-diagram-cli

The `effect-diagram` command on Bun: [effect-diagram](https://github.com/mannyc2/effect-diagram#readme)'s verbs
over its 33 diagram types, in a terminal and as an MCP server.

```sh
bun add -d effect-diagram-cli@beta effect
bun add -d @resvg/resvg-wasm                               # only to write PNGs, and to render
bunx effect-diagram guide --need "who approves a refund"   # which type fits
bunx effect-diagram check flow.mmd                         # problems with their fixes; exits 1 on an error
bunx effect-diagram draw flow.mmd --png flow.png           # also --svg, --as scene, parts or words, --width, --widths
bunx effect-diagram render flow.mmd                        # its build, part by part, as PNG frames in flow-frames/
bunx effect-diagram render flow.mmd --to mp4               # or webm, mov through ffmpeg on PATH; rgba to a pipe
bunx effect-diagram film hero.json --to mp4                # a film written as JSON: its cast acting on its stage
bunx effect-diagram mcp                                    # the verbs over MCP on stdio
bunx effect-diagram doctor                                 # what it can do here: PNG, pictures, faces, ffmpeg
```

The command is `effect-diagram/Cli`'s, run on `@effect/platform-bun` with every built-in type served, the default
face measured and embedded, and PNGs through resvg in WASM. It writes a file, or a folder of frames, whole or not at
all, and logs only on stderr. `render` also films a `.ts` module whose default export is a `Frames.Seekable`; ffmpeg
is never a dependency. `film` records a film as the agent's `film_plan` tool reads it (a cast of the types served, each
with a script, on a stage), or a module's film, on a page of its own: PNG frames, SVG frames (`--to svg`, no
rasterizer needed), raw RGBA or a video. `--devtools[=url]` sends traces to Effect DevTools.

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

MIT licensed.
