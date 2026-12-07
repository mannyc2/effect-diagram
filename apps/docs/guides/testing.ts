/**
 * Testing: the docs' own test of every example, box widths that are arithmetic, bounds and overlaps on the picture,
 * seeded models of every type, every state a drag can reach, and agent sessions replayed. Every example's code runs
 * in test/code.test.ts.
 */
import { type Guide, page, section, shows, text } from "./guide.ts"

export const guide: Guide = {
  group: "Checking",
  page: () =>
    page({
      id: "testing",
      title: "Testing",
      lede: "Test diagrams as these docs test theirs: snapshots of the scene, exact box widths, bounds and overlaps " +
        "on the picture, seeded models of every type, and agent sessions replayed.",
      blocks: [
        section("every-example", "Every example is a test"),
        text(
          "every-example-what",
          "Each example in these docs is a test. It reads, and reading, checking and drawing raise exactly the " +
            "problems it declares. Its drawing at each width matches its snapshot: `Testing.snapshot`'s text of the " +
            "scene, which holds every colour token in light and in dark, so one file covers both schemes. And each " +
            "scheme's SVG paints with that scheme's canvas and carries no script."
        ),
        shows("as-test", "testing-every-example"),
        section("testfont", "Box widths that are arithmetic"),
        text(
          "testfont-what",
          "Drawing measures text through the `TextMetrics` service. `Testing.fixedText()` provides one that gives " +
            "every character the same advance, 8 px at 16 px, so a box's width is arithmetic and a snapshot is the " +
            "same on every machine: a 14 px label of 12 characters is 84 px wide."
        ),
        shows("fixed-text", "testing-testfont"),
        section("bounds", "Bounds and overlaps on the picture"),
        text(
          "bounds-what",
          "`Scene.lint` checks any scene, whatever drew it: duplicate ids, marks outside the room, text over text or " +
            "over lines, text under the floor, press targets under 24 px, and contrast. `Testing.geometry` asks where " +
            "one part is drawn: inside a box, near a part, apart from another. Push the client's label off the edge " +
            "here, and lint says so."
        ),
        shows("picture-bounds", "testing-picture-bounds"),
        section("property", "Seeded models of every type"),
        text(
          "property-what",
          "`Testing.arbitrary` draws random models from a type's Schema, joins their references with the checker's " +
            "own fixes, and keeps only the models that check. Sampled with a seed, the same models come every run, so " +
            "a model that breaks a property is named by its seed and its place. Each is drawn at 390 px, and none " +
            "raises an error."
        ),
        shows("seeded", "testing-property-models"),
        section("drag-states", "Every state a drag can reach"),
        text(
          "drag-states-what",
          "For each card on a board, `Drag.generate` gives the drags its type allows and `Drag.reach` the states " +
            "they reach, each a patch. Applying every patch through the type's Schema and checking what it leaves " +
            "means a state that would break the model fails in a test, not in a reader's hands."
        ),
        shows("walked", "testing-drag-states"),
        section("transcripts", "Agent sessions, replayed"),
        text(
          "transcripts-what",
          "An agent's session, run once with every answer written down, is a test. Replaying it makes the same " +
            "calls against the server's handlers, in memory, and compares answer by answer; when the server starts " +
            "to answer differently, the test fails at the turn and the field that changed."
        ),
        shows("transcript", "testing-mcp-transcript"),
        text(
          "transcripts-tour",
          "A streamed answer replays the same way. This answer arrives in 11 chunks, and `Diagram.prefixes` draws " +
            "each complete part as it lands, nodes first, then the edges between them. Replayed from the recording, " +
            "it costs nothing, and the same drawings come every time."
        ),
        shows("recorded", "genui-recorded-tour")
      ]
    })
}
