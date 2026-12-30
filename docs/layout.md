# Layout: layers, imports and file size (LAY-01 to LAY-08)

How the code is arranged: which groups of modules exist, what each may import, where a file goes and how big it may
get. The companion, [patterns.md](patterns.md), says how the code inside a file is written.

MUST, MUST NOT, SHOULD and MAY are used as in RFC 2119. Each rule names what holds it: a check that runs today, or the
phase of the 2026-12-08 plan that turns the check on. Until a check is on, the rule still applies to new code: don't
add a violation, and fix one when you touch it.

## Where does this code go?

1. **A public module**, something a user imports: `packages/<group>/src/<PascalCase>.ts`, in the package of the group
   that owns it (the table under LAY-02), reached as `@effect-diagram/<group>/<Name>` and, through the umbrella, as
   `effect-diagram/<Name>`.
2. **Its implementation**, which no one outside the package imports:
   `packages/<group>/src/internal/<domain>/<camelCase>.ts`.
3. **A built-in diagram type**: `packages/types/src/types/<folder>/` (its model, layout, draw and Mermaid modules).
4. **Effect UI views**: `packages/board/src/ui/`, and the board's view `packages/board/src/BoardView.ts`, the only
   modules that import `effect/ui`.
5. **Test helpers that users run against their own types**: `packages/testing/src/testing/`.
6. **Platform code** (files, processes, the network, Bun) and anything deployable or runnable on a host: `apps/<name>`
   (`apps/cli`, the command on Bun, published as `effect-diagram-cli`; `apps/docs`, the docs site), never `packages/`.
   Every package under `packages/` is a library with no platform code (LAY-08).
7. **A new package**: only if it passes LAY-01.
8. **An example**, a diagram type built on the public API alone (Parcel): `examples/<name>/`, a
   private workspace package with its own tests. It imports only `effect-diagram/<entry>`, `effect/<module>` and its
   own files, and is held to the library's source rules.

## LAY-01: What earns a package

Each package MUST be a library that someone with no interest in diagrams would still install: a document model with
patches and pointers, a line-grammar reader and writer, D3-style scales, text measurement, a 2D scene with looks, graph
layout, rendering, animation, a drag engine. A package that exists only to hold code that another package needs is not
one: generic `utils`, `helpers`, `shared`, `common` or `misc` packages and folders are forbidden.

Each group below is a package, `packages/<group>`, published as `@effect-diagram/<group>` (plan phase 6, once LAY-02
held inside the one package, so the split moved files and changed no behaviour). `effect-diagram`
(`packages/effect-diagram`) is a thin package that re-exports them at the paths they had when the library was one
package. The command is a deployable, so it lives under `apps/`: `apps/cli`, published as `effect-diagram-cli`.

**Held by:** review; the layers test holds each package's package.json to the packages its code imports.

## LAY-02: The layers

Every file belongs to exactly one group. A group MUST import only the groups its row lists, and only through their
public modules (LAY-05). Imports never go up a layer, and never sideways to a group that its row doesn't list.

