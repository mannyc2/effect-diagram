# Layout: layers, imports and file size (LAY-01 to LAY-08)

How the code is arranged: which groups of modules exist, what each may import, where a file goes and how big it may
get. The companion, [patterns.md](patterns.md), says how the code inside a file is written.

MUST, MUST NOT, SHOULD and MAY are used as in RFC 2119. Each rule names what holds it: a check that runs today, or the
phase of the 2026-12-08 plan that turns the check on. Until a check is on, the rule still applies to new code: don't
add a violation, and fix one when you touch it.

## Where does this code go?

1. **A public module**, something a user imports: `src/<PascalCase>.ts`, reached as `effect-diagram/<Name>`.
2. **Its implementation**, which no one outside the package imports: `src/internal/<domain>/<camelCase>.ts`, in the
   folder of the group that owns it (the table under LAY-02).
3. **A built-in diagram type**: `src/types/<folder>/` (its model, layout, draw and Mermaid modules).
4. **Effect UI views**: `src/ui/`, the only folder that imports `effect/ui`.
5. **Test helpers that users run against their own types**: `src/testing/`.
6. **Platform code** (files, processes, the network, Bun): `packages/effect-diagram-cli`, never the library.
7. **A new package**: only if it passes LAY-01.

## LAY-01: What earns a package

Each package MUST be a library that someone with no interest in diagrams would still install: a document model with
patches and pointers, a line-grammar reader and writer, D3-style scales, text measurement, a 2D scene with looks, graph
layout, rendering, animation, a drag engine. A package that exists only to hold code that another package needs is not
one: generic `utils`, `helpers`, `shared`, `common` or `misc` packages and folders are forbidden.

Today there is one library package (`packages/effect-diagram`) and the command (`packages/effect-diagram-cli`). The
groups below become packages (`@effect-diagram/*`, with `effect-diagram` kept as a thin package that re-exports them)
only once LAY-02 holds inside the one package, so the split moves files and changes no imports (plan phase 6).

**Held by:** review, until the split.

## LAY-02: The layers

Every file belongs to exactly one group. A group MUST import only the groups its row lists, and only through their
public modules (LAY-05). Imports never go up a layer, and never sideways to a group that its row doesn't list.

