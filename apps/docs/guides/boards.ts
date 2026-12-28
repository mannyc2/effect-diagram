/**
 * Boards in code: a live diagram session made, edited, undone and viewed by a program, and shared over an event log.
 * The board is a file under `boards/` and its entry point is `examples/code/guide-boards.ts` (where entry points may
 * provide layers); test/guidePrograms.test.ts runs both: what a batch, a binding and an undo leave is worked by hand
 * there, and the prose says the same.
 * test/guideGoal4.test.ts runs the waits, the view's overlays and a patch's paths.
 */
import { json } from "../src/Example.ts"
import type * as Page from "../src/Page.ts"
import { initial } from "./boards/board.ts"
import { code, drawing, file, type Guide, note, page, section, text } from "./guide.ts"

export const files = { board: "guides/boards/board.ts", main: "examples/code/guide-boards.ts" } as const

/** What a board shared over an event log is, with the entry point's code. */
const shared = (read: (file: string) => string): ReadonlyArray<Page.Block> => [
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
  text(
    "shared-entry",
    "The entry point of this page's board, whole: first one board renamed and undone beside another, then " +
      "an input waited for, then the host's side of boards that share a document, the event log and the " +
      "boards' store over it."
  ),
  file("shared-host", files.main, read),
  text(
    "shared-more",
    "Boards that share a document start from the same model. `BoardEventLog.events(documentId)` lists the " +
      "document's events as the log holds them, two after `rename`'s two edits, and `BoardEventLog.compact` " +
      "keeps the newest snapshot and what came after it. The module is experimental, as Effect's event log is."
  ),
  note(
    "shared-wait",
    "A commit reaches the log after the edit returns: a fiber of the board's writes it. `events` read " +
      "straight after an edit may hold fewer than were made, so wait before reading it. Closing the scope " +
      "needs no wait: it writes what is left before it ends. `sharedMain` waits for the other board, which the log moves, and `soloMain`, with " +
      "one board, asks the log until it holds both events: the two patches `rename` made, " +
      "`/nodes/api/label` and `/nodes/queue/label`, each naming its node by id."
  )
]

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
            "`effect-diagram/Layers` provides: `Layers.browser` on a page, `Layers.test` in a test, as " +
            "[the entry point](/guides/boards#shared) at the end of this page does. Its options, " +
            "all optional:\n\n" +
            "- `target`: the drags. `DragTarget.make(type)` is the type's own, read from its Schema, and " +
            "`DragTarget.make(type, { drag })` adds a page's.\n" +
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
        note(
          "read-input",
          "`board.input(event)` queues the event and returns before the board has handled it, so a read straight " +
            "after it sees the board as it was. A stage's `input` ([Dragging](/guides/dragging#own-state)) " +
            "completes once the event is handled; a board's does not. Wait for what the input does: " +
            "`SubscriptionRef.changes(board.camera)`, like `changes(board.state)`, starts with the value now and " +
            "then gives each change, so the first value that shows what you expect cannot be missed. `zoomed`, in " +
            "[the entry point](/guides/boards#shared), presses `+` twice and waits for the camera's zoom to be 4. " +
            "An edit, `undo`, `redo` and `resize` do complete once the board has drawn. In a test, " +
            "`Board.makeRecorded(type)(model, options)` answers `{ board, settle }`, where `settle` waits until " +
            "every input is handled, and `TestBoard`'s hands ([below](/guides/boards#view-test)) settle after each " +
            "action; both are marked unstable."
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
          "edit-paths",
          "A patch's path names a part by its id, `/nodes/queue` or `/nodes/api/label`, or by its place, " +
            "`/nodes/2`; where a token is both, the id wins. Prefer the id: it names the same part after another " +
            "edit has moved it. The patches the library writes name parts by id: `update` and `modify` (the " +
            "type's `differ.diff`), a problem's fix and `Patch.remove`. A patch given to `board.edit` is kept as " +
            "it was written."
        ),
        text(
          "edit-batch",
          "`Board.batch(board, effect, { history })` runs several edits as one unit of history. With `\"squash\"` " +
            "they are one undo step, with `\"record\"` each stays its own, and with `\"ignore\"` none is kept. The " +
            "board is the first argument, or the batch is piped onto it as in the file, so a page with two boards " +
            "batches on each with no service to provide. In the file, `rename` makes two edits: the board's " +
            "version goes from 0 to 2, and one `undo` gives back both labels. A second board made from the same " +
            "model stays at version 0 with its labels as they were."
        ),
        section("bindings", "Keep parts in step"),
        text(
          "bindings-what",
          "A flowchart's edge must name two nodes, so a patch that only removes a node is refused: its edges " +
            "would dangle. A binding mends such an edit. The board calls it with the model the edit leaves, and " +
            "lands its answer with the edit. Here `board.edit([{ op: \"remove\", path: \"/nodes/queue\" }])` removes " +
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
            "one parent each need one) and `plugins`. The page needs an `AtomRegistry`, which `Layers.browser` " +
            "holds: beside layers of your own, provide `AtomRegistry.layer` to the program that mounts the view."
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
            "toolbar, and what Control or Command with a key does. One that reads the model says which, " +
            "`BoardView.BoardPlugin<Board.ViewAdapter<Flowchart>>`, and reads it at `adapter.state.value.model`."
        ),
        note(
          "view-width",
          "What a plugin draws over the board (the minimap, the guides, a build, the cards) shows only once the " +
            "board has a width; the toolbar's zoom shows either way. A width comes from `Board.make`'s `width`, " +
            "from `board.resize(width)`, or from the view, which measures its box in a browser. On Effect UI's test " +
            "host nothing measures, so the view of a board made with no width holds one form of the drawing and " +
            "the zoom, and after `board.resize(480)` the minimap and the guides as well."
        ),
        code(
          "view-code",
          "ts",
          "import { Html } from \"effect/ui/html\"\nimport * as Schema from \"effect/Schema\"\n\n" +
            "// A page with nothing in it but the board's view.\n" +
            "const Page = Html.component({ name: \"Page\", model: Schema.Null, message: Schema.Never }).make({\n" +
            "  init: () => null,\n  update: ($) => $.model,\n  view: viewOf(board)\n})\n\n" +
            "// In the program that makes the board: both live as long as its scope. `BrowserHost` is `effect/ui/html`'s.\n" +
            "yield* BrowserHost.mountEffect(Page, {}, document.getElementById(\"board\")!)\n" +
            "return yield* Effect.never // and the whole runs on `Effect.scoped` and `Layers.browser`"
        ),
        text(
          "view-test",
          "In a test, `TestBoard.make(type)(model, options)` from `effect-diagram/ui/testing` mounts the view on " +
            "Effect UI's test host and drives it as a hand would (`key`, `drag`, `wheel`, `said`), with no browser. " +
            "[Testing](/guides/testing#drag-states) and [With Effect](/guides/effect#board) show it."
        ),
        section("press", "Press a part, with no board"),
        text(
          "press-what",
          "A page whose reader presses a part to read about it, and moves nothing, needs no board and none of the " +
            "library. `partsOf` makes plain JSON of a scene, in the build or on the server, and `PartsView` draws " +
            "it. The part pressed is pinned: what the model ties to it stays lit, and the rest is faint."
        ),
        code(
          "press-code",
          "ts",
          "import * as GraphView from \"effect-diagram/GraphView\"\n" +
            "import { partsOf, PartsView } from \"effect-diagram/ui\"\n\n" +
            "// In the build, or on the server: data for the page.\n" +
            "const drawing = partsOf(scene, { tied: GraphView.tied(Flowchart)(model) })\n\n" +
            "// In the page's view, with the part pinned in the page's own state.\n" +
            "PartsView(h, drawing, {\n  pinned: model.pinned,\n" +
            "  onPress: (part) => Message.Pressed({ part })\n})"
        ),
        text(
          "press-more",
          "Each part with words of its own is a button, to a mouse, a finger, the keys and a screen reader. " +
            "`partsOf`'s `press` names others, such as a line with no words, and leaves out what is not to be " +
            "pressed: `press: (part, label) => part === \"edges/a->b\" ? \"Pays for\" : label`. A thin line and a " +
            "small dot take a press from beside them too, as a finger is wide.",
          "While a part is pinned, a press in the drawing beside its parts, or Escape with the focus in it, tells " +
            "`onPress` `undefined`, to let the pin go, and `onPoint` says which part a mouse is over. Each part is " +
            "drawn in a `<g data-part>` whose `data-state` is `pinned` or `faded`, for the page's own CSS. A drawing's colours are CSS " +
            "variables, so `[data-state=pinned] { --ed-border: teal }` gives the pinned part a border of its own, " +
            "and the same variable on the page's root gives every part one."
        ),
        ...shared(read)
      ]
    })
}