| Layer | Group     | Public modules today                                                                                                                           | Internal folders today                                                                                                                                                                                                                                                                   | May import                                                    |
| ----- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| 0     | `doc`     | Part, Problem, Patch, Data, Order, GraphView, Kernel, Digest, Observe                                                                          | `internal/model/*`, `internal/observe/*`, `internal/formats/lines.ts`                                                                                                                                                                                                                    | (effect only)                                                 |
| 1     | `grammar` | Grammar                                                                                                                                        | `internal/formats/engine.ts`, `pieces.ts`, `statements.ts`                                                                                                                                                                                                                               | doc                                                           |
| 1     | `scale`   | Scale, Time                                                                                                                                    | (none)                                                                                                                                                                                                                                                                                   | doc                                                           |
| 1     | `text`    | Text, FontFiles, `fonts/geist`                                                                                                                 | `internal/scene/text.ts`, `textTypes.ts`, `geist.ts`                                                                                                                                                                                                                                     | (effect only)                                                 |
| 1     | `scene`   | Scene, Look, Color, Viewport, Camera, Units, Visual, Geometry, Pen, Shape                                                                      | `internal/scene/scene.ts`, `marks.ts`, `outline.ts`, `ids.ts`, `trace.ts`, `lint.ts`, `legible.ts`, `finish.ts`, `space.ts`, `image.ts`, `guards.ts`, `place.ts`, `recent.ts`, `color.ts`, `manifest.ts`, `sceneTypes.ts`, `internal/look/*`, `internal/visual/*`, `internal/geometry/*` | doc, text                                                     |
| 1     | `layout`  | Layout, Solver, Track, Elk                                                                                                                     | `internal/layout/**`                                                                                                                                                                                                                                                                     | doc, text, scene                                              |
| 2     | `render`  | Svg, Png, Frames, Assets, Video                                                                                                                | `internal/svg/*`, `internal/render/*`                                                                                                                                                                                                                                                    | doc, text, scene                                              |
| 2     | `morph`   | Curve, Spring, Morph, Transition                                                                                                               | `internal/morph/*`                                                                                                                                                                                                                                                                       | doc, text, scene                                              |
| 2     | `motion`  | Motion, Signal, Position, FrameClock, Preferences, Player, Script, Move, Manner, Mix, Pose, Page, Host, Film, View, ScriptTesting, HostTesting | `internal/motion/*`                                                                                                                                                                                                                                                                      | doc, text, scene, morph                                       |
| 2     | `drag`    | Drag, DragTesting                                                                                                                              | `internal/drag/**`                                                                                                                                                                                                                                                                       | scene, morph; of doc, `Observe` only                          |
| 3     | `core`    | Actor, Diagram, DragTarget, Fit, Mermaid, Story, `kit/*`                                                                                       | `internal/run/*`, `internal/catalog/*`, `internal/formats/mermaid/*`, `internal/kits/*`                                                                                                                                                                                                  | doc, grammar, scale, text, scene, layout, morph, motion, drag |
| 4     | `types`   | `types/*`, Types                                                                                                                               | (none: a type's own modules are in its folder)                                                                                                                                                                                                                                           | layers 0 to 3                                                 |
| 5     | `board`   | A11y, Board, BoardView, EventLog, Layers, Stage, ToolState, `ui/*`                                                                             | `internal/board/*`, `internal/stage/*`, `internal/eventlog/*`                                                                                                                                                                                                                            | layers 0 to 3                                                 |
| 5     | `agent`   | Agent, AgUi                                                                                                                                    | `internal/agent/*`                                                                                                                                                                                                                                                                       | layers 0 to 3                                                 |
| 5     | `cli`     | Cli (its host on Bun is `apps/cli`)                                                                                                            | `internal/cli/*`                                                                                                                                                                                                                                                                         | layers 0 to 4, agent                                          |
| 5     | `testing` | `testing/*`                                                                                                                                    | `internal/testing/*`                                                                                                                                                                                                                                                                     | layers 0 to 3, board, agent                                   |

`src/index.ts` is outside the layers: it only re-exports (LAY-03).

The type kit is core's `kit/*` modules (`effect-diagram/kit/Model`, `kit/Mermaid`, `kit/Draw`, `kit/Graph`, …): what a
type is written with, built in or not. The built-in types reach core only through them and core's other public
modules.

`morph` sits below `motion` and `drag` because both blend scenes and neither should own the arithmetic: a curve, a
spring step, a union-mark blend and a two-scene transition are pure functions of scenes and numbers. Motion plays
them on a clock; drag blends a snapshot's states by weight. Neither imports the other for it.

`drag` may import one module of `doc`, `@effect-diagram/doc/Observe`, to say what a session does as typed events to the
sink in effect. It MUST NOT import another: a drag knows nothing of a model's parts, patches or problems (spec 04 §2).
The layers test names the module itself (`MAY_MODULES`), so `doc` stays off the drag's row.

`core` may import `motion` because every diagram type is a script's actor: `Actor.make` and a type's `motion`
option name motion's types, as `DragTarget.make` and the `drag` option name drag's. Motion knows nothing of a
diagram: an actor is handed to `Script.plan`, and `Actor.make` makes one of a type.

What a page needs to draw, `Diagram`, `kit/*` and the built-in types, MUST load no `drag`, `motion` or `morph` when it
runs: these modules, and all that they load, take only types from the three (`import type`). `DragTarget`, `Actor` and
`Story` are entries of their own for that.

`drag` sits below `core` because the engine knows nothing of a diagram: a session is handed a `Drag.Target`, which
checks and draws a state (`apply`, `render`), and `DragTarget.make` makes one of a diagram. A board and an agent
drive it through `Drag` alone (`mainMarks`, `specAt`, `moves`, `start`, `transitions`). Its feel laws read an engine
through `Drag` alone, its session and its previews, never its memory, so the real engine and a planted one are checked
alike (`test/architecture/feel-blind.test.ts` holds their imports to Effect, the scene, `Morph`, their own modules and
`Drag`'s types). They stay beside it, in `DragTesting`, which `testing`'s `dragFeel` runs on a type's models.

The layers test lists today's violations (its `KNOWN` table), each with the plan phase that removes it. Each is a reach
into another group's internal modules (LAY-05): `ui/testing.ts` (board) makes its board with `Board.makeRecorded`, as
`TestSession` does, so no import goes to a group the table doesn't allow.

**Held by:** `packages/effect-diagram/test/architecture/layers.test.ts`, which fails on a file under a group's `src/`
that its table places in another group, or in none, on a file of `drag`, `motion` or `morph` that a drawing loads, and on
an import its group's row doesn't allow but for the ones it lists. It also fails on a listed violation that no longer
occurs, so the list only shrinks.

## LAY-03: Exports and barrels

- Each package's `exports` map gives one entry per public module (`./Diagram`, `./types/flowchart`, ...), at the
  subpath it had in the one package, and MUST block `./internal/*` with `null`. The umbrella's map keeps every path,
  each a module that only re-exports the group's entry.
- The umbrella's `src/index.ts` MUST hold only `export * as Name from "./Name.ts"` lines and comments: no flat
  `export *`, no code. It is for documentation and quick scripts; library code and pages import by path.
- No other `index.ts` barrels, except `src/testing/index.ts` and the per-type entry points the exports map names.
- `sideEffects: false` stays set. A module MUST have no effect when imported: nothing registers, nothing runs.

**Held by:** `bench/api.ts` (the declared API), `bench/gates/packed.ts` (the packed package installs and its
entries resolve), `bench/gates/pure.ts` (LAY-08).

## LAY-04: Folders and names

- Public modules are `PascalCase.ts` at the top of `src/`. Internal modules are `camelCase.ts` under
  `src/internal/<domain>/`, where `<domain>` names a group's concern (`model`, `layout`, `scene`, `look`, `motion`,
  `drag`, `formats`, `board`, `agent`, `cli`, `testing`, `run`, `kits`, `observe`).
- Under `src/ui/`, past its two entries (`BoardView.ts` for `effect-diagram/ui`, `testing.ts` for
  `effect-diagram/ui/testing`), files are `camelCase.ts`, in folders named for what they draw (`ui/drawing/`,
  `ui/board/`). They import `effect/ui`, so they live there, not under `internal/` (LAY-08).
- A folder or file is named for what it does. `utils`, `helpers`, `common`, `misc`, `shared` and `types` (for a file of
  type declarations) are forbidden names.
- The types a public module shares with its implementation, with the Schemas and type ids they are built from, live in
  `internal/<domain>/<module>Types.ts` (`layoutTypes.ts`, `dragTypes.ts`), and the public module re-exports them. The
  implementation imports them from there, never from the public module, so the two never import each other (LAY-06).
- A package's own tests live in `packages/<group>/test`. They import the group and those its row lists by name
  (`@effect-diagram/scene/Scene`), never an internal module; a package that only the tests import is in the
  `devDependencies`. The command's run on real files (`@effect/platform-bun/BunFileSystem`). Tests of the whole library
  live in `packages/effect-diagram/test` and import a public module by its path there (`effect-diagram/Scene`), as a user
  would; one of an internal module MAY import it by relative path (docs/testing.md).

**Held by:** review; the layers test fails on a file under `src/` outside the known folders, and on what a package's own
tests may not import.

## LAY-05: Internal modules stay internal

A module under `internal/` MUST be imported only by modules of its own group. Another group gets at the behaviour
through the owning group's public module. If a second group needs an internal helper, that helper is either part of
the owner's public API (make it public, with a doc comment) or belongs to a lower group.

Agent, cli and testing reach doc and board through such seams: `Patch.applyUnchecked` applies a patch to input that
need not decode, `Data.printLines`, `Data.linesType` and `Data.lineTokens` give the line form without a decode,
`Diagram.typeOf` and `Diagram.isCodec` say what a served entry is, and `Board.makeRecorded` makes a board that keeps
its log and says when it is idle. The board patches its look with Effect's `JsonPatch` and finds parts with `Part`'s
pointers. Its views draw from `Svg.elements`, the tree the SVG writer writes, public for any renderer of one's own, and it plays a transition's reduced form with
`Transition.reduced`, which brings no timeline's builder.

The built-in types (layer 4) MUST NOT import `internal/*`: they are written with the public type kit (`kit/*`).

**Held by:** the layers test: an import of another group's internal module fails unless the test lists the pair of
groups, with the phase that removes it (none is left: phase 3 removed those of layers 0 to 2, phase 5 the rest). The docs
app already imports only public entries (oxlint's `apps/docs/**` override), and so do the examples (oxlint's
`examples/*/src/**` override, and the layers test over their sources and tests).

## LAY-06: No import cycles

There MUST be no import cycle between files: value imports and `import type` both count, because a type-only cycle
still ties the modules into one unit that can't be split into packages.

**Held by:** oxlint `import/no-cycle` with `ignoreTypes: false`, over the whole repo. Phase 1 removed every cycle in
`src/`, type imports included.

## LAY-07: File size

A file MUST have at most 800 code lines (blank lines and comment-only lines don't count): the library's sources, the
CLI package, the tests, the bench and the docs app alike. There are no per-file exceptions: a file over the cap is
split along its responsibilities (a layout engine into ranking, ordering, coordinates and routing, say), not by moving
lines into a second file at random. A test file is split by concern, and keeps every test.

There are no line budgets beyond this cap: the per-type and per-step line ceilings, and the `Step:` trailers that
counted them, are gone (2026-12-08).

**Held by:** oxlint `max-lines` (`max: 800`, `skipBlankLines`, `skipComments`; 500 until the 2026-12-16 cleanup) in the root rules of `.oxlintrc.json`,
with the rest of the strict set and a complexity cap of 20, for every file (phase 5g.2c, 2026-12-09). The layers test
fails if an override sets another cap. Until then a ratchet held the strict set off at the root, and each area joined
a list in the last override once it was clean: the groups of layers 0 to 3 in phases 3.1 to 5e.2, the types a type at
a time in 5e.3 to 5e.8, layer 5 in 5f, then the bench, the docs app and the tests in 5g.2.

## LAY-08: Pure modules and no platform code

- Every module-level call MUST be marked `/*#__PURE__*/` (a `Context.Service` class's base, a `Layer`, a Schema built
  by a call), so a bundler drops what a page doesn't use.
- The library MUST NOT import `node:*`, `bun:*`, `bun` or `@effect/platform-*`, or use the `fetch`, `process` or `Bun`
  globals. Those belong to `apps/` (`apps/cli`, the command's host on Bun).
- Only `src/ui/` imports `effect/ui`.

**Held by:** `bench/gates/pure.ts`, over every library package's `src/` and every example's; oxlint's
`no-restricted-imports` and `no-restricted-globals` overrides for every library package's `src/**` and every example's;
and `appsCliBoundaryLaw` (`packages/effect-diagram/test/architecture/boundary.test.ts`, specs/01 §3.8), which reads
every module under every folder of `packages/` through TypeScript's parser: no platform import, no platform global, no
platform dependency in a manifest, no other package's `internal/` module, no relative import out of its package, and no
cycle among the workspace's packages, by manifest or by import. The command is `apps/cli`.

## Exceptions

A deviation needs a comment on the line, in this form, and a sentence in the commit message:

```ts
// pattern-exception: LAY-07 — <why the rule can't hold here>
```

LAY-06 (cycles) and LAY-08 (platform code in the library) take no exceptions. The layers test checks that every such
comment names a rule and gives a reason, and that none names LAY-06 or LAY-08.