| Layer | Group     | Public modules today                                  | Internal folders today                                                                                                              | May import                                     |
| ----- | --------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| 0     | `doc`     | Part, Problem, Patch, Data, GraphView, Kernel, Digest | `internal/model/*`, `internal/run/run.ts`, `internal/run/sliced.ts`, `internal/formats/lines.ts`                                    | (effect only)                                  |
| 1     | `grammar` | Grammar                                               | `internal/formats/grammar.ts`, `grammarTypes.ts`                                                                                    | doc                                            |
| 1     | `scale`   | Scale, Time                                           | (none)                                                                                                                              | doc                                            |
| 1     | `text`    | Text, FontFiles, `fonts/geist`                        | `internal/scene/text.ts`, `textTypes.ts`, `geist.ts`                                                                                | (effect only)                                  |
| 1     | `scene`   | Scene, Look, Color, Frame                             | `internal/scene/scene.ts`, `outline.ts`, `hit.ts`, `lint.ts`, `space.ts`, `image.ts`, `defs.ts`, `sceneTypes.ts`, `internal/look/*` | doc, text                                      |
| 1     | `layout`  | Layout, Track                                         | `internal/layout/**`                                                                                                                | doc                                            |
| 2     | `render`  | Svg, Png, Frames, Assets                              | `internal/scene/svg.ts`, `svgDefs.ts`, `internal/render/*`                                                                          | doc, text, scene                               |
| 2     | `motion`  | Motion                                                | `internal/motion/*`                                                                                                                 | doc, scene                                     |
| 2     | `drag`    | Drag, DragTesting                                     | `internal/drag/**`                                                                                                                  | doc, text, scene, layout, motion               |
| 3     | `core`    | Diagram, Fit, Mermaid, `kit/*`                        | `internal/run/*` (but run.ts, sliced.ts), `internal/formats/mermaid/*`, `internal/kits/*`                                           | doc, grammar, scale, text, scene, layout, drag |
| 4     | `types`   | `types/*`, Types                                      | (none: a type's own modules are in its folder)                                                                                      | layers 0 to 3                                  |
| 5     | `board`   | Board, `ui/*`                                         | `internal/board/*`                                                                                                                  | layers 0 to 3                                  |
| 5     | `agent`   | Agent                                                 | `internal/agent/*`                                                                                                                  | layers 0 to 3                                  |
| 5     | `cli`     | Cli, and `packages/effect-diagram-cli`                | `internal/cli/*`                                                                                                                    | layers 0 to 4, agent                           |
| 5     | `testing` | `testing/*`                                           | `internal/testing/*`                                                                                                                | layers 0 to 3, board, agent                    |

`src/index.ts` is outside the layers: it only re-exports (LAY-03).

The type kit is core's `kit/*` modules (`effect-diagram/kit/Model`, `kit/Mermaid`, `kit/Draw`, `kit/Graph`, …): what a
type is written with, built in or not. The built-in types reach core only through them and core's other public
modules.

`drag` sits below `core` because the engine knows nothing of a diagram: a session is handed a `Drag.Target`, which
checks and draws a state (`apply`, `render`), and `Diagram.draggable` makes one of a diagram. A board and an agent
drive it through `Drag` alone (`mainMarks`, `specAt`, `moves`, `start`, `transitions`). Its feel laws read the
engine's memory, so they stay beside it, in `DragTesting`, which `testing`'s `dragFeel` runs on a type's models.

The layers test lists today's violations (its `KNOWN` table), each with the plan phase that removes it. Each is a reach
into another group's internal modules (LAY-05): `ui/testing.ts` (board) makes its board with `Board.makeRecorded`, as
`TestSession` does, so no import goes to a group the table doesn't allow.

**Held by:** `packages/effect-diagram/test/architecture/layers.test.ts`, which assigns every file under `src/` to one
group, fails on a file it can't place, and fails on an import its group's row doesn't allow but for the ones it
lists. It also fails on a listed violation that no longer occurs, so the list only shrinks.

## LAY-03: Exports and barrels

- The package's `exports` map gives one entry per public module (`./Diagram`, `./types/flowchart`, ...) and MUST block
  `./internal/*` with `null`.
- `src/index.ts` MUST hold only `export * as Name from "./Name.ts"` lines and comments: no flat `export *`, no code. It
  is for documentation and quick scripts; library code and pages import by path.
- No other `index.ts` barrels, except `src/testing/index.ts` and the per-type entry points the exports map names.
- `sideEffects: false` stays set. A module MUST have no effect when imported: nothing registers, nothing runs.

**Held by:** `bench/gates/api.ts` (the declared API), `bench/gates/packed.ts` (the packed package installs and its
entries resolve), `bench/gates/pure.ts` (LAY-08).

## LAY-04: Folders and names

- Public modules are `PascalCase.ts` at the top of `src/`. Internal modules are `camelCase.ts` under
  `src/internal/<domain>/`, where `<domain>` names a group's concern (`model`, `layout`, `scene`, `look`, `motion`,
  `drag`, `formats`, `board`, `agent`, `cli`, `testing`, `run`, `kits`).
- Under `src/ui/`, past its two entries (`BoardView.ts` for `effect-diagram/ui`, `testing.ts` for
  `effect-diagram/ui/testing`), files are `camelCase.ts`, in folders named for what they draw (`ui/drawing/`,
  `ui/board/`). They import `effect/ui`, so they live there, not under `internal/` (LAY-08).
- A folder or file is named for what it does. `utils`, `helpers`, `common`, `misc`, `shared` and `types` (for a file of
  type declarations) are forbidden names.
- The types a public module shares with its implementation, with the Schemas and type ids they are built from, live in
  `internal/<domain>/<module>Types.ts` (`layoutTypes.ts`, `dragTypes.ts`), and the public module re-exports them. The
  implementation imports them from there, never from the public module, so the two never import each other (LAY-06).
- Tests import a public module by its package path (`effect-diagram/Scene`), as a user would. A test of an internal
  module MAY import it by relative path.

**Held by:** review; the layers test fails on a file under `src/` outside the known folders.

## LAY-05: Internal modules stay internal

A module under `internal/` MUST be imported only by modules of its own group. Another group gets at the behaviour
through the owning group's public module. If a second group needs an internal helper, that helper is either part of
the owner's public API (make it public, with a doc comment) or belongs to a lower group.

