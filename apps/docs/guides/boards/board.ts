// A live board over a flowchart: its drags, a rule that keeps edges on their nodes, one undo step for several edits,
// its view with three plugins, and an event log that boards share.
import * as Board from "effect-diagram/Board"
import * as BoardEventLog from "effect-diagram/Board/EventLog"
import * as BoardView from "effect-diagram/BoardView"
import * as DragTarget from "effect-diagram/DragTarget"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"

export const initial: Flowchart = {
  nodes: [{ id: "form", label: "Form" }, { id: "api", label: "API" }, { id: "queue", label: "Queue" }],
  edges: [{ id: "submit", from: "form", to: "api" }, { id: "enqueue", from: "api", to: "queue" }]
}

// A binding keeps two kinds of part in step. After every edit the board asks `react` what else must change, and lands
// the answer with the edit, as one commit and one undo step. Here: an edge whose node is gone goes with it.
export const edgesFollowNodes: Board.Binding<Flowchart> = {
  type: "edge-follows-node-delete",
  from: Flowchart.part("edges", "*"),
  to: Flowchart.part("nodes", "*"),
  react: (model) => {
    const ids = new Set(Array.map(model.nodes, (n) => n.id))
    const kept = Array.filter(model.edges, (e) => ids.has(e.from) && ids.has(e.to))
    if (kept.length === model.edges.length) return Option.none()
    // A type's `differ` gives the JSON Patch between two of its models.
    return Option.some(Flowchart.differ.diff(model, { ...model, edges: kept }))
  }
}

// A board lives as long as the scope it is made in, and asks for `Text.TextMetrics`.
export const make = (model: Flowchart) =>
  Board.make(Flowchart, model, {
    // The type's own drags, from its Schema's marks. This is also what a board runs given no target.
    target: DragTarget.make(Flowchart),
    bindings: [edgesFollowNodes],
    camera: { zoomSteps: [0.25, 0.5, 1, 2, 4], wheelBehavior: "zoom" }
  })

// Two edits as one undo step. `Flowchart.at` is an optic to one part by its collection and id, and `modify` writes
// through it; every edit is checked by the type before it lands, and fails with the problems when it does not check.
export const rename = (board: Board.Board<Flowchart>) =>
  board.pipe(
    Board.batch(
      Effect.andThen(
        board.modify(Flowchart.at("nodes", "api"), (node) => ({ ...node, label: "Gateway" })),
        board.modify(Flowchart.at("nodes", "queue"), (node) => ({ ...node, label: "Jobs" }))
      ),
      { history: "squash" }
    )
  )

// The board's view in Effect UI, for a parent's view to place with its own `h`: `view(h)`. A plugin is a value, so a
// page loads only the ones it names. What a plugin draws over the board (the minimap, the guides) shows once the board
// has a width: a browser's view measures its box, and anywhere else `board.resize(width)` says it.
export const viewOf = (board: Board.Board<Flowchart>) =>
  BoardView.make(board, {
    label: "Signup flow",
    plugins: [BoardView.plugins.zoomHud(), BoardView.plugins.minimap(), BoardView.plugins.snapGuides()]
  })

// Boards that edit one document together: each is made under `BoardEventLog.layer`, a store over the event log in
// context, and `sync` keeps it in step with the document as long as the scope. The host provides both: the layer,
// over the log itself (`effect/eventlog`'s `EventLog.layerEventLog` over a journal of its choosing).
export const shared = (model: Flowchart, documentId: string) =>
  Effect.gen(function*() {
    const board = yield* make(model)
    yield* BoardEventLog.sync(board, { documentId })
    return board
  })
