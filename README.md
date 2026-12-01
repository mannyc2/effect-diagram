# effect-diagram

Diagrams as [Effect](https://effect.website) Schema data. You write what a diagram shows (its boxes, the lines
between them, groups, lanes and steps) as plain data or as Mermaid text, with no coordinates in it. The library checks
it, says what's wrong in words an agent can act on, with the fix written out, places it, and draws it: as an SVG
string in any JavaScript runtime, as a PNG, or as an interactive board on an [Effect UI](https://github.com/Effect-TS/ui)
page that draws your own HTML cards in the boxes at the size the page measures.

It reads every one of Mermaid's 33 diagram types, from flowcharts and sequence diagrams to pies, Gantt charts and
timelines, and holds each to the same checks.

```sh
bun add effect-diagram@beta effect
```

It's a beta: the API can change between `0.x` releases, and the Effect UI board follows Effect UI, which is itself
unreleased (see [The Effect UI board](#the-effect-ui-board)).

## A first diagram

```ts
import { Result } from "effect"
import { Svg, Type } from "effect-diagram"
import { Flowchart } from "effect-diagram/types"

const order = Flowchart.make({
  title: "How an order ships",
  nodes: {
    shop: { label: "Shop", note: "Takes the order" },
    warehouse: { label: "Warehouse" },
    carrier: { label: "Carrier", note: "Delivers it" }
  },
  edges: [
    { from: "shop", to: "warehouse", label: "sends the order" },
    { from: "warehouse", to: "carrier", label: "hands over the parcel" }
  ]
})

Flowchart.check(order) // [], or each problem with its path, what's wrong, why and the fix

const svg = Result.map(Type.render(Flowchart.type, order), (picture) => Svg.render(picture, { theme: "light" }))
```

`make` types the ids, so an edge to `"warehose"` doesn't compile. Data from elsewhere, such as an agent's JSON, is
decoded by the type's Schema, `Flowchart.Model`, and `Flowchart.check` reports the same mistakes as problems.
`Type.render` checks a diagram before drawing it, and gives the errors instead of a picture where there are any.

## Mermaid

```ts
import { Mermaid } from "effect-diagram/mermaid"

const read = Mermaid.Flowchart.decode(`flowchart LR
  shop["Shop"] -->|sends the order| warehouse["Warehouse"]
  warehouse --> carrier[(Carrier)]`)
// a Result: a Flowchart model, which checks and draws as one made with Flowchart.make does
```

Each type's reader is Mermaid's own grammar, so it reads what Mermaid reads and refuses what Mermaid refuses, with
the line and the reason. JSON, JSON5, YAML and TOML read through `effect-diagram/formats`.

## The Effect UI board

`effect-diagram/ui` draws a diagram as an Effect UI component that a reader can press, step through, zoom and
drag, with each box holding the page's own HTML card. Every rule of what a press or a key does is the library's
`Board` (`effect-diagram/board`), as plain data, so the component holds none of its own.

```ts
import { Board } from "effect-diagram/ui"
import { Flowchart } from "effect-diagram/types"

// in a component's view, with its `h`:
Board.Board(h, {
  key: "order",
  props: { id: "order", type: Flowchart.type, state: order, allow: [Board.pin] }
})
```

Import `effect-diagram/board.css` once for its styles. `Still.Still` draws the same picture with nothing to use,
for a page that only shows diagrams, and `HtmlServer.renderToHtml` from `@effect/ui/html` renders either on a server.

Effect UI isn't on npm yet. This release is built and tested against its snapshot at commit `d795fa2`:

```sh
bun add @effect/ui@https://pkg.pr.new/Effect-TS/ui/@effect/ui@d795fa2
```

## Command line and MCP server

```sh
bun add -d effect-diagram@beta effect @effect/platform-bun @resvg/resvg-js geist
bunx effect-diagram check docs            # every diagram in the folder's .mmd, .md, .json and .yaml files
bunx effect-diagram draw flow.mmd -o flow.png
bunx effect-diagram-mcp                   # the same questions over MCP's stdio, a tool for each command
```

The command and the server run on Bun. `effect-diagram check` fails on an error, so it can gate a build;
`draw`, `look`, `sheet`, `diff`, `describe` and `fix` let an agent with no browser see and mend what it wrote.
[docs/cli.md](docs/cli.md) lists every command and tool.

## Entry points

A page loads only the entries it imports, and the heavier parts sit behind their own:

| Import | What it gives | Needs beside `effect` |
| --- | --- | --- |
| `effect-diagram` | marks, pictures, problems, SVG, the type contract | |
| `effect-diagram/types` | the 33 types, each with its Schema, `make`, `check` and `draw` | |
| `effect-diagram/mermaid` | Mermaid's readers and writers | |
| `effect-diagram/formats` | JSON, JSON5, YAML and TOML readers | |
| `effect-diagram/layered` | a second flowchart layout, the ranked one dagre and ELK use | |
| `effect-diagram/board`, `/browser`, `/board.css` | the board as data, its browser wiring and its styles | |
| `effect-diagram/drag` | drags a reader makes: move, reorder, reconnect | |
| `effect-diagram/score` and its `/review`, `/act`, `/seek`, `/scene` | a diagram played over time, for video | |
| `effect-diagram/ui` | the board, a still, a plane and marks as Effect UI components | `@effect/ui` |
| `effect-diagram/png`, `/png/service` | a drawing as a PNG, and a font read from its files | `@resvg/resvg-js`, and `geist` for its default font |
| `effect-diagram/cli`, `/cli/mcp` | the command's handlers and the MCP server, as modules | `@effect/platform-bun` to run them |
| `effect-diagram/testing` | a font of fixed widths, box checks and random states for tests | |
| `effect-diagram/lint` | an oxlint plugin that checks a `Flowchart.make({...})` literal as you type | `oxlint`, `effect-oxlint` |
| `effect-diagram/examples` | the library's own example diagrams | |

Each optional package is an optional peer dependency: install it when you use the entry that needs it.

## More

- [docs/GUIDE.md](docs/GUIDE.md): the whole library, part by part: content and layout, words and fonts,
  problems, Mermaid, the data formats, drawing, dragging and playing a score.
- [docs/ui.md](docs/ui.md), [docs/png.md](docs/png.md), [docs/cli.md](docs/cli.md): the board, the PNG writer and
  the command line.
- [MAP.md](MAP.md): how the source is laid out, which folder may import which, and the performance budgets.
- [HISTORY.md](HISTORY.md): what was decided and when, with the measures that settled it.
- [docs/RELEASING.md](docs/RELEASING.md): how a version is published.

## Developing

```sh
bun install
bun run ready         # typecheck, lint, tests, the examples' check, the byte budgets, the build
bun run build         # dist/, with declarations
bun run check-packed  # the packed package installed in a clean project, each entry imported and a diagram drawn
```

## Licence

MIT. Parts of the Mermaid readers and the layered layout are ported from Pele, a port of Mermaid with no DOM,
also MIT: each ported file says so, and Pele's licence ships in the package as `test/corpus/LICENSE-pele`.
