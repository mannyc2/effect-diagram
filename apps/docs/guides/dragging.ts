/**
 * Dragging: boards whose parts move where the type's Schema allows, the page's say over each drop, every state a
 * drag can reach as data, the keyboard, the page's own drags, a drag over state that is no diagram, and how fast a
 * drag answers. Every example's code runs in test/code; the drag over one's own state is a file under `dragging/`,
 * and its entry point, a stage driven with no window, is `examples/code/guide-dragging.ts` (where entry points may
 * provide layers); test/guidePrograms.test.ts runs both, the drops worked by hand there.
 * test/guideGoal4.test.ts runs the states a book can reach.
 */
import { file, type Guide, note, page, section, shows, text } from "./guide.ts"

export const files = { shelves: "guides/dragging/shelves.ts", main: "examples/code/guide-dragging.ts" } as const

export const guide: Guide = {
  group: "Drawing",
  files,
  page: (read) =>
    page({
      id: "dragging",
      title: "Dragging",
      lede: "A drawing becomes a board: its parts drag where the type's Schema allows, by pointer or by keyboard, " +
        "and the page decides what each drop does.",
      blocks: [
        section("schema", "Where a part can go"),
        text(
          "schema-what",
          "A board is a drawing whose parts move. Which parts, and where to, comes from the type's Schema: a " +
            "kanban's cards are a collection with an order and a reference to their column, so a card can go into " +
            "any column, and to any place in its own. In another column it lands where the list of cards puts it. The " +
            "page keeps a drop by answering `accept`; this one keeps every drop."
        ),
        shows("kanban", "drag-kanban-cards"),
        section("accept", "Check a drop before it lands"),
        text(
          "accept-what",
          "A flowchart's edge names a node in its `to`, so dragging an arrow's end can reach every other node. Each " +
            "state is laid out as it would be drawn, and the pointer picks the one whose end it is nearest. The page " +
            "checks each drop before it lands: here a decision's two answers must lead to different steps, so a drop " +
            "that sends both to one is refused."
        ),
        shows("reconnect", "drag-flowchart-reconnect"),
        section("states", "Every state a drag can reach"),
        text(
          "states-what",
          "The states a drag can reach are known before any pointer moves, each with its label and the JSON Patch " +
            "that makes it. So an agent can pick one by its number with the `moves` verb, and so can the command " +
            "line: `effect-diagram moves board.mmd --part lane_14_character`."
        ),
        shows("choices", "drag-choices-sheet"),
        section("keyboard", "The keyboard"),
        text(
          "keyboard-what",
          "Every board works without a pointer. With nothing held, the arrow keys walk the parts that move; Space " +
            "picks one up, the arrows go from target to target, Space drops and Escape puts it back. Shift+Space " +
            "picks a line up by its start instead, and Shift+Space again takes it by its end, so the keys re-point " +
            "either end, as a pointer pressed on it does. The board says each step aloud: through the page's " +
            "`A11y.Announcer` where it gives one (the live regions of `Layers.browser`), else in `BoardView`'s live " +
            "region (`role=\"status\"`), which a screen reader reads out."
        ),
        shows("keyboard-only", "drag-keyboard-only"),
        text(
          "keyboard-pin",
          "With `pin` on, the arrow keys walk every part in reading order, Home and End go to the ends, and the part " +
            "they reach is pinned. The board's camera zooms: `+` steps in about the middle, `-` out, and `0` resets. " +
            "The live region says each of those too."
        ),
        shows("keyboard-board", "a11y-keyboard-board"),
        section("own-drags", "The page's own drags"),
        text(
          "own-drags-quadrant",
          "A page can keep a type's own drag and add to it. The quadrant's drag moves a point in x and y, kept inside " +
            "the chart. This page keeps it for one language and adds `Drag.onDrop`, which turns the drop into one " +
            "more edit: the guess stays as a point of its own, and the language moves to the survey's figure."
        ),
        shows("quadrant-guess", "drag-quadrant-guess"),
        text(
          "own-drags-curve",
          "On a chart of one series, the type's own drag moves each row's value up or down within the axis. This page " +
            "keeps that drag for the next decade's five points, holds the earlier years still, and wraps the last " +
            "drop with `Drag.onDrop` and `Drag.withDropTransition`: dropping 2025 keeps the reader's curve as " +
            "\"Your guess\" and brings in NOAA's measured one beside it."
        ),
        shows("curve-guess", "drag-xychart-draw-guess"),
        section("own-state", "Drag state of your own"),
        text(
          "own-state-what",
          "A drag needs no diagram. `Drag` works over any state: a `Drag.Target` says how a state is drawn and what " +
            "a press on one of its parts may do, and a `Stage` runs it on a page. Here the state is two shelves " +
            "of books, drawn with [Visual](/guides/visual), and a book goes to any slot of either shelf."
        ),
        file("own-state-code", files.shelves, read),
        text(
          "own-state-spec",
          "`specAt(state, scene, part)` answers a spec: the states the drag of that part can reach, and how the " +
            "pointer picks among them. The pieces:\n\n" +
            "- `Drag.state(next, { key })`: one state the drag can land on. Drawn, it shows where the part would " +
            "be, and the pointer is matched against that place.\n" +
            "- `Drag.closest(specs, { stickiness })`: the nearest of several. The one showing keeps winning until " +
            "another is `stickiness` px nearer, so a hand that trembles between two does not flicker.\n" +
            "- `Drag.whenFar(background, { gapIn, gapOut })`: past `gapOut` px from every state the drag falls to " +
            "the background, here the state as it was, and it comes back once within `gapIn`.\n" +
            "- `Drag.withFloating`: the held part is drawn under the pointer, over the state behind it.\n" +
            "- `Drag.withBranchTransition` and `Drag.withDropTransition`: how a change of state and a drop play, " +
            "as a spring (`frequency`, `damping`) or a curve with a duration.\n" +
            "- `Drag.vary` and `Drag.between` are the continuous ones: a number that follows the pointer, and a " +
            "blend of several states.\n\n" +
            "`Drag.target({ render, specAt })` is for state edited directly: a drop's state becomes the state. " +
            "Give it `apply` when a drop is an action to check first. Every distance is in screen px, whatever the " +
            "zoom."
        ),
        text(
          "own-state-places",
          "Where a drop lands is arithmetic. A shelf is 184 px wide and the shelves are 20 apart; a book is 160 by " +
            "40 (14 px text on a 20 px line, 10 above and below), inset 12, with 10 between books. So Emma, second " +
            "on the first shelf, has its middle at (12 + 80, 12 + 40 + 10 + 20) = (92, 82), and as the second book " +
            "of the other shelf at (204 + 12 + 80, 82) = (296, 82). A shelf's slots are counted with the held book " +
            "taken out, so Emma has four places, two on each shelf, and `Drag.reach(spec)` lists five states: " +
            "those four and the one a far release goes back to. Dragged from the one to the other, the last " +
            "preview's `choice` is `move(initial, \"Emma\", \"done\", 1)`. Dragged to (300, 200), 118 px from " +
            "the nearest slot and past the 56 px `gapOut`, the `choice` is none: a release there puts the book " +
            "back."
        ),
        text(
          "own-state-feel",
          "**The feel, checked.** `DragTesting.feel(target, cases)` drives the real drag with no browser, from " +
            "every part that drags in each case, at three zooms, and holds what it sees to 18 laws. A drop lands " +
            "on a state the spec lists (`reach`). A still pointer changes nothing (`still`). The match changes " +
            "only where the pointer crosses a boundary by the stickiness (`small`). A cancel gives back the exact " +
            "start (`escape`). A tremor of 2 px never changes the match (`jitter`), nor does a fast flick make it " +
            "flip back and forth (`flick`). Each answers `{ law, ok, checked, message }`, where `checked` is a " +
            "count: the moves the law checked. A law that found nothing " +
            "to check is not ok and says so: `follow`, `blend` and the two " +
            "`between` laws read a continuous state, which this drag has none of. So the verdict over the laws " +
            "that apply is `results.filter((r) => r.checked > 0).every((r) => r.ok)`, the file's `holds`. Set " +
            "`stickiness` to 0 and " +
            "`small` fails, naming the part, the zoom and the seed."
        ),
        text(
          "own-state-stage",
          "**On a page.** `Stage.make({ state, target })` is the runtime: it holds the state " +
            "(`stage.state`, a `SubscriptionRef`), the scene on screen (`stage.scene`), what the pointer is doing " +
            "(`stage.interaction`: `Idle`, `Hover` or `Dragging` with its preview) and a camera. " +
            "`BoardView.make(stage, options)` is its view in Effect UI, the one a [board](/guides/boards#view) has " +
            "(the file's `viewOf`): it draws the stage and gives it the mouse, touch, the wheel and the keys. The " +
            "arrow keys walk the books, Space picks one up and drops it, and a screen reader hears each step. The " +
            "options are a board's view's: `label`, `scheme`, `key` and `plugins`, such as " +
            "`BoardView.plugins.zoomHud()` or `minimap()`. To know what can be picked up, the view asks `specAt` of " +
            "every part it shows, at each new state, so on a page of some hundred parts keep `specAt` cheap."
        ),
        text(
          "own-state-events",
          "**With no view.** A test, or a page that draws `stage.scene` some other way, sends the events itself " +
            "with `stage.input`, each a plain value: `Down`, `Move`, `Up` and `Cancel` with a pointer and its " +
            "sample, `Key` (`{ _tag: \"Key\", key: \"Tab\" }` or an arrow such as `\"ArrowRight\"` goes to a part, " +
            "`\"Space\"` picks it up, the arrows carry it, and `\"Space\"` lands it or `\"Escape\"` puts it back), " +
            "`Wheel` and `Pinch`. " +
            "The entry point below is a whole drag, sent that way:"
        ),
        file("own-state-input", files.main, read),
        text(
          "own-state-drops",
          "Called with Emma's middle and its place on the other shelf, `dropped(initial, { x: 92, y: 82 }, { x: " +
            "296, y: 82 })` answers `move(initial, \"Emma\", \"done\", 1)`. Released at (300, 200), past " +
            "`gapOut` from every place, it answers `initial`: the book is back where it was."
        ),
        note(
          "own-state-note",
          "A move is answered by a preview once its render lands, so a program that drives a stage waits for the " +
            "preview before it releases: the first `Dragging` interaction whose `preview.pointerSeq` is the " +
            "move's and whose `preview.settled` is true. A hand is never that fast."
        ),
        text(
          "own-state-layers",
          "The first file names no provider: whoever runs `stage`, `feel` or `dragged` provides one preset of " +
            "`effect-diagram/Layers`, as the entry point does, or as " +
            "`stage(initial).pipe(Effect.provide(Layers.browser))` in a page's scope. " +
            "The stage lives as long as its scope. `Layers.browser` gives it a page's services (the measure, the " +
            "drag's solver, the window's frames, the reader's motion preference, live regions to speak through), " +
            "and `Layers.test` gives a test the same without a window, so the same `Stage.make` runs under both. " +
            "For a diagram, a [board](/guides/boards) is this stage with a model, its checks and undo."
        ),
        section("speed", "How fast a drag answers"),
        text(
          "speed-what",
          "The times a drag takes on a chain of 100 nodes and on one of 500: the first feedback after a press, one " +
            "pointer move, and the frames, for a node and for a line's end. The line on each figure is its limit."
        ),
        shows("drag-speed", "perf-drag-step")
      ]
    })
}
