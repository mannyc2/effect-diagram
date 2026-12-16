/**
 * Boards in code: a live diagram session made, edited, undone and viewed by a program, and shared over an event log.
 * The board is a file under `boards/`, which test/guidePrograms.test.ts runs: what a batch, a binding and an undo leave is
 * worked by hand there, and the prose says the same.
 */
import { json } from "../src/Example.ts"
import { initial } from "./boards/board.ts"
import { code, drawing, file, type Guide, note, page, section, text } from "./guide.ts"

export const files = { board: "guides/boards/board.ts" } as const

export const guide: Guide = {
  group: "Drawing",
  files,
  page: (read) =>
    page({
      id: "boards",
      title: "Boards in code",
      lede: "Make a live board over a diagram, edit it with typed edits that undo as one step, keep its parts in " +
        "step with a rule, show it with Effect UI, and share it between people over an event log.",
      blocks: [
        section("what", "What a board is"),
        text(
          "what-is",
          "A board is a live session over one model: the model, its look, a version that grows with every commit, " +
            "an undo history, a camera, and the drag in hand. It is headless, so it runs on a server and in a test, " +
            "and a view draws it. [Dragging](/guides/dragging) shows boards from the reader's side; this page is " +
            "the program's side."
        ),
        file("board-code", files.board, read),
        drawing(
          "board-drawn",
          { format: "json", type: "flowchart", text: json(initial) },
          "The flowchart the board starts from."
        ),
        section("make", "Make one"),
        text(
          "make-what",
          "`Board.make(type, model, options)` gives a board that lives as long as the scope it is made in, so make " +
            "it in `Effect.scoped`, or in a page's own scope. It asks for `Text.TextMetrics`, which every preset of " +
            "`effect-diagram/Layers` provides: `Layers.browser` on a page, `Layers.test` in a test. Its options, " +
            "all optional:\n\n" +
            "- `target`: the drags. `Diagram.dragTarget(type)` is the type's own, read from its Schema, and " +
            "`Diagram.dragTarget(type, { drag })` adds a page's.\n" +
            "- `bindings`: rules that keep parts in step (below).\n" +
            "- `accept`: the page's veto, an Effect that answers `Board.accepted` or `Board.rejected(reason)` for " +
            "each change before it lands.\n" +
            "- `camera`: `zoomSteps`, `minZoom`, `maxZoom` and `wheelBehavior` (`\"zoom\"`, `\"pan\"` or " +
            "`\"none\"`).\n" +
            "- `look`, `width`, `history` (undo steps kept, 100), `animate`, `pin` and `replica`."
        ),
        section("read", "Read it"),
        text(
          "read-what",
          "`board.state` is a `SubscriptionRef`: `SubscriptionRef.get(board.state)` reads it now, and " +
            "`SubscriptionRef.changes(board.state)` is a stream of it. A state holds `model`, `scene`, `camera`, " +
            "`selection`, `problems`, `version`, `canUndo` and `canRedo`. `board.events` tells each `Edited`, " +
            "`Refused` and `Drawn`, `board.frames` gives one scene a frame, and `board.snapshot` is what an agent " +
            "looks at: the SVG, the model, its words and its problems."
        ),
        section("edit", "Edit it"),
        text(
          "edit-what",
          "Every edit is checked by the type before it lands, answers with the board's new version, and fails " +
            "with a `DiagramError` that holds the problems when it does not check. Three ways to write one:\n\n" +
            "- `board.edit(patch)`: a JSON Patch on the model, such as an agent sends or a problem's fix is.\n" +
            "- `board.update((model) => next)`: a function of the model, diffed into a patch by the type.\n" +
            "- `board.modify(optic, (part) => next)`: one part through an optic. `Flowchart.at(\"nodes\", " +
            "\"api\")` is the optic to the node `api`, typed by the Schema.\n\n" +
            "`board.undo` and `board.redo` step the history, and `board.restyle(patch)` edits the look the same way."
        ),
        text(
          "edit-batch",
          "`Board.batch(board, effect, { history })` runs several edits as one unit of history. With `\"squash\"` " +
            "they are one undo step, with `\"record\"` each stays its own, and with `\"ignore\"` none is kept. The " +
            "board is the first argument, or the batch is piped onto it as in the file, so a page with two boards " +
            "batches on each with no service to provide. In the file, `rename` makes two edits: the board's " +
            "version goes from 0 to 2, and one `undo` gives back both labels."
        ),
        section("bindings", "Keep parts in step"),
        text(
          "bindings-what",
          "A flowchart's edge must name two nodes, so a patch that only removes a node is refused: its edges " +
            "would dangle. A binding mends such an edit. The board asks `react` for the model the edit leaves, and " +
            "lands its answer with the edit. Here `board.edit([{ op: \"remove\", path: \"/nodes/2\" }])` removes " +
            "`queue`, the binding removes the edge `enqueue` in the same commit, and one `undo` gives back both. " +
            "`Patch.remove(type)(model, { collection, id })` builds the whole patch itself, the part and every " +
            "part that must name it, and needs no binding."
        ),
        note(
          "bindings-note",
          "A binding mends only what it answers for. An edit that adds a second node with the id `form` is still " +
            "refused, with `duplicate-id` and its fix, and the board stays as it was."
        ),
        section("view", "Show it"),
        text(
          "view-what",
          "`BoardView.make(board, options)` is the board's view in Effect UI. It answers a function of the " +
            "parent's `h`, so a component places it like any child: `view(h)`. It sends every press, key, wheel and " +
            "resize to the board and draws what the board shows; given no `width`, the server writes every form and " +
            "the live board starts in the one that fits. Its options are `scheme`, `label`, `key` (two boards in " +
            "one parent each need one) and `plugins`."
        ),
        text(
          "view-plugins",
          "A plugin is a value from `BoardView.plugins`, each in a module of its own, so a page ships only those it " +
            "names:\n\n" +
            "- `zoomHud()`: the zoom in the toolbar, in percent, with buttons out, in and back to 1.\n" +
            "- `minimap()`: the whole scene small in a corner, with the rectangle the camera shows; a press on it " +
            "centres the camera there.\n" +
            "- `snapGuides()`: guide lines while a drag lines the held part up with another.\n" +
            "- `build(options)`: the drawing revealed part by part from when the board mounts.\n" +
            "- `cards(card)`: a page's own component drawn over a part, and measured so the layout makes room.\n" +
            "- `copy(png)`: Control or Command with C copies the picture, as the PNG the function given makes.\n\n" +
            "A plugin of your own is a `BoardView.BoardPlugin`: what it draws over the board, what it adds to the " +
            "toolbar, and what Control or Command with a key does."
        ),
        code(
          "view-code",
          "ts",
          "import { Html } from \"effect/ui/html\"\nimport * as Schema from \"effect/Schema\"\n\n" +
            "// A page with nothing in it but the board's view.\n" +
            "const Page = Html.component({ name: \"Page\", model: Schema.Null, message: Schema.Never }).make({\n" +
            "  init: () => null,\n  update: ($) => $.model,\n  view: viewOf(board)\n})"
        ),
        text(
          "view-test",
          "In a test, `TestBoard.make(type)(model, options)` from `effect-diagram/ui/testing` mounts the view on " +
            "Effect UI's test host and drives it as a hand would (`key`, `drag`, `wheel`, `said`), with no browser. " +
            "[Testing](/guides/testing#drag-states) and [With Effect](/guides/effect#board) show it."
        ),
        section("shared", "Share a board"),
        text(
          "shared-what",
          "`effect-diagram/Board/EventLog` keeps boards on several machines in step. A board made under " +
            "`BoardEventLog.layer` writes each commit to the event log in context as its document's event, stamped " +
            "with a hybrid logical clock, and `BoardEventLog.sync(board, { documentId })` replays the document's " +
            "events in time order for as long as its scope lives. Two people who edit at once end at the same " +
            "model, an edit the page's `accept` refuses is a no-op on every replica, and a drag in hand survives " +
            "a pull that leaves its part alone."
        ),
        code(
          "shared-host",
          "ts",
          "import * as EventJournal from \"effect/eventlog/EventJournal\"\n" +
            "import * as EventLog from \"effect/eventlog/EventLog\"\n\n" +
            "// The host's side: Effect's event log over a journal (in memory here), with the writer's identity.\n" +
            "const log = EventLog.layerEventLog.pipe(\n" +
            "  Layer.provide(EventJournal.layerMemory),\n" +
            "  Layer.provide(Layer.succeed(EventLog.Identity, EventLog.Identity.of({ publicKey, privateKey })))\n" +
            ")\n\n" +
            "// The board's store over that log, with the log itself still in reach, beside a preset.\n" +
            "const host = Layer.merge(Layers.browser, BoardEventLog.layer.pipe(Layer.provideMerge(log)))\n\n" +
            "const program = Effect.gen(function*() {\n" +
            "  const mine = yield* shared(initial, \"signup\")\n" +
            "  const theirs = yield* shared(initial, \"signup\")\n" +
            "  yield* rename(mine) // reaches `theirs` through the log\n" +
            "}).pipe(Effect.scoped, Effect.provide(host))"
        ),
        text(
          "shared-more",
          "Boards that share a document start from the same model. `BoardEventLog.events(documentId)` lists the " +
            "document's events as the log holds them, two after `rename`'s two edits, and `BoardEventLog.compact` " +
            "keeps the newest snapshot and what came after it. The module is experimental, as Effect's event log is."
        )
      ]
    })
}
