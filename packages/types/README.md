# @effect-diagram/types

The 33 built-in diagram types (flowchart, sequence, gantt, pie and 29 more), each with its Mermaid reader and writer.

It is the `types` group of [effect-diagram](https://github.com/mannyc2/effect-diagram) (docs/layout.md, LAY-02),
published on its own. `effect-diagram` re-exports it at the paths it always had, so `effect-diagram/Types` and
`@effect-diagram/types/Types` are the same module.

## Install

```sh
bun add @effect-diagram/types@beta effect
```

`effect` (~4.2.0) is a peer dependency.

## Entries

- `@effect-diagram/types/Types`
- `@effect-diagram/types/types/*/draw` (33: `types/agentflow/draw`, `types/architecture/draw`, `types/block/draw`, `types/c4/draw`, `types/class/draw`, `types/cynefin/draw`, `types/er/draw`, `types/eventmodeling/draw`, `types/flowchart/draw`, `types/gantt/draw`, `types/gitgraph/draw`, `types/info/draw`, `types/ishikawa/draw`, `types/journey/draw`, `types/kanban/draw`, `types/mindmap/draw`, `types/packet/draw`, `types/pie/draw`, `types/quadrant/draw`, `types/radar/draw`, `types/railroad/draw`, `types/requirement/draw`, `types/sankey/draw`, `types/sequence/draw`, `types/state/draw`, `types/swimlane/draw`, `types/timeline/draw`, `types/treemap/draw`, `types/treeview/draw`, `types/usecase/draw`, `types/venn/draw`, `types/wardley/draw`, `types/xychart/draw`)
- `@effect-diagram/types/types/*/mermaid` (33: `types/agentflow/mermaid`, `types/architecture/mermaid`, `types/block/mermaid`, `types/c4/mermaid`, `types/class/mermaid`, `types/cynefin/mermaid`, `types/er/mermaid`, `types/eventmodeling/mermaid`, `types/flowchart/mermaid`, `types/gantt/mermaid`, `types/gitgraph/mermaid`, `types/info/mermaid`, `types/ishikawa/mermaid`, `types/journey/mermaid`, `types/kanban/mermaid`, `types/mindmap/mermaid`, `types/packet/mermaid`, `types/pie/mermaid`, `types/quadrant/mermaid`, `types/radar/mermaid`, `types/railroad/mermaid`, `types/requirement/mermaid`, `types/sankey/mermaid`, `types/sequence/mermaid`, `types/state/mermaid`, `types/swimlane/mermaid`, `types/timeline/mermaid`, `types/treemap/mermaid`, `types/treeview/mermaid`, `types/usecase/mermaid`, `types/venn/mermaid`, `types/wardley/mermaid`, `types/xychart/mermaid`)
- `@effect-diagram/types/types/*/model` (33: `types/agentflow/model`, `types/architecture/model`, `types/block/model`, `types/c4/model`, `types/class/model`, `types/cynefin/model`, `types/er/model`, `types/eventmodeling/model`, `types/flowchart/model`, `types/gantt/model`, `types/gitgraph/model`, `types/info/model`, `types/ishikawa/model`, `types/journey/model`, `types/kanban/model`, `types/mindmap/model`, `types/packet/model`, `types/pie/model`, `types/quadrant/model`, `types/radar/model`, `types/railroad/model`, `types/requirement/model`, `types/sankey/model`, `types/sequence/model`, `types/state/model`, `types/swimlane/model`, `types/timeline/model`, `types/treemap/model`, `types/treeview/model`, `types/usecase/model`, `types/venn/model`, `types/wardley/model`, `types/xychart/model`)
- `@effect-diagram/types/types/*` (33: `types/agentflow`, `types/architecture`, `types/block`, `types/c4`, `types/class`, `types/cynefin`, `types/er`, `types/eventmodeling`, `types/flowchart`, `types/gantt`, `types/gitgraph`, `types/info`, `types/ishikawa`, `types/journey`, `types/kanban`, `types/mindmap`, `types/packet`, `types/pie`, `types/quadrant`, `types/radar`, `types/railroad`, `types/requirement`, `types/sankey`, `types/sequence`, `types/state`, `types/swimlane`, `types/timeline`, `types/treemap`, `types/treeview`, `types/usecase`, `types/venn`, `types/wardley`, `types/xychart`)

Every module is free of side effects (`sideEffects: false`); `internal/` is not exported.

## Depends on

`@effect-diagram/doc`, `@effect-diagram/grammar`, `@effect-diagram/scale`, `@effect-diagram/text`,
`@effect-diagram/scene`, `@effect-diagram/layout`, `@effect-diagram/drag`, `@effect-diagram/core`, and `effect`.

## License

MIT.
