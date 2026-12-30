# effect-diagram

Diagrams as [Effect](https://effect.website) Schema data. 33 diagram types (flowchart, sequence, gantt, pie and 29
more), each a model Schema that reads and writes Mermaid, is checked with problems that carry their fixes as JSON
Patches, and draws to a scene that fits the width it is given, written as SVG or PNG or shown live with Effect UI.
The same verbs answer on the command line and as an MCP server.

## Install

```sh
bun add effect-diagram effect
bun add @resvg/resvg-wasm @effect/platform-bun   # only to write PNGs (on Node, @effect/platform-node)
```

`effect` (~4.2.2) is a peer dependency. `effect-diagram` re-exports the `@effect-diagram/*` packages, one per part
of the library (`@effect-diagram/scene`, `@effect-diagram/layout`, `@effect-diagram/types`, ...), so
`effect-diagram/Scene` and `@effect-diagram/scene/Scene` are one module, and a project may install only the parts it
uses. The command line is its own package, `effect-diagram-cli`, which brings `@effect/platform-bun`.
`@resvg/resvg-wasm` is an optional peer of `@effect-diagram/render`: without it a PNG fails with an error that names
it.

## A first drawing

<!-- first drawing: bench/fixtures/first-drawing.ts -->

```ts
import * as Diagram from "effect-diagram/Diagram"
import * as Svg from "effect-diagram/Svg"
import * as Text from "effect-diagram/Text"
import { Pie } from "effect-diagram/types/pie"
import * as Effect from "effect/Effect"

// A pie, drawn at the room's width and written as SVG, with the built-in text metrics.
export const pets = Diagram.draw(Pie, {
  title: "Pets adopted",
  slices: [{ label: "Dogs", value: 386 }, { label: "Cats", value: 85 }, { label: "Rats", value: 15 }]
}).pipe(
  Effect.map(({ problems, scene }) => ({ problems, svg: Svg.write(scene) })),
  Effect.provide(Text.layerBuiltin)
)

// Effect.runPromise(pets).then(({ svg }) => console.log(svg))
```

A PNG needs a rasterizer, and the host's files for its fonts:

<!-- first PNG: bench/fixtures/first-png.ts -->

```ts
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Diagram from "effect-diagram/Diagram"
import * as Layers from "effect-diagram/Layers"
import * as Png from "effect-diagram/Png"
import { Pie } from "effect-diagram/types/pie"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

// A pie as a PNG: `Layers.render` measures it and rasterizes it, and reads its fonts through the host's files.
export const petsPng = Diagram.draw(Pie, {
  title: "Pets adopted",
  slices: [{ label: "Dogs", value: 386 }, { label: "Cats", value: 85 }, { label: "Rats", value: 15 }]
}).pipe(
  Effect.flatMap(({ scene }) => Png.write(scene)),
  Effect.provide(Layer.provide(Layers.render, BunServices.layer))
)

// Effect.runPromise(petsPng).then((png) => Bun.write("pets.png", png))
```

`bench/test/readme.test.ts` runs both files in the repository's tests.

A drawing is an Effect, and what it needs is in its type. `Text.layerBuiltin` above is the one service a draw asks
for. `effect-diagram/Layers` provides the usual sets in one line: `Effect.provide(Layers.headless)` for the measure,
the fonts and the layout engines anywhere, `Layers.render` with a PNG rasterizer on a host, `Layers.browser` on a
page and `Layers.test` in a test.

## Beyond diagrams

Beyond the 33 types, the same pieces build things that are no diagram:

- **Graphics**: `effect-diagram/Visual` lays out rows, columns, text and boxes, with lines that find their own ends.
- **Motion and video**: `effect-diagram/Story` holds a diagram at several moments, `Motion.gen` scripts a timeline
  over them (each clip yielded with `yield*`), `Motion.audit` reads it for text too small or outside the safe box, and `Frames.stream` with `Video.encode` films it
  through an encoder the host provides.
- **Drags**: `Drag.target` is a drag over any state, `effect-diagram/Stage` runs it on a page, and
  `DragTesting.feel` holds it to 18 laws of feel with no browser.
- **Boards**: `Board.make` is a live session with typed edits, undo, bindings and a camera; `BoardView.make` shows
  it with plugins; `effect-diagram/Board/EventLog` shares it between machines.