Agent, cli and testing reach doc and board through such seams: `Patch.applyUnchecked` applies a patch to input that
need not decode, `Data.printLines`, `Data.linesType` and `Data.lineTokens` give the line form without a decode,
`Diagram.typeOf` and `Diagram.isCodec` say what a served entry is, and `Board.makeRecorded` makes a board that keeps
its log and says when it is idle. The board patches its look with Effect's `JsonPatch` and finds parts with `Part`'s
pointers. Its views draw with `Svg`'s writer pieces (`describeMark`, `markFilter`, `groupFilter`, `writeNode` and the
formats beside them), public for any renderer of one's own, and it plays a transition's reduced form with
`Motion.reducedTransition`, which brings no timeline's builder.

The built-in types (layer 4) MUST NOT import `internal/*`: they are written with the public type kit (`kit/*`).

**Held by:** the layers test: an import of another group's internal module fails unless the test lists the pair of
groups, with the phase that removes it (none is left: phase 3 removed those of layers 0 to 2, phase 5 the rest). The docs
app already imports only public entries (oxlint's `apps/docs/**` override).

## LAY-06: No import cycles

There MUST be no import cycle between files: value imports and `import type` both count, because a type-only cycle
still ties the modules into one unit that can't be split into packages.

**Held by:** oxlint `import/no-cycle` with `ignoreTypes: false`, over the whole repo. Phase 1 removed every cycle in
`src/`, type imports included.

## LAY-07: File size

A file under `src/` MUST have at most 500 code lines (blank lines and comment-only lines don't count). There are no
per-file exceptions: a file over the cap is split along its responsibilities (a layout engine into ranking, ordering,
coordinates and routing, say), not by moving lines into a second file at random. A test file SHOULD stay under 600.

There are no line budgets beyond this cap: the per-type and per-step line ceilings, and the `Step:` trailers that
counted them, are gone (2026-12-08).

**Held by:** oxlint `max-lines` (`max: 500`, `skipBlankLines`, `skipComments`) in the last override of
`.oxlintrc.json`, which a group joins whole once plan phase 3 or 5 has cleaned it, and the types a type at a time (the
layers test fails on a group, or a type, that is in part); the whole package by the end of phase 5. `doc`
(phase 3.1), `grammar`, `scale` and `text` (phase 3.2), `scene` (phase 3.3), `layout` (phase 3.4), `render` and
`motion` (phase 3.5), `drag` (phase 5e.1, once it moved below core) and `core` (phase 5e.2) have joined: every group in
layers 0 to 3. Of the types, `info`, `railroad`, `packet`, `wardley` and `cynefin` have joined, with `Types.ts`
(phase 5e.3), then `block`, `c4` and `architecture` (phase 5e.4), then `mindmap`, `treeview`, `ishikawa` and
`treemap` (phase 5e.5), then the charts: `pie`, `xychart`, `radar`, `quadrant`, `sankey` and `venn` (phase 5e.6),
then the order types: `sequence`, `gantt`, `gitgraph`, `timeline`, `journey`, `eventmodeling` and `kanban` (phase
5e.7), then the graphs: `flowchart`, `swimlane`, `state`, `class`, `er`, `requirement`, `usecase` and `agentflow` (phase
5e.8). Every type is on the strict set, under the library's complexity cap of 20. Of layer 5, `agent` (phase 5f.1),
`cli` (phase 5f.2, with the CLI package's bin and host), `testing` (phase 5f.3) and `board` (phase 5f.4) have
joined, split into `internal/agent/*`, `internal/cli/*`, `testing/*` with `internal/testing/*`, and `internal/board/*`
with `ui/board/*` and `ui/drawing/*`. Every file under `src/` is on the strict set (2026-12-09) but `index.ts`, which
only re-exports, and none is over the line cap.

## LAY-08: Pure modules and no platform code

- Every module-level call MUST be marked `/*#__PURE__*/` (a `Context.Service` class's base, a `Layer`, a Schema built
  by a call), so a bundler drops what a page doesn't use.
- The library MUST NOT import `node:*`, `bun:*`, `bun` or `@effect/platform-*`, or use the `fetch`, `process` or `Bun`
  globals. Those belong to `packages/effect-diagram-cli`.
- Only `src/ui/` imports `effect/ui`.

**Held by:** `bench/gates/pure.ts`; oxlint's `no-restricted-imports` and `no-restricted-globals` overrides for
`packages/effect-diagram/src/**` (today).

## Exceptions

A deviation needs a comment on the line, in this form, and a sentence in the commit message:

```ts
// pattern-exception: LAY-07 — <why the rule can't hold here>
```

LAY-06 (cycles) and LAY-08 (platform code in the library) take no exceptions. The layers test checks that every such
comment names a rule and gives a reason, and that none names LAY-06 or LAY-08.
