/**
 * Graphics of your own: `Visual`, the layer under every diagram type, used alone. One graphic, written as a file under
 * `visual/` which test/guidePrograms.test.ts runs: its cards' places, its frame and its accent are worked by hand there from
 * the numbers the code gives, and the prose says the same numbers. Its entry point, which provides the services, is
 * `examples/code/guide-visual.ts` (where entry points may provide layers), which the same test runs.
 * test/guideGoal4.test.ts runs the scene's size and the marks an overlay draws.
 */
import { code, file, type Guide, note, page, section, text } from "./guide.ts"

export const files = {
  card: "guides/visual/card.ts",
  ferries: "guides/visual/ferries.ts",
  main: "examples/code/guide-visual.ts",
  pen: "guides/visual/pen.ts"
} as const

export const guide: Guide = {
  group: "Drawing",
  files,
  page: (read) =>
    page({
      id: "visual",
      title: "Graphics of your own",
      lede: "Draw what is no diagram, a card, a poster or a figure for an article, from rows, columns, text and " +
        "boxes, with lines that find their own ends, and write it as SVG.",
      blocks: [
        section("when", "When to use Visual"),
        text(
          "when-what",
          "A diagram type is a Schema with a drawing. `Visual` is what such a drawing is made of, and it works " +
            "alone: no model, no Schema, no `Diagram` import. A visual is a value. Rows, columns and grids place " +
            "their children; `pad`, `withBackdrop` and `withId` wrap one; `connect` and `callout` draw over others; " +
            "relations such as `surround` and `align` settle over the visuals a ref names. Nothing is placed by " +
            "hand, so the graphic keeps its shape when a label gets longer."
        ),
        section("card", "Three cards, two lines and a frame"),
        file("card-code", files.card, read),
        text(
          "card-how",
          "Reading the file from the top:\n\n" +
            "- **Leaves.** `Visual.text(words, { size, weight, fill })` and `Visual.rect({ radius, fill, stroke })`. " +
            "Also `circle`, `ellipse`, `line`, `path`, `polygon`, `image` and `icon`. A colour is a token of the " +
            "look (`text`, `text2`, `surface`, `muted`, `border`, `edge`, `accent`), so one graphic draws in light " +
            "and in dark. Words on a tint or a fill have their own: `accentText` on `accentTint`, `textOnAccent` on " +
            "`accent`. `grid` and `accentLine` are for lines, `danger`, `warning` and `success` for a state, and " +
            "`categorical.0` to `categorical.7` for kinds of thing.\n" +
            "- **Text** is as wide as its words, or breaks at `maxWidth`; `\\n` always breaks. `align: \"middle\"` is " +
            "for its own lines, `maxLines` cuts it with an ellipsis, and `font: \"mono\"` is for code.\n" +
            "- **Containers** take their children first and their options second: `Visual.row(children, { gap, " +
            "align })`, `column`, `grid(children, { columns, gap })`, `zStack` and `canvas`. A row or a column with a " +
            "`width` keeps it, and `align: \"stretch\"` makes a column's boxes as wide as each other.\n" +
            "- **Wrappers** are piped, or take the visual first: `Visual.pad(visual, 24)` and " +
            "`visual.pipe(Visual.pad(24))` are the same.\n" +
            "- **`withBackdrop`** draws a visual behind another. A `rect` with no `width` or `height` takes the size " +
            "of what it backs; with `width` or `minHeight` it sets the size of both. One with no `fill` and no `stroke` is " +
            "a box all the same, a `surface` with a `border`: for empty room use `pad`, one side of it with " +
            "`Visual.pad({ left: 24 })`.\n" +
            "- **Refs.** `Visual.ref(\"build\")` names a visual, and `Visual.bind(ref)` says which. A ref has " +
            "anchors: `.left`, `.right`, `.top`, `.bottom`, `.center`, and its corners, `.topLeft` to `.bottomRight`. `Visual.Anchor.offset(anchor, dx, dy)` moves " +
            "one, `Anchor.lerp` takes a point between two, and `Anchor.hv(a, b)` is level with `a` and over or under `b`.\n" +
            "- **Overlays** go in `Visual.withOverlay([...])`: `connect(from, to, { label, arrow, stroke })` and " +
            "`callout(target, content, { anchor })`. They take no room in the row. A line is `route: \"curved\"` " +
            "unless you say `\"straight\"` or `\"orthogonal\"`, and its label sits at `labelPos`, 0 to 1 along it. " +
            "`arrow: \"none\"` leaves the head out, `dash: [4, 3]` breaks it, and `snapTo: \"exact\"` ends it at the " +
            "anchor itself and not at the outline.\n" +
            "- **Relations** go in `Visual.withRelations([...])`: `surround(refs, { padding, radius, label })`, " +
            "`align(axis, refs)` and `distribute(axis, refs, options)`."
        ),
        section("canvas", "Places from a scale, for a phone and a desktop"),
        text(
          "canvas-what",
          "Where a place means something, an hour or a price, it comes from your data: `Visual.canvas` holds its " +
            "children where `Visual.place({ x, y })` puts their top left corners. A graphic has no forms to find, as a " +
            "diagram type has, so draw it once for each width and hand the drawings to `Svg.responsive`, each with the " +
            "width of room it starts at:"
        ),
        file("canvas-code", files.ferries, read),
        text(
          "canvas-how",
          "- **The phone's drawing** is 302 px for the hours, 40 for the last hour's words and 8 of pad on each side: " +
            "358 px, what a phone of 390 has inside a page's margins. The desktop's is 728, and starts where it fits.\n" +
            "- **Fewer words where there is less room.** The phone names every other hour: a function of the width can " +
            "leave out what a narrow drawing can't hold, or set a row as a column.\n" +
            "- **`Scene.modify`** names the drawing. Without a title a reader who can't see it hears \"visual\".\n" +
            "- **`font: geist`** puts the names' letters in the page. Without them the reader's own font stands in, " +
            "squeezed or stretched to the same width, as the hours stand in the reader's own monospaced face.\n\n" +
            "[Drawings that fit](/guides/responsive) has the page to put round it."
        ),
        section("compile", "From a visual to a scene"),
        text(
          "compile-what",
          "`Visual.compile(visual)` is an Effect that gives a `Scene`: the flat list of marks every writer takes " +
            "(`Svg.write`, `Png.write`, a board, a timeline). It asks for one service, `Text.TextMetrics`, to " +
            "measure the words, and `Layers.headless` provides it in one line, on a server and in a browser alike. " +
            "Without it the program does not compile: the missing service is in the Effect's type.\n\n" +
            "`Visual.prepare` is the same first stage, kept: a `PreparedVisual` holds the layout, so `Motion.show` " +
            "and `Motion.morph` can move its parts and its lines follow. `prepared.scene` is the scene at rest."
        ),
        text(
          "compile-entry",
          "The file above names no provider. Its entry point does, once, for the whole program:"
        ),
        file("compile-run", files.main, read),
        section("places", "Where everything landed"),
        text(
          "places-what",
          "A graphic is checked by its numbers. `Visual.prepare(visual)` gives a `PreparedVisual`, and " +
            "`prepared.boxOf(ref)` answers an `Option` of the box (`{ x, y, width, height }`) where that ref's " +
            "visual landed; it takes an id too. What has an id:\n\n" +
            "- a visual wrapped in `Visual.withId(id)`, and a ref's visual under the ref's name;\n" +
            "- a frame: `surround(build,test)` for `surround([build, test])`, or the `id` its options give;\n" +
            "- a connector or a callout given an `id` in its options. The layout gives neither any room, so " +
            "`boxOf` answers none for its id, and for a ref bound to its label or content: `Scene.boundsOf` " +
            "reads where each is drawn. A connector's line, or a callout's leader, is the mark of that id and " +
            "its arrowhead the mark `<id>.head0`; a label or content that is one shape with no name of its own " +
            "is the mark `<id>.0`.\n\n" +
            "`Scene.boundsOf(scene, ids)` is the box round the marks, parts or groups named, and " +
            "`Scene.find(scene, id)` one mark. In the file, `places.line` is the first connector with its " +
            "arrowhead: it starts on Build's right edge, at 40 + Build's width, ends on Test's left edge, " +
            "48 px on, and runs at the cards' middle, 64 + 66.6 / 2, about 97.3 px down. A line's end follows the " +
            "outline of what it points at. An arrowhead is 7.2 px long with its tip on that outline, and the line itself stops inside it."
        ),
        text(
          "compile-numbers",
          "The places are arithmetic, which is how the test of this page checks them without looking at a picture. " +
            "A text of size 15 is one line of 15 × 20/14 px, so a card is 15 × 20/14 + 4 + 12 × 20/14 + 2 × 12, " +
            "about 66.6 px tall, and its width is its wider line plus 2 × 18. The cards are 48 px apart, as the row's " +
            "`gap` says. The frame is the two cards' box grown by its `padding`, 16 px, with a band of 24 px above " +
            "for its label; the outer `pad` puts the frame's top at 24, so the cards' top is at 24 + 24 + 16 = 64."
        ),
        text(
          "places-marks",
          "A scene has a size of its own, `scene.width` and `scene.height`: the whole graphic, its outer pad " +
            "included. Here the height is the cards' top, a card, the frame's padding and the pad: " +
            "64 + 66.6 + 16 + 24, about 170.6 px.\n\n" +
            "What an overlay draws is named from its id, for `Scene.boundsOf` and `Scene.find`. A connector's " +
            "line is the mark `<id>`, its arrowhead `<id>.head0` (`<id>.tail0` at its start) and its label " +
            "`<id>.0`. A callout's leader line is the mark `<id>` and its content `<id>.0`. A label or a content " +
            "that is one text is that one mark; a container's children are numbered on, `<id>.0.0`, `<id>.0.1`. " +
            "In the file, `places.note` is the box of `main-only.0`: its middle is over Deploy's, 28 px above " +
            "the card's top edge, at 64 - 28 = 36. `places.leader` runs from the note's lower edge down to that " +
            "edge at 64, and `places.label`, the box of `test-deploy.0`, sits over the middle of its line, 24 px " +
            "on from Test's right edge."
        ),
        section("look", "Colours and the look"),
        text(
          "look-what",
          "`Look.withOverride` changes the look for the Effect it wraps: here the accent in the light scheme, which " +
            "the second line is drawn in. `Svg.write(scene, { colorMode: \"variables\" })` writes each colour once " +
            "as a custom property, so the SVG holds `--ed-accent:#0f766e` and a page can restyle it with CSS. " +
            "[Looks and themes](/guides/looks) has the whole look."
        ),
        section("lint", "Check the picture"),
        text(
          "lint-what",
          "`Scene.lint(scene)` checks any scene, whatever drew it, and answers with problems as a diagram's check " +
            "does: text under 11 px, text over text, marks outside the scene, press targets under 24 px, and " +
            "contrast. This graphic has none. Set the cards' second line in `fill: \"muted\"`, a surface's colour " +
            "rather than a text's, and lint reports `low-contrast` for each: 1.14:1 on white, under 4.5:1. " +
            "[Testing](/guides/testing#bounds) has more."
        ),
        note(
          "lint-note",
          "A graphic needs no screenshot to be checked. Compile it in a test, run `Scene.lint`, and assert on the " +
            "marks' boxes: each mark carries its id, its part and its geometry."
        ),
        section("pen", "With a pen"),
        text(
          "pen-what",
          "When you know where everything goes, no layout is needed: a pen puts marks down in the order they are " +
            "painted, and what it drew is a scene like any other. Text is one string or a list of pieces, each " +
            "with a font or a colour of its own, broken into lines together:"
        ),
        file("pen-code", files.pen, read),
        text(
          "pen-how",
          "- **Names.** `pen.rect(\"note\", \"bar\", ...)` draws the mark `note#bar` of the part `note`, and " +
            "`pen.rect(\"note\", \"\", ...)` the part's own mark, `note`. `Scene.boundsOf(scene, [\"note#words\"])` " +
            "gives the words' box.\n" +
            "- **Words** are placed by the top of their first line. A line of size 14 is 14 × 1.25 = 17.5 px, so three " +
            "lines are 52.5 px, and the box, with 16 px above and below them, is 84.5 px tall.\n" +
            "- **Lines.** `wrap: \"fill\"` puts as much on a line as goes. `\"balance\"`, the rule without one, makes " +
            "the lines about as long as each other, and `\"none\"` keeps the lines the text has.\n" +
            "- **Corners.** `radius` is one number, or one for each corner from the top left clockwise; none is more " +
            "than half the box's shorter side.\n" +
            "- **Groups.** `pen.group({ opacity: 0.5 })` is a pen too. Its marks move, fade and are cut together.\n\n" +
            "`Scene.lint` checks this scene as it checks any other, and a [timeline](/guides/motion) moves its parts by " +
            "the names they were drawn with."
        ),
        section("more", "Larger graphics"),
        text(
          "more-what",
          "The same pieces scale up. `Visual.marks({ key, version, size, data, encode })` draws one mark per datum " +
            "without a visual each, for charts of thousands of points. `Visual.facet` repeats a cell per datum in a grid. " +
            "`Visual.customLayout` hands the measured children to a layout of your own. `Visual.fromScene` brings " +
            "in a scene something else drew, so a diagram sits inside a graphic:"
        ),
        code(
          "more-code",
          "ts",
          "const drawn = yield* Diagram.draw(Flowchart, model, { width: 480 })\n" +
            "const figure = Visual.column([\n" +
            "  Visual.text(\"How a request is served\", { size: 18, weight: 600 }),\n" +
            "  Visual.fromScene(drawn.scene)\n" +
            "], { gap: 12 })"
        ),
        text(
          "more-next",
          "To move a graphic, see [Motion](/guides/motion#reel); to drag one, [Dragging](/guides/dragging#own-state). " +
            "To give a graphic a model, checks and Mermaid, make it [a type of your own](/guides/own-type)."
        )
      ]
    })
}
