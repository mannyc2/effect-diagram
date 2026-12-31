/**
 * The probe contract (types only). A probe is a small per-worktree adapter that lets bench/measure.ts time the same
 * work on any API (such as the package probe at probes/rewrite.ts).
 * Ported from research/baseline/probe.ts; the hot paths (r5's probes), the fresh layout, the typeDraw warm rule, the
 * drag percentiles and the audit's drawings are additions.
 *
 * Rules a probe keeps, so numbers stay comparable:
 * - The module's top level imports nothing from the worktree (type imports aside). Every capability is a loader,
 *   `(context) => Promise<operation>`, that imports what that one measure needs, so a fresh-process measure
 *   (firstDraw, firstBoard) loads only that, and an in-process one pays its imports outside the timed region.
 * - firstDraw, firstBoard and typeDraw reach the library through PUBLIC entries only (`context.entry`), as a
 *   consumer would. layout, drag, heap and elements may use internals, to time the same operation the worktree's
 *   own bench times (they calibrate against it).
 * - Fixture conversion (plain JSON to the library's own model) happens in the loader or the prepare step, never in
 *   the timed thunk. A timed thunk throws when the library reports failure, so an error is never timed as a success.
 * - Any capability may be left out: measure.ts reports that measure as `unsupported` for the worktree. A loader (or
 *   the operation it returns) may also throw an Error whose `name` is "Unsupported" when the modules it needs do not
 *   exist yet: the measure, or that row, reports `unsupported` with the error's message as the reason.
 * - Fixtures are plain JSON in bench/fixtures (see make-fixtures.ts for where each comes from). Their shapes
 *   are below; `ModelJson` values are today's models as data, which a probe converts to its own.
 */

// ---------------------------------------------------------------------------------------------------------------
// Fixtures: plain JSON, read once by the runner and handed to the probe.
// ---------------------------------------------------------------------------------------------------------------

export interface Point {
  readonly x: number
  readonly y: number
}

/** A node of a graph fixture. `group` names a group's id, `lane` a lane's id. */
export interface GraphNode {
  readonly id: string
  readonly label: string
  readonly group?: string
  readonly lane?: string
}

export interface GraphEdge {
  readonly from: string
  readonly to: string
  readonly label?: string
}

/** A group; `group` nests it in another group. */
export interface GraphGroup {
  readonly id: string
  readonly label?: string
  readonly group?: string
}

export interface GraphLane {
  readonly id: string
  readonly label?: string
}

/** A step of a walk through the graph: the nodes it shows and its note. */
export interface GraphStep {
  readonly nodes: ReadonlyArray<string>
  readonly note?: string
}

/**
 * A graph as plain data: what bench/graphs.ts `random` and `stress` and bench/drag.ts `hundred` build at 9fed63dc.
 * No geometry. `layout.type` is today's layout name ("columns" for the drag's hundred nodes); absent means the
 * type's default (a layered flow).
 */
export interface Graph {
  readonly title: string
  readonly nodes: ReadonlyArray<GraphNode>
  readonly edges: ReadonlyArray<GraphEdge>
  readonly groups?: ReadonlyArray<GraphGroup>
  readonly lanes?: ReadonlyArray<GraphLane>
  readonly steps?: ReadonlyArray<GraphStep>
  readonly layout?: { readonly type: string }
}

/** A part a pointer presses: a node by id, or the line from one node to another. */
export type Part = { readonly node: string } | { readonly edge: readonly [from: string, to: string] }

/** A diagram model as today's library writes it (a Flowchart model or a `Diagram.make` spec), as JSON. */
export type ModelJson = { readonly [key: string]: unknown }

/** fixtures/heap.json, as the runner hands it over. */
export interface HeapFixture {
  /** A `Diagram.make` spec: twelve steps in a chain, every fourth line labelled. */
  readonly flow: ModelJson
  readonly steps: number
  /** examples/ptr.ts `feeds`, a columns flowchart of ten nodes, as today's Flowchart model. */
  readonly feeds: ModelJson
  /** The rooms a board finds itself in: none yet (null), a desk's, a tablet's and a phone's. */
  readonly rooms: ReadonlyArray<number | null>
}

/** A Mermaid type's name as today's library names it ("flowchart", "gitGraph", "quadrantChart", ...). */
export type TypeName = string

// ---------------------------------------------------------------------------------------------------------------
// What the runner gives a loader.
// ---------------------------------------------------------------------------------------------------------------

