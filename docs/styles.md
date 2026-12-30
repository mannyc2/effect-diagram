# Styles and shapes

A drawing says what each thing in it _is_. A style says what that looks like, and is laid on last, by whatever writes the
drawing out. So one drawing can be seen in any style, and one style can be put on any drawing: a flowchart, a chart, a
board, a film.

- A **finish** is a style's paint: what each surface, line and word becomes. It is plain data, in a look (`Look.finish`).
- A **shape** is something drawn once and used anywhere: a truck, a counter, a badge.

A look still holds the fonts and the sizes a drawing is laid out with. A finish never moves anything.

Four whole styles, a truck and a mule to draw in them, and seven short programs that use them are in
[`examples/styles`](../examples/styles).

## A diagram in a style

```ts
import * as Diagram from "effect-diagram/Diagram"
import * as Layers from "effect-diagram/Layers"
import * as Look from "effect-diagram/Look"
import * as Svg from "effect-diagram/Svg"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Effect from "effect/Effect"

const blueprint = Look.merge(Look.standard, {
  name: "blueprint",
  finish: {
    colors: { sheet: { light: "#123a63", dark: "#0a2440" }, line: { light: "#e8f1fa", dark: "#c5d9ec" } },
    surfaces: { surface: [{ fill: "sheet" }, { name: "edge", open: true, stroke: "line", strokeWidth: 1.5 }] },
    line: { stroke: "line" },
    words: { fill: "line" },
    sheet: "sheet"
  }
})

const svg = Diagram.draw(Flowchart, {
  nodes: [{ id: "order", label: "Order" }, { id: "ship", label: "Ship it" }],
  edges: [{ from: "order", to: "ship" }]
}).pipe(
  Effect.map(({ scene }) => Svg.write(scene)),
  Effect.provideService(Look.Current, blueprint),
  Effect.provide(Layers.headless)
)
```

`svg` is an Effect: `Effect.runPromise(svg)` gives the text. It is written in the light colours;
`Svg.write(scene, { scheme: "dark" })` writes the dark ones, and `"auto"` both, by the reader's own setting. For a picture
file, `Png.write(scene, { scheme })` from `effect-diagram/Png`: its `Png.Rasterizer` comes from `Png.layerAuto`.

`Look.Current` says which style is current, for everything drawn inside it. A scene that is already drawn is put in
another style, with nothing laid out again, by `Scene.repaint(scene, look)`. If only the finish differs,
`Look.affects(before, after)` is `"paint"`.

What writes a scene lays its finish on: `Svg`, `Png`, `Frames`, a page and a board all do. Until then the scene's marks are
as they were drawn, so dragging, morphing, hit tests, motion and `Scene.lint` work on plain marks. To see what a writer
sees, ask for `Scene.finished(scene)`.

## Writing a finish

Say what you want to change and leave the rest out: `Look.merge` puts your parts over the finish the look has, or over a
plain one (surfaces and lines much as the look has them).

