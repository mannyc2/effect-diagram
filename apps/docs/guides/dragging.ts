/**
 * Dragging: boards whose parts move where the type's Schema allows, the page's say over each drop, every state a
 * drag can reach as data, the keyboard, the page's own drags, and how fast a drag answers. Every example's code runs
 * in test/code.
 */
import { type Guide, page, section, shows, text } from "./guide.ts"

export const guide: Guide = {
  group: "Drawing",
  page: () =>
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
            "any column, at any place in it. The page keeps a drop by answering `accept`; this one keeps every drop."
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
            "they reach is pinned. Given the `zoom` feature, `+` zooms in about the middle and `0` resets. The live " +
            "region says each of those too."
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
