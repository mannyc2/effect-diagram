/**
 * Drawings that fit: forms instead of shrinking, words in any script, drawings longer than the screen, zoom on a
 * board, and edits drawn near the drawing before them. Every example's code runs in test/code.
 */
import { type Guide, page, section, shows, text } from "./guide.ts"

export const guide: Guide = {
  group: "Drawing",
  page: () =>
    page({
      id: "responsive",
      title: "Drawings that fit",
      lede: "A drawing takes another form where it has less room, before its words shrink, and an edit moves " +
        "only what it must.",
      blocks: [
        section("forms", "Forms, not shrinking"),
        text(
          "forms-what",
          "`Diagram.responsive` draws one model across a range of widths and finds each width where its form " +
            "changes. Each form is drawn from the width it starts at; the view ships them all, and shows the one " +
            "its box fits. So a narrower screen gets another form of the drawing, not a smaller picture of it: a " +
            "form a little too wide is scaled to its room, with no words under 12 px. This " +
            "flow is wide where there is width, and on a phone one column down a rail."
        ),
        shows("phone-desktop", "room-phone-desktop"),
        text(
          "forms-check",
          "Where no form fits, the drawing says so: [Check and fix](/guides/check-and-fix#width) shows the " +
            "problems a drawing finds at a width."
        ),
        section("scripts", "Words in any script"),
        text(
          "scripts-what",
          "Every label is measured in the look's font before layout, so each box is sized for its own words, " +
            "whatever their script. Arabic runs right to left. Where the font has no letters for a script, as " +
            "Geist has none for Arabic or Han, the built-in tables give their widths, and the reader's own fonts " +
            "draw them. A PNG has Geist alone, so it needs a font for such a script: `FontFiles.layer`."
        ),
        shows("six-scripts", "layout-scripts"),
        section("long", "Longer than the screen"),
        text(
          "long-what",
          "A drawing longer than the screen keeps its words at their size and grows down the page. This sequence " +
            "is a recorded agent session played again and again until it is 300 messages long. One layout places " +
            "every message, in the narrow form and the wide one, and no word shrinks below 14 px."
        ),
        shows("long-sequence", "perf-large-sequence"),
        section("zoom", "Zoom and pin a large graph"),
        text(
          "zoom-what",
          "On a board, a large graph can zoom instead. Control or Command with the wheel zooms about the pointer, " +
            "a pinch zooms, `+` zooms about the middle and `0` resets. With `pin` on, the arrow keys walk the parts " +
            "and pin the one they reach. Neither lays the graph out again: a zoom moves the view, and a pin marks a " +
            "part. The zoom is the board's camera, bounded by `Board.Options.camera`; buttons for it are a plugin, " +
            "`BoardView.plugins.zoomHud()`, so a view without them loads none of their code. " +
            "[Dragging](/guides/dragging) and [Boards in code](/guides/boards) have more on boards."
        ),
        shows("zoom-graph", "layout-zoom-large"),
        section("cards", "Your own components inside a drawing"),
        text(
          "cards-what",
          "A page can render a component of its own in a node, measure it, and tell the board its size by the " +
            "part's key. The board lays out again with the node at least that big, so the layout makes room " +
            "instead of the card spilling over: here a card of 240 by 160 px, and the nodes beside it moved clear."
        ),
        shows("page-cards", "layout-page-cards"),
        section("near", "Edits that move only what they must"),
        text(
          "near-what",
          "Given the scene drawn before (`DrawOptions.previous`), the layout starts from it, so the parts an edit " +
            "leaves alone stay about where they were. Here a requirement of RFC 9111 is added to a flowchart, and " +
            "the edit is drawn both ways: near the drawing before it, and fresh. The steps the edit leaves alone " +
            "keep their places near; fresh, they shift. [Its sheet](/e/layout-near-edits) adds four more, one at a " +
            "time."
        ),
        shows("near-edits", "layout-near-edits", { also: 2 }),
        text(
          "near-motion",
          "An edit drawn near the drawing before it also plays well as motion: [Motion](/guides/motion) shows how."
        )
      ]
    })
}