export interface Context {
  /** The worktree's absolute path. */
  readonly worktree: string
  /** The package's absolute path (the worktree, or the config's `packageDir` in it). */
  readonly packageDir: string
  /**
   * The absolute path of a public entry ("." , "./types", "./mermaid", "./ui", ...) as the package's `exports`
   * resolves it for this run: through the source condition when `from` is "source", through `import`/`default`
   * (the built files) when it is "dist". Throws for a subpath the package does not export.
   */
  readonly entry: (subpath: string) => string
  /**
   * The absolute path of a file, from the package's root. A module under src/ the package does not hold is the one
   * its group's package holds at that path (the library split into a package per group, plan phase 6).
   */
  readonly file: (relative: string) => string
  /** A bare module (such as "effect" or "effect/ui/html") resolved from the package's root, as its code resolves it. */
  readonly resolve: (specifier: string) => string
  /** Whether the package exports a subpath under this run's conditions (an entry that does not exist yet is false). */
  readonly has: (subpath: string) => boolean
  readonly runtime: "bun" | "node"
  readonly from: "source" | "dist"
}

export type Loader<A> = (context: Context) => Promise<A>

// ---------------------------------------------------------------------------------------------------------------
// The measures.
// ---------------------------------------------------------------------------------------------------------------

/**
 * 7. layout: given a graph, prepare it (untimed) and return the thunk that places it, the operation the worktree's
 * bench times as layout (today: `Arrange.draw(diagram, Algorithm.choose(Data.ALL, layout))`, no paint). The runner
 * times it twice: on one prepared graph (the baseline's method, identity caches warm) and fresh (BUDGETS `time`:
 * each timed call on its own structuredClone of the fixture, prepared before timing).
 */
export type Layout = (graph: Graph) => () => void

/**
 * 8. drag: a subject for one part of the drag's hundred-node flowchart, timed as bench/drag.ts times it.
 * `H` is the probe's own held-drag value and `M` its own move result; the runner never looks inside them.
 */
export interface DragSubject<H = unknown, M = unknown> {
  /** The middle of the part on the drawing, where the pointer presses. */
  readonly from: Point
  /** A start: the drag made and pressed afresh, every candidate probed. Timed. */
  readonly press: () => H
  /** How many candidates (targets) the held drag probed. Untimed. */
  readonly candidates: (held: H) => number
  /** A step: one pointer move. Timed alone. */
  readonly move: (held: H, pointer: Point) => M
  /** The held drag after a move. Untimed. */
  readonly next: (moved: M) => H
  /** The move's preview (what a frame draws). Timed with the move as a frame. Optional. */
  readonly preview?: (moved: M) => void
  /** A prepared start: runs the preparation to its end (untimed), then returns the press to time. Optional. */
  readonly prepared?: () => () => H
}

export type Drag = (graph: Graph, part: Part) => DragSubject

/**
 * 9. heap: three workloads a page repeats, each made fresh (setup untimed) and run `warm` + `times` times by the
 * runner between two readings of the heap after a full collection (bench/heap.ts's method; Bun only). With
 * `littleDrags`, the runner also reads what thousands more drags keep, in cells of data and in bytes
 * (lib/runner/heap.ts).
 */
export interface HeapWork {
  /** "a thousand diagrams read and drawn on a board": the flow made anew, drawn before the board has a room, then checked and drawn fitted to a room. */
  readonly diagrams: () => (index: number) => void
  /** "one board measured a thousand times": the same diagram drawn with one card measured another size, in each room in turn. */
  readonly measures: () => (index: number) => void
  /**
   * "a hundred drags of a node, PTR's feeds": a node grabbed, moved twice onto the node two after it, released, and
   * its drop kept. A drag whose renders run on the event loop returns a promise, and the runner waits for it.
   */
  readonly drags: () => (index: number) => void | Promise<void>
  /** The same drags on three nodes: what runs between the readings of what drags keep. */
  readonly littleDrags?: () => (index: number) => void | Promise<void>
}

export type Heap = (fixture: HeapFixture) => HeapWork

/** One example as a board ships it. The runner counts bytes (UTF-8) and elements (`<` then a letter) itself. */
export interface Shown {
  /** The HTML the board ships before it has measured its room (comment markers removed). */
  readonly shipped: string
  /** Each form the board can draw in, rendered alone (today: the drawing in a wide room and in the narrowest). The larger by bytes is the one held. */
  readonly forms?: ReadonlyArray<string>
  /** How many rooms the board was read in for a layout shift, and each shift found (a sentence each). */
  readonly readings?: number
  readonly shifts?: ReadonlyArray<string>
  /** The rooms (px) where a flow fitted on the page is drawn another way once it has measured. Watched, not held. */
  readonly refits?: ReadonlyArray<number>
}

/**
 * 10. elements: the HTML and element counts of board renders, as bench/ui/elements.ts reports them. Each returns
 * undefined for an input a page would show problems for instead of a board (it fails its type's check).
 */
export interface Elements {
  /** A flowchart (today's Flowchart model as JSON) on the interactive board a page draws it on. */
  readonly board: (diagram: ModelJson) => Shown | undefined
  /** Mermaid flowchart text read into a flowchart, then shown as `board` shows one. */
  readonly boardFromMermaid: (text: string) => Shown | undefined
  /** Any other Mermaid text drawn as the build draws it, on the still board. */
  readonly figure: (text: string) => Shown | undefined
}

