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
and fixes them in its next call.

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
- **Toolkit:** `Agent.toolkit` and `Agent.toolkitLayer`, for any `effect/ai` `LanguageModel`; `Agent.instructions`,
  `Agent.skill` and `Agent.motionSkill` are the words that tell a model how to use them.
- **MCP:** `Agent.mcpStdio` (what `effect-diagram mcp` runs), `Agent.mcpHttp` on an `HttpRouter`, each session with its
  own refs, and `Agent.mcp` for a transport of your own. MCP serves `guide`, `check`, `draw` and `edit` unless
  `McpOptions` names others.
- **CLI:** `effect-diagram-cli`'s commands are derived from the same Schemas (`@effect-diagram/cli`).

A host provides the types served (`Diagram.Types`) and the refs a session keeps (`Agent.refs()`), so an answer's `ref`
can stand for the whole diagram in the next call. PNG is optional: without a `Png.Rasterizer` a `draw` answers with
SVG and a note, and `Agent.capabilities` says what the host can do.

## `AgUi`

The verbs over AG-UI (`effect/ai/AgUi`): `AgUi.handler(options?)` gives a handler whose `run` answers a run of any
`LanguageModel` as AG-UI events, from `RUN_STARTED` to `RUN_FINISHED` or `RUN_ERROR`. The provider is the program's.

```ts
const agUi = yield * AgUi.handler()
AgUiServer.handler((input) => agUi.run(input))
```

Two `CUSTOM` events ride on the protocol's own:

- `AgUi.PROVISIONAL`: while the model writes a `draw`, `check` or `edit` call, the diagram so far, drawn as SVG.
- `AgUi.ANIMATION`: after an `animate` call's result, its animation as keyframes to play.

`AgUi.Options` chooses the verbs served, whether a diagram is drawn as it is written, further instructions and the
most rounds a run takes. Effect 4.2.1 tags its AG-UI modules experimental, so this entry is too.

## Depends on

`@effect-diagram/doc`, `@effect-diagram/text`, `@effect-diagram/scene`, `@effect-diagram/render`,
`@effect-diagram/motion`, `@effect-diagram/core`, and `effect`.

## License

MIT.