| Part             | What it says                                                                                                                                           |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `surfaces`       | what each surface becomes, by what it is made of. `surface` is every surface with no row of its own                                                    |
| `line`           | lines and arrowheads: `stroke`, `widths` for fine, plain and bold, `of` for lines made of something: a colour each, or `{ stroke, dash, strokeWidth }` |
| `words`          | their colours, the first to try first (the lines' unless given), and the `plate` laid under words that would be lost                                   |
| `colors`         | your colours by name, `{ light, dark }`                                                                                                                |
| `defs`           | gradients, patterns and effects by name (`fills`, `effects`)                                                                                           |
| `series`         | what a chart's categories become, going round: a list of surfaces. `line.series` is the same for a line chart                                          |
| `tones`          | from 0 to 1 in even steps: a number a surface tells, and any colour with no row (0 the canvas, 1 text)                                                 |
| `sheet`, `frame` | under and over the whole drawing. Both stay still while the camera moves. Half of a frame's line falls outside                                         |
| `scale`          | how big every width, dash, shift and pattern in the finish is drawn. A small diagram wants half of what a film wants                                   |

With no `series` a chart keeps the look's own category colours, and with no `tones` a number keeps the look's own scale.

A surface is one colour (`"#c9a36b"`), or a list of **coats**, the first at the bottom. A coat is a paint: `fill`,
`stroke`, `strokeWidth`, `dash`, `opacity`, `blend`, `effect`. A coat's `name` ends the id of the mark it becomes
(`kiosk/wall#edge`), for a motion or a page to find; without one it is the coat's number. Two more words make a drawn
look:

- `open: true` lays the coat along the edge as a line of its own. A motion that draws a thing then draws that line, and
  the rest fades in under it.
- `shift: [3, 2]` lands the coat a little off, as a second ink does.

Where the light matters, give a surface as `{ plain, lit, shade }`.

```ts
const print: Look.Override = {
  name: "print",
  finish: {
    colors: { paper: { light: "#f4efe4", dark: "#1d1b18" }, ink: { light: "#22201c", dark: "#efe8da" } },
    defs: { fills: { dots: { _tag: "Pattern", kind: "dots", size: 9, color: "ink", background: "paper" } } },
    scale: 0.5,
    surfaces: {
      surface: [{ fill: "paper" }, { stroke: "ink", strokeWidth: 3 }],
      accent: [{ fill: "#c8452d", shift: [3, 2] }, { stroke: "ink", strokeWidth: 3 }],
      metal: { plain: "#8d9499", shade: "dots" }
    },
    series: ["#c8452d", "dots", [{ fill: "paper" }, { stroke: "ink", strokeWidth: 3 }]],
    tones: ["paper", "dots", "ink"],
    line: { stroke: "ink", widths: [2, 3, 6], of: { accent: "#c8452d" } },
    words: { fill: ["ink", "paper"], plate: "paper" },
    sheet: "paper"
  }
}
```

A pattern's `kind` is `dots`, `grid`, `hatch`, `cross`, `stripes` or `custom` (with a `path` of its own), and `angle` turns
it. A gradient from top to bottom is
`{ _tag: "LinearGradient", angle: 90, stops: [{ offset: 0, color: "paper" }, { offset: 1, color: "ink" }] }`.

**What a surface is made of.** A shape says it in your own words (`"metal"`). A diagram uses the look's colour names, so
a diagram's rows are `surface`, `subtle`, `muted`, `accent`, `accentTint`, `success`, `warning`, `danger` and `dangerTint`:
a node that is said to be `accent` in the diagram takes the `accent` row. A name of your own with no row is painted as
`surface`, and `Scene.lint` says which, unless `line.of` has it. The look's own names may be left out: `canvas` is then the
sheet's colour, `strong` or `edge` that of a line, and any other takes the tone that is as far from the look's canvas as it
is, as a bare colour does. With no `tones`, `subtle` and `muted` are as `surface`, and one that says something (`accent`,
`danger`, a colour an author picked) stays as it is.

Every diagram type says what its surfaces are, so no style has to guess. Most say it by the name of their colour, which is
what they are. Where it is not, the mark says it (`made`): the first series of a chart is `categorical.0`, though the look
draws it in `accent`, a timeline's period is of its section's category, whatever it is filled with, and a slip of paper in
the canvas's colour is a `surface`. `none` is what nothing is drawn for, and no line round it: the box of words that stand
by themselves. A colour that a rule of the look gives a thing says more than its type does, and is painted as that colour.

**The line round a surface.** A finish draws its own, in the surface's coats, and the usual border of the drawing is
left out. A border that says something takes its place, as the coat `border`:

- one in a category's colour is drawn as `line.series` draws that category;
- one in a colour that `line.of` has a row for (`accent`, `danger`) is drawn by that row;
- a heavy one (2 px and more, which is a look's `emphasis`), a `strong` one wider than the usual, and one in a colour an
  author picked are drawn in `line.stroke`, bold.

`line.widths` gives the width, unless the row has one of its own; a heavy border is never less than the bold one. A dash the
drawing gives stays. A ring with the canvas's colour in it, as a merge in a git graph, is its line: as wide and in the
colour its row says, and whole.

**Words.** Each text takes the first of `words.fill` that has 4.5:1 against what is behind it, the sheet or a surface, in
light and in dark. On a surface that is dots or hatching, on a picture, or where none of them reads, `words.plate` is laid under
it. A sheet with a pattern over a plain colour counts as that colour. To say it
outright, for words on one material, use `words.on: { metal: { fill: "paper" } }`. A picture written with a clear ground
(`background: "transparent"`) leaves the sheet out, and its words are still those that read on the sheet: lay it on a
colour near that one.

What is behind words is found when a look is put on, from all the scene holds. After you put one scene in another
(`Scene.place`, `Scene.overlay`), put the look on again: `Scene.repaint(scene, look)`. In a film that shows words after
what was behind them has gone, say what they stand on: `on: "canvas"` for the bare sheet, on the words or on the whole
part they are in.

**One style for another.** Draw in the other look, or `Scene.repaint(scene, other)`. Don't merge one style over another:
the rows the second does not name would stay the first's.

**Names in a finish are its own.** `colors` and `defs` are found first, then the look's palette, then CSS colours. A name
that none of them has is black, and `Scene.lint` says so.

## Drawing a shape

A shape has a name, a size, the points others may count on, and what draws it. It never names a colour.

```ts
import * as Shape from "effect-diagram/Shape"

export const kiosk = Shape.make({
  name: "kiosk",
  box: { width: 160, height: 120 },
  anchors: { counter: [80, 70], roof: [80, 0] },
  draw: (brush) => {
    brush.body("wall", "M10 30H150V120H10Z", "wall")
    brush.body("hatch", "M30 45H130V70H30Z", "glass", "shade")
    brush.line("sill", "M24 72H136", { weight: "bold" })
    const awning = brush.part("awning")
    awning.body("cloth", "M0 30L20 0H140L160 30Z", "cloth", "lit")
    brush.words("sign", "Tea", [80, 84], { size: 22, anchor: "middle", strong: true })
  }
})
```

Forms are SVG path data, in the shape's own px, from its top left corner. The brush has:

| Call                                          | What it draws                                                                   |
| --------------------------------------------- | ------------------------------------------------------------------------------- |
| `body(name, form, of, light?)`                | a surface: what it is made of, and `"lit"`, `"plain"` or `"shade"`              |
| `tone(name, form, share)`                     | a surface that tells a number from 0 to 1                                       |
| `line(name, form, { weight, of, dash })`      | a line: `"fine"`, `"plain"` or `"bold"`                                         |
| `print(name, form)`                           | a flat mark in the colour of lines: bars, a sign                                |
| `words(name, text, at, { size, anchor, on })` | words, `at` the top of their first line. Gives back the room they take          |
| `part(name, { pose, opacity, … })`            | a brush for a part of its own, which a motion can move, turn and fade as one    |
| `place(name, shape, { at, scale })`           | another shape, the middle of its foot at `at`. Gives back where its points went |

Each thing's id is its name under the parts it is in: `kiosk/awning/cloth`. A motion or a test points at it by that.

A part's `pose` is `{ x, y, scale, rotate, origin }`: moved in px, turned in degrees clockwise, about the middle of its box
unless `origin` says another point. The `on` of `words` names the material behind them, where the drawing cannot tell.

## A scene of shapes

```ts
const market = Shape.scene({ width: 640, height: 360, title: "A tea stall" }, (brush, over) => {
  brush.body("ground", "M0 300H640V360H0Z", "ground")
  const stall = brush.place("stall", kiosk, { at: [320, 300], scale: 1.5 })
  const [x, y] = stall.at("counter")
  brush.body("cup", `M${x - 6} ${y - 14}h12v14h-12Z`, "cloth")
  over.words("caption", "Open until six", [24, 24], { size: 28 })
})
```

It is an Effect that gives the scene itself, drawn in the look around it, with its words measured in that look's fonts
(`Layers.headless` provides them). `title` is what a screen reader says. `over` stays put while the
camera moves, for captions; name no part of your own `over`. For a test or a script with no runtime,
`Shape.drawn({ width, height, look, measure }, draw)` gives the scene at once: in `Look.standard`, and measured by the
built-in tables, unless you give it those two.

## One shape in another's place

Two shapes that name the same points can stand in for each other. Say which one with a service, as with anything else in
Effect:

```ts
import * as Context from "effect/Context"

class Carrier extends Context.Service<Carrier, Shape.Shape<"load">>()("app/Carrier") {}

const street = Effect.gen(function*() {
  const carrier = yield* Carrier
  return yield* Shape.scene({ width: 640, height: 360 }, (brush) => {
    const [x, y] = brush.place("carrier", carrier, { at: [320, 300] }).at("load")
    brush.body("parcel", `M${x - 10} ${y - 20}h20v20h-20Z`, "kraft")
  })
})

const byTruck = Effect.provideService(street, Carrier, truck)
const byMule = Effect.provideService(street, Carrier, mule)
```

A shape with no `load` does not compile there.

## Checking a shape

```ts
import { shapeSound } from "effect-diagram/testing"

expect(shapeSound(kiosk, { materials: ["wall", "glass", "cloth"] })).toMatchObject({ ok: true })
```

It holds the shape to its box and its points, to one use of each name, and to your list of materials.

## Your own materials, held by the compiler

Annotate the brush, and a word you have no paint for is an error where it is written:

```ts
type Material = "wall" | "glass" | "cloth" | "ground"

const market = Shape.scene({ width: 640, height: 360 }, (brush: Shape.Brush<Material>) => {
  brush.body("ground", "M0 300H640V360H0Z", "grond") // error
})
```

## A number told by colour

`fill: "sequential.3"` says a colour, and a finish that has no such row can only go by how far it is from the canvas. If the number is
the point, say the number: `made: { tone: 0.6 }` on a mark, or `brush.tone`. A finish then takes the tone from its own
`tones`, which may be dots or hatching.