/**
 * 13. typeDraw: given a type's fixture, prepare (untimed) and return the thunk that reads the Mermaid text, checks
 * the model, draws it and writes the SVG string. Public entries only.
 */
export type TypeDraw = (type: TypeName, mermaid: string) => () => string

/**
 * 11 and 12. firstDraw and firstBoard: run once in a fresh process, from its start to the first SVG string of the
 * flowchart fixture's Mermaid text (firstDraw), or to the first server-rendered HTML of an interactive Effect UI
 * board of it (firstBoard). Public entries only, imported inside the loader.
 */
export type First = (mermaid: string) => string | Promise<string>

/**
 * One hot path of r5 (research/r5-perf/prof/hot.ts), as BUDGETS `hot` and `parse` name them. `input` makes the op's
 * input (called once per op, before timing, when the row is timed fresh); `run` is the timed operation.
 */
export interface HotOp<I = unknown> {
  /** How many items one op covers (corpus models, wraps), for the report. */
  readonly items?: number
  readonly input: () => I
  readonly run: (input: I) => unknown
}

/**
 * r5's modes: each makes the op over the corpus (loadCorpus() from test/corpus/*-docs.json) or the 200-node graph (graphs.json). Making it
 * (reading the corpus, importing what the path needs) is untimed and may be async.
 */
export interface Hot {
  /** `check --fresh`: every corpus model that reads, checked (a fresh copy per op). */
  readonly check?: (corpus: Corpus) => HotOp<any> | Promise<HotOp<any>>
  /** `draw --fresh`: every corpus model that checks, drawn to a scene (no SVG). */
  readonly draw?: (corpus: Corpus) => HotOp<any> | Promise<HotOp<any>>
  /** `paint`: every drawn corpus scene written as SVG. */
  readonly paint?: (corpus: Corpus) => HotOp<any> | Promise<HotOp<any>>
  /** `label-cold`: the 4,402 wraps today's corpus drawings make (wraps.json), each measured without a cache. */
  readonly textWraps?: (wraps: Wraps) => HotOp<any> | Promise<HotOp<any>>
  /** `ssr-200 --fresh`: the 200-node graph's board, rendered to HTML on the server before it measures its room. */
  readonly boardFirstHtml?: (graph: Graph) => HotOp<any> | Promise<HotOp<any>>
  /** `parse`: every corpus text read with the Mermaid readers. */
  readonly parse?: (corpus: Corpus) => HotOp<any> | Promise<HotOp<any>>
}

/** Every documented Mermaid example, file by file (loaded from test/corpus/*-docs.json via loadCorpus()). */
export interface Corpus {
  readonly files: { readonly [file: string]: ReadonlyArray<string> }
}

/** wraps.json: one [text, maxWidth, size in px] per label today's corpus drawings wrap (r5's `wordsOf`). */
export interface Wraps {
  readonly wraps: ReadonlyArray<readonly [text: string, maxWidth: number, size: number]>
}

/** What the render audit draws: one Mermaid text at a room width, as SVG, with what the drawing reported. */
export interface Drawn {
  readonly svg: string
  readonly form?: string
  readonly problems?: ReadonlyArray<{ readonly code: string; readonly severity?: string; readonly message?: string }>
}

/** The audit's drawing (bench/audit): undefined for a text the library does not read. `width` absent: natural. */
export type DrawAt = (
  mermaid: string,
  options: { readonly width?: number; readonly scheme?: "light" | "dark" | "auto" }
) => Drawn | undefined

/**
 * 14. motion: BUDGETS `motion`, s4's morph bench. Given two Mermaid texts and the widths to draw them at, the probe
 * draws both (untimed) and returns the morph between the drawings. Public entries only.
 */
export interface Morph {
  /** The transition over `duration` ms, as its frame at a time (the runner times this call: the setup a page pays). */
  readonly make: (duration: number) => (t: number) => unknown
  /** A frame written as SVG. */
  readonly write: (frame: unknown) => string
  /** Marks in a frame, for the report. */
  readonly marks: (frame: unknown) => number
}

export type Motion = (
  from: { readonly mermaid: string; readonly width: number },
  to: { readonly mermaid: string; readonly width: number }
) => Morph

export interface Probe {
  /** A short name for the reports. */
  readonly name: string
  /** What the probe calls, in a sentence per measure, for the reports. */
  readonly notes?: { readonly [measure: string]: string }
  readonly layout?: Loader<Layout>
  readonly drag?: Loader<Drag>
  readonly heap?: Loader<Heap>
  readonly elements?: Loader<Elements>
  readonly typeDraw?: Loader<TypeDraw>
  readonly firstDraw?: Loader<First>
  readonly firstBoard?: Loader<First>
  readonly hot?: Loader<Hot>
  readonly drawAt?: Loader<DrawAt>
  readonly motion?: Loader<Motion>
}
