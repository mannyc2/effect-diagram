# @effect-diagram/agent

The agent verbs, each a pair of Schemas defined once and served everywhere: as an RPC group, an effect/ai toolkit, an
MCP server and an AG-UI run, over the types a host gives.

It is the `agent` group of [effect-diagram](https://github.com/mannyc2/effect-diagram) (docs/layout.md, LAY-02),
published on its own. `effect-diagram` re-exports it at the paths it always had, so `effect-diagram/Agent` and
`@effect-diagram/agent/Agent` are the same module, as are `effect-diagram/AgUi` and `@effect-diagram/agent/AgUi`.

## Install

```sh
bun add @effect-diagram/agent@beta effect
```

`effect` (~4.2.0) is a peer dependency.

## Entries

- `@effect-diagram/agent/Agent`
- `@effect-diagram/agent/AgUi`

Every module is free of side effects (`sideEffects: false`); `internal/` is not exported. Neither entry is in
`effect-diagram`'s root barrel: a program that serves no agent loads none of it.

## `Agent`

The verbs. A diagram mistake is never a tool error: every verb succeeds with `problems`, so a model reads them as data
and fixes them in its next call. A tool and the command tell a mistake made at many places once: at the first, with the
others in `related` and the fixes of all in `fix`. A verb called as a function, or over RPC, gives one problem a place.

| Verb         | What it does                                                                                        |
| ------------ | --------------------------------------------------------------------------------------------------- |
| `guide`      | Which type fits a need; one type's schema, example and codes.                                       |
| `check`      | Problems with fixes, the salvaged model, a one-line summary.                                        |
| `draw`       | A PNG to look at, SVG, the scene, the parts with their boxes, or words.                             |
| `edit`       | JSON Patch or line-form lines in; the new diagram, its problems and the undo.                       |
| `diff`       | Two diagrams compared by key: in words, as a patch or as a picture.                                 |
| `moves`      | The states a drag of one part can reach, each with its key, label and patch.                        |
| `animate`    | A story of a diagram's states, or a motion spec over it: its length, labels, audit and keyframes.   |
| `cast`       | The film verbs' characters: every type served, with its state's and script's JSON Schemas.          |
| `film_plan`  | A film written as JSON in (`FilmInput`); each line's moments, contacts and spans, and its problems. |
| `film_sheet` | A line's key states as stills on a contact sheet.                                                   |

Each verb is a function (`Agent.draw`, `Agent.animate`, `Agent.filmPlan`, …) with its `…Params` and `…Result` Schemas.
`Agent.film` is the planner the film verbs and the CLI's `film` command share.

They are served four ways from the same Schemas:

- **RPC:** `Agent.Verbs` is the `RpcGroup`, `Agent.handlers` its handlers.
- **Toolkit:** for any `effect/ai` `LanguageModel` ([below](#the-toolkit)).
- **MCP:** over stdio, HTTP or a transport of your own ([below](#the-mcp-server)).
- **CLI:** `effect-diagram-cli`'s commands are derived from the same Schemas (`@effect-diagram/cli`).

### What a host provides

Every verb needs `Agent.Requirements`: the refs, text metrics and fonts. The types served are `Diagram.Types`, given
with `Diagram.register`.

```ts
import * as Agent from "@effect-diagram/agent/Agent"
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Text from "@effect-diagram/text/Text"
import { mermaid as flowchart } from "@effect-diagram/types/types/flowchart/mermaid"
import * as Layer from "effect/Layer"

const host = Layer.mergeAll(
  Agent.refs(),
  Text.layerTables.pipe(Layer.provideMerge(Text.layerFontsBuiltin)),
  Diagram.register([flowchart])
)
```

Two services are optional. Without a `Png.Rasterizer` a `draw` asked for a PNG answers with SVG and a note; without
`Assets.Assets` only pictures given as data URLs load, and any other is a placeholder with a `missing-image` problem.
`Agent.capabilities` reads what the program it runs in has (`Capabilities`: each optional service, active or not, and
how many types it serves), and `Agent.describeCapabilities` says it in words.

### Refs

An answer carries a `ref` (`Agent.RefId`), so the next call can send `{ "ref": "…" }` and not the whole diagram.
`Agent.Refs` is the store behind them and `Agent.refs(options?)` the one in memory. Its `RefsOptions`:

- `capacity`: the diagrams kept, the least recently used dropped first (64).
- `ttlMs`: how long one is kept after its last use (no limit).
- `nonce`: the salt of the store's refs, for refs that are the same on every run (drawn from `Random`).

### The toolkit

`Agent.toolkit` is the `effect/ai` `Toolkit` of every verb, and `Agent.toolkitLayer` its handlers. `Agent.Verb` names a
verb, and `Agent.Tools` and `Agent.VerbTool` are the tools' types. `Agent.descriptions` holds what each tool tells a
model it does.

Three texts tell a model how to use them: `Agent.instructions` for the verbs, `Agent.skill` for writing a diagram and
`Agent.motionSkill` for writing a film's script. `Agent.motionInstructions` is the loop to follow to film: `cast`,
`film_plan`, then `film_sheet`.

### The MCP server

- `Agent.mcpStdio(options?)`: over stdio, what `effect-diagram mcp` runs. Its logs go to stderr.
- `Agent.mcpHttp(options?)`: on an `HttpRouter`, at `/mcp` unless `path` says otherwise. Each session has its own refs,
  for at most `maxSessions` sessions (10,000); `allowedOrigins` names the origins allowed.
- `Agent.mcp(options?)`: the registrations and protocols alone, for a transport of your own or `McpTest`.

All three take `McpOptions`: the server's `name` and `version` (`effect-diagram` and `Agent.VERSION`), and the `verbs`
it serves: `guide`, `check`, `draw` and `edit` unless given.

### Reading a diagram's text

`Agent.classify(text)` says which form a text is in, as the verbs read it: the line form, with the type it names, where
a type served reads it so, and otherwise Mermaid.

## `AgUi`

The verbs over AG-UI (`effect/ai/AgUi`): `AgUi.handler(options?)` gives a handler whose `run` answers a run of any
`LanguageModel` as AG-UI events, from `RUN_STARTED` to `RUN_FINISHED` or `RUN_ERROR`. The provider is the program's. A
PNG that a run drew is a picture to the model in the chat's later runs too.

```ts
const agUi = yield * AgUi.handler()
AgUiServer.handler((input) => agUi.run(input))
```

Two `CUSTOM` events ride on the protocol's own:

- `AgUi.PROVISIONAL`: while the model writes a `draw`, `check` or `edit` call, the diagram so far, drawn as SVG.
- `AgUi.ANIMATION`: after an `animate` call's result, its animation as keyframes to play.

Their values are typed as `AgUi.Provisional` (the call, its verb and type, the SVG and its problems) and
`AgUi.Animation` (the call, the length, the labels and the frames as SVG).

`AgUi.Options`:

- `verbs`: the verbs the model may call (`guide`, `check`, `draw`, `edit` and `animate`).
- `streamProvisional`: whether a diagram is drawn as it is written (`true`).
- `system`: instructions after the verbs' own.
- `maxSteps`: the most rounds a run takes (8).

Effect 4.2.1 tags its AG-UI modules experimental, so this entry is too.

## Depends on

`@effect-diagram/doc`, `@effect-diagram/text`, `@effect-diagram/scene`, `@effect-diagram/render`,
`@effect-diagram/motion`, `@effect-diagram/core`, and `effect`.

## License

MIT.