- **Providers**: the rasterizer, the layout solver (`effect-diagram/Solver`), the video encoder and the fonts are
  services, each swapped by providing another layer.

Each has a guide with code the tests run, under `apps/docs/guides` (the docs site's Guides); a guide's program
leaves its services open, and its entry point, which provides them, is `apps/docs/examples/code/guide-<guide>.ts`.
The release notes, with every breaking change in one place, open [docs/MIGRATING.md](docs/MIGRATING.md);
[CHANGELOG.md](CHANGELOG.md) is their short form.
Styles that go over any drawing, and shapes of your own: [docs/styles.md](docs/styles.md).

## Entries

Import each module by its path; the root `effect-diagram` re-exports the core modules as namespaces.

| Entry                              | What it holds                                                                                                                                                                   |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `effect-diagram/Diagram`           | a type as its model Schema with members: `make`, `check`, `problems`, `salvage`, `draw`, `responsive`, `atWidths`, `toJsonSchema`                                               |
| `effect-diagram/Layers`            | the usual services in one layer: `headless`, `render`, `browser`, `test`                                                                                                        |
| `effect-diagram/Visual`            | graphics with no model: rows, columns, grids, text and boxes, refs and anchors, lines and callouts between them, `compile` and `prepare`                                        |
| `effect-diagram/Scene`             | what every type draws to: a flat list of marks with ids, roles and part keys, groups that move as one, a camera                                                                 |
| `effect-diagram/Pen`               | marks put down in the order they are painted, for a drawing that is no type: boxes, paths, words, pictures, groups                                                              |
| `effect-diagram/Shape`             | things drawn once and used anywhere, by a style's materials: `make`, `scene`, and a cast swapped by a service (unstable)                                                        |
| `effect-diagram/Units`             | units told apart when compiling: screen and world px, milliseconds, frames; `millis` reads a duration, and `millisUnsafe` throws `InvalidDuration`                              |
| `effect-diagram/Viewport`          | the page a scene is shown on: vertical, landscape, square, slide and og sizes, how it fits, its backdrop and the safe box text stays in                                         |
| `effect-diagram/Camera`            | how one space shows in another: a view's centre, zoom and turn, zoom about the pointer, fit a box, fly between views; where a drawing is placed                                 |
| `effect-diagram/Svg`               | SVG from a scene, the look's palette as CSS custom properties; `responsive` puts a drawing for each width in one page                                                           |
| `effect-diagram/Png`               | PNG from a scene through a `Rasterizer`: `layerAuto` (the fastest the host has), `layerWasm`, `layerWasmPool` (on workers), `layerNative`                                       |
| `effect-diagram/Frames`            | a timeline's frames as raw RGBA or PNG: pictures, faces and grain set up once, layers drawn once and pasted                                                                     |
| `effect-diagram/Video`             | `Video.encode` over a swappable `Video.Encoder` service, plus `layerFfmpeg`, `layerFfmpegAt`, and `layerFfmpegFirst` (spawning `ffmpeg` via Effect's `ChildProcessSpawner`)     |
| `effect-diagram/Assets`            | pictures for the writers that carry them: an `Assets` service from files (`layerFiles`), memory (`layerMemory`) or the web (`layerHttp`)                                        |
| `effect-diagram/Text`              | fonts, measuring and wrapping: `layerBuiltin`, `layerTables`, `layerCanvas`                                                                                                     |
| `effect-diagram/FontFiles`         | a host's own fonts, from files or bytes, for measuring and for embedding                                                                                                        |
| `effect-diagram/Look`              | palette, metrics and rules: `standard`, `print`, `contrast`, `mermaid`, `merge`, `audit`                                                                                        |
| `effect-diagram/Color`             | colours as CSS writes them: read, compared by WCAG contrast, made in OKLCH, washed onto a canvas                                                                                |
| `effect-diagram/Geometry`          | plain 2D geometry: affine maps, cubic chains, SVG path data, boxes, rays and line-end markers, for hot loops                                                                    |
| `effect-diagram/Fit`               | each type's forms by width, widest first, ending in a rail                                                                                                                      |
| `effect-diagram/Layout`            | layout as data beside the model: the engines and the rules (`Pin`, `Align`, `Size`, ...); `layerBuiltins` and `route` for the solver                                            |
| `effect-diagram/Solver`            | the contract a layout solver keeps, a service: its capabilities and `solve`                                                                                                     |
| `effect-diagram/Elk`               | ELK as a solver (`layerElk`, `layerElkWorker`); `elkjs` is an optional peer                                                                                                     |
| `effect-diagram/Track`             | named lines on each axis, the one local layout relation                                                                                                                         |
| `effect-diagram/Scale`             | scales and ticks for charts, gantt and timelines                                                                                                                                |
| `effect-diagram/Time`              | calendar arithmetic on epoch milliseconds in UTC: floors, steps, ticks and d3's time formats                                                                                    |
| `effect-diagram/Kernel`            | layout run in time slices, under a `Kernel.Budget`                                                                                                                              |
| `effect-diagram/Part`              | a model's parts, the references between them, and their keys and pointers                                                                                                       |
| `effect-diagram/Patch`             | RFC 6902 JSON Patches: every fix, edit, drop and undo                                                                                                                           |
| `effect-diagram/Order`             | order keys: a list kept in order by a key on each element, so a reorder writes one field                                                                                        |
| `effect-diagram/Problem`           | a problem (`code`, `severity`, `at`: a JSON Pointer, `message`, `fix`) and the 36 built-in codes                                                                                |
| `effect-diagram/Mermaid`           | Mermaid text in and out: `read`, `write`, `make`                                                                                                                                |
| `effect-diagram/Grammar`           | line grammars that read and write, as Mermaid's readers and the line form use                                                                                                   |
| `effect-diagram/Types`             | every built-in type by its folder, its Mermaid codec and grammar; `all` to read them all, `layer` to serve them all                                                             |
| `effect-diagram/kit/Model`         | what a type's model is written with: field shorthands, sections, groups, notes, a line's ends, `model`                                                                          |
| `effect-diagram/kit/Mermaid`       | what a type's Mermaid form is written with: shared lines and pieces, labels, styles and classes, front matter                                                                   |
| `effect-diagram/kit/Draw`          | what a drawing is made of: fonts, outlines, tints, placing by hand, what an author's rule names, `describe`'s words                                                             |
| `effect-diagram/kit/Graph`         | what a node-and-edge drawing is written with: nodes, lines and groups drawn through a layout engine, and cards                                                                  |
| `effect-diagram/kit/Table`         | what a graph type is stated in: a table of its parts, lines, counts and forms, which `graph` makes its drawing of                                                               |
| `effect-diagram/kit/Sectioned`     | what timeline and journey lay out: items in order under their sections, what belongs to each past its card                                                                      |
| `effect-diagram/kit/Sheet`         | what a drawing is written on: words measured once, marks by part in layers, the author's rules answered, a label's free spot, the scene                                         |
| `effect-diagram/kit/Chart`         | what a chart is written with: numbers, colours by contrast job, arcs, boxes spread along an axis, siblings' scales as one                                                       |
| `effect-diagram/kit/Tree`          | items that name their parent, as a tree's children by parent (`kidsOf`)                                                                                                         |
| `effect-diagram/kit/Grid`          | parts in rows and columns for the manual engine, as block and C4 place them                                                                                                     |
| `effect-diagram/Data`              | JSON, JSON5, JSONC, YAML and TOML models, CSV rows, the line form, and checks of any model                                                                                      |
| `effect-diagram/GraphView`         | any model as an `effect/Graph`, for graph algorithms over its parts, and what a part is tied to                                                                                 |
| `effect-diagram/Digest`            | short stable names for strings: an SVG's class names and id prefix, an agent's references                                                                                       |
| `effect-diagram/Observe`           | what the library says of its own work, when asked: events, spans and metrics, kept, read and exported                                                                           |
| `effect-diagram/Drag`              | one drag algebra over any state: `target`, the states a drag reaches and how the pointer is matched to them                                                                     |
| `effect-diagram/DragTarget`        | any type as the target of a drag or a board: `make`, `generate`, `moves`, `valueSpec`                                                                                           |
| `effect-diagram/Stage`             | the runtime of a drag target on a page: its state, scene, camera and inputs; `BoardView.make` shows it                                                                          |
| `effect-diagram/ToolState`         | a tool as a statechart, run beside a stage's or a board's own input (`tools`)                                                                                                   |
| `effect-diagram/DragTesting`       | the feel laws over any drag target, with no browser: `feel`                                                                                                                     |
| `effect-diagram/Board`             | a live diagram session, headless: inputs, edits, undo, batches, bindings, events and frames                                                                                     |
| `effect-diagram/Board/EventLog`    | boards on several machines kept in step over Effect's event log: `layer`, `sync`, `events`, `compact`                                                                           |
| `effect-diagram/BoardView`         | the Effect UI view of a live board or a stage, `make`, with open `plugins`: a zoom HUD, a minimap, snap guides, a build, cards, copy                                            |
| `effect-diagram/A11y`              | what a board or a stage says aloud: an `Announcer` a host provides, a page's live regions or a test's recorder                                                                  |
| `effect-diagram/Motion`            | seekable timelines, as steps or a generator (`gen`): presets, staggers, cameras, fixed frames and their audit                                                                   |
| `effect-diagram/Signal`            | values over time, pure and seekable: numbers, points, colours, keyframes and paths, each taking a curve by name, as data or as a `Curve`                                        |
| `effect-diagram/Player`            | a timeline playing live in a scope, on `effect-diagram/FrameClock`, reading `effect-diagram/Preferences` (reduced motion) on every frame                                        |
| `effect-diagram/Story`             | one diagram at several moments: steps, scenarios and layers, drawn in order or played on one timeline                                                                           |
| `effect-diagram/Transition`        | a transition between two scenes; with `effect-diagram/Morph`, `/Curve` and `/Spring`, the blending under motion                                                                 |
| `effect-diagram/Page`              | what an actor knows of where it acts: a page's parts and the surfaces to stand on                                                                                               |
| `effect-diagram/Script`            | an actor on a page, as facts on times; with `/Film`, `/Host`, `/Manner`, `/Move`, `/Pose`, `/Mix`, `/Position` and `/View`, and the laws in `/ScriptTesting` and `/HostTesting` |
| `effect-diagram/Actor`             | any type as the actor of a script: `make`, and `thesis`, how a type moves that has no `motion`                                                                                  |
| `effect-diagram/Agent`             | the verbs (guide, check, draw, edit, diff, moves, animate and the film verbs) as Schemas, and the MCP server (`mcpStdio`, `mcpHttp`)                                            |
| `effect-diagram/AgUi`              | the verbs as an AG-UI handler, for a chat page                                                                                                                                  |
| `effect-diagram/Cli`               | the `effect-diagram` command, derived from the verbs, and `Cli.Config`, a config file's slots                                                                                   |
| `effect-diagram/ui`                | Effect UI scene views: `DiagramView`, `Responsive`, `Figure`, and `PartsView`, whose parts a reader presses, from the JSON `partsOf` makes                                      |
| `effect-diagram/testing`           | the laws every type passes, `fixedText`, `arbitrary`, `geometry`, `TestSession`                                                                                                 |
| `effect-diagram/testing/text`      | the text measures alone, `fixedText` and `TestTextMetrics`, for a test that needs no more                                                                                       |
| `effect-diagram/testing/agent`     | `TestAgent`: the verbs in memory, on a test board                                                                                                                               |
| `effect-diagram/testing/Ecosystem` | `EcosystemLaws`: the laws of the opt-in integrations (the event log, AG-UI), on a path of their own as they expose Effect modules marked unstable                               |
| `effect-diagram/ui/testing`        | `TestBoard`: a board's view (`BoardView.make`) on Effect UI's test host, with no browser                                                                                        |
| `effect-diagram/fonts/geist`       | the built-in face                                                                                                                                                               |

Each type is an entry, `effect-diagram/types/<type>`, with its parts as `/model` (the Schema), `/draw` (the drawing,
with no Schema) and `/mermaid` (the codec): agentflow, architecture, block, c4, class, cynefin, er, eventmodeling,
flowchart, gantt, gitgraph, info, ishikawa, journey, kanban, mindmap, packet, pie, quadrant, radar, railroad,
requirement, sankey, sequence, state, swimlane, timeline, treemap, treeview, usecase, venn, wardley and xychart.

## Command line and MCP server

The `effect-diagram` command is the package `effect-diagram-cli`, on Bun. A diagram file is JSON
(`{ "type": ..., "model": ... }`), Mermaid or the line form.

```sh
bun add -d effect-diagram-cli effect                       # or, not installed: bunx -p effect-diagram-cli effect-diagram
bunx effect-diagram guide --need "the steps of a refund"   # what each type is for
bunx effect-diagram guide --type flowchart                 # its JSON Schema, an example and its codes
bunx effect-diagram check flow.mmd                         # problems with their fixes; exits 1 on an error
bunx effect-diagram draw flow.mmd --png flow.png           # also --svg, --as scene, parts or words, --width, --widths
bunx effect-diagram edit flow.mmd --lines 'b "Ship it"' --write   # the line is all of part b, its shape too
bunx effect-diagram diff before.mmd after.mmd
bunx effect-diagram moves board.mmd --part t1              # a kanban card: into each other column
bunx effect-diagram types --skill .claude/skills/diagrams  # the Agent Skill for the types served
bunx effect-diagram mcp                                    # the verbs over MCP on stdio
bunx effect-diagram draw flow.mmd --png flow.png --watch   # drawn again on every save
bunx effect-diagram render story.json --to mp4             # a story's JSON, a diagram's build or a module, filmed
```

`mcp` serves guide, check, draw and edit (`--verbs` adds diff and moves). `--watch` runs a command again whenever
its diagram or its config file changes. `--devtools[=url]` sends traces to Effect DevTools, and `--otlp[=url]` sends
traces, metrics and logs to an OpenTelemetry collector. [apps/cli/README.md](apps/cli/README.md) has the config
file, pictures by address and the command's environment variables.

## TypeScript and Effect

effect-diagram supports TypeScript 7. Its declarations are type-checked with TypeScript 7 alone, in a project that
installs the packed package (bundler and nodenext resolution with `skipLibCheck: false`, and the core entries
without DOM); earlier TypeScript versions are not supported. It is built for Effect ~4.2.2: Effect UI ships inside
`effect` 4.2 (`effect/ui`, tagged experimental since 4.2.1, so `effect-diagram/ui` is too), and some of the
other Effect modules it uses are marked unstable, so a minor release of Effect is checked before the range widens.

A consumer's tsconfig needs nothing special: `moduleResolution` `bundler` or `NodeNext`, with no custom condition,
path mapping or language-service plugin. (Inside this repository, `tsconfig.base.json` adds the
`@effect-diagram/source` condition and the Effect language service with the repository's rules; a project there that
checks against the built package drops both.) Most option and model types (`Scene`, `ConnectOptions`, `Timeline`,
`Board`) are declared under `dist/internal/` of the `@effect-diagram/*` package that owns them and re-exported by
name; those files ship, so an editor's go-to-definition lands on their fields there (`Scene`'s:
`node_modules/@effect-diagram/scene/dist/internal/scene/sceneTypes.d.ts`).

The release notes, and what to change when you move from an earlier version: [docs/MIGRATING.md](docs/MIGRATING.md), in
short in [CHANGELOG.md](CHANGELOG.md). Releasing: [RELEASING.md](RELEASING.md).

## Developing

| Folder                    | What                                                                                          |
| ------------------------- | --------------------------------------------------------------------------------------------- |
| `packages/<group>`        | the library, a package per group of docs/layout.md, published as `@effect-diagram/<group>`    |
| `packages/effect-diagram` | the umbrella, which re-exports the groups at the paths they always had (published)            |
| `apps/cli`                | the `effect-diagram` command on Bun, published as `effect-diagram-cli`                        |
| `bench`                   | the gates (`bun run ready`), the yardstick (`measure.ts`), the A/B runner and the release run |

```sh
bun install --frozen-lockfile
bun run ready            # types, lint, tests and laws, gone, pure, pinned, build, packed
bun bench/release.ts     # every gate in one run, with the yardstick, A/B and the render audit
```

How the code is written: [docs/patterns.md](docs/patterns.md) (the Effect patterns) and
[docs/layout.md](docs/layout.md) (the layers, what may import what, and file size). How it is tested:
[docs/testing.md](docs/testing.md) (what a test must do, where it lives, and how to tell whether the tests are good). Why
something is slow: [docs/profiling.md](docs/profiling.md) (traces, the span log, CPU profiles and microbenchmarks).
`bench/budgets.json` holds the time figures the release run holds the yardstick to. The rewrite's logs are in
`docs/archive/`: `NOTES.md`, the choices made along the way, and `FRICTION.md`, every change to the declared API and every
budget raised.

MIT licensed. The Geist fonts are under the SIL Open Font License (packages/effect-diagram/fonts/OFL.txt).
