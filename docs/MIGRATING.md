# Migrating

What you wrote for an earlier version, and what to write now, the newest version first. Start at the one you have:

| You have                     | Read                                                                                    |
| ---------------------------- | --------------------------------------------------------------------------------------- |
| 3.0                          | ["4.0: a smaller library"](#40-a-smaller-library)                                       |
| 2.0                          | ["3.0: one Effect pipeline"](#30-one-effect-pipeline), then 4.0                         |
| 0.1.0-beta.1 or 0.1.0-beta.2 | ["2.0 release notes"](#20-release-notes), then 3.0 and 4.0                              |
| 0.1.0-beta.0                 | ["From 0.1.0-beta.0"](#from-010-beta0) and what follows it to the end, then 3.0 and 4.0 |

## 4.0: a smaller library

The same diagrams, looks, films and boards from less code. What a drawing looks like is unchanged but where "What is
drawn or written differently" says otherwise. The names that went were a second way to do something, or served only the
library's own code.

Effect 4.2.2 is the lowest version it runs on: the peer range of `effect` is `~4.2.2`, where 3.0 took `~4.2.0`. An
application on 4.2.0 or 4.2.1 raises Effect first.

### Names

| 3.0                                                                                                                                                                                                                                | 4.0                                                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `Grammar.make`, `Grammar.Pattern`, `Grammar.Values`, `Grammar.isGrammar`                                                                                                                                                           | A form is written once and read both ways: `Grammar.of(Type)` with `line` and its pieces. An example is under [Mermaid](#mermaid)   |
| `Grammar.Grammar`, `Spec`, `BaseSpec`, `ModelSpec`, `StateSpec`, `Slot`, `Value`, `Open`, `Scoped`, `NoScope`, `Context`, `Report`, `FailOptions`, `Writer`, `TypeId`                                                              | `Grammar.Form`: plain data with no brand, made of `Statement`s and `Piece`s, which read into a `Reading` and write from a `Writing` |
| `Grammar.print`, `ReadOptions`, `ReadOut`, `PrintOut`; `Grammar.withKeyword(grammar, word)`                                                                                                                                        | `Grammar.read(type, form)` and `Grammar.write(type, form)`; `{ ...form, keyword: word }`                                            |
| `Grammar.FrontSpec`, `FrontField`                                                                                                                                                                                                  | `config` of `kit/Mermaid`'s `Form`                                                                                                  |
| `kit/Mermaid`'s helpers of the old grammar                                                                                                                                                                                         | `kit/Mermaid`'s form pieces, name by name under [Mermaid](#mermaid)                                                                 |
| `y`, `mo` from 0, `d`, `h`, `mi`, `s`, `ms`, `wd` of `Time.fields(t)`                                                                                                                                                              | `effect/DateTime`'s names, `month` from 1. `Time.utc` and `Time.MONTHS` still count months from 0: give them `month - 1`            |
| `Film.Frame.poses`, `Film.ElementPose`                                                                                                                                                                                             | `Morph.poses`                                                                                                                       |
| `Fit.runWith`, `Fit.Shot`                                                                                                                                                                                                          | `Fit.run`                                                                                                                           |
| `Svg.describeMark`, `markFilter`, `groupFilter`, `fillNode`, `clipNode`, `styledMark`, `writeNode`, `DescribedMark`, `DefNode`, `DefColour`                                                                                        | `Svg.elements(scene)`: the drawing as a tree of SVG elements, which `Svg.write` and a board's view both draw from                   |
| `Diagram.types(types)`                                                                                                                                                                                                             | `Diagram.register(types)`, the same function                                                                                        |
| `Drag.onDropModel(spec, f)`                                                                                                                                                                                                        | `Drag.onDrop(spec, f)`. An `f` kept outside the pipe names the type of both its arguments                                           |
| `Scene.extent(scene)`                                                                                                                                                                                                              | `Scene.boundsOf(scene)`; in a `map`, `(scene) => Scene.boundsOf(scene)`, as it takes ids too                                        |
| `Story.stepAt(story, id, optic, f)`                                                                                                                                                                                                | `Story.step(story, id, optic.modify(f))`                                                                                            |
| `Motion.PlayerTypeId`                                                                                                                                                                                                              | `Player.TypeId`                                                                                                                     |
| `Observe.BreadcrumbRecord`                                                                                                                                                                                                         | A breadcrumb is a `SpanData`                                                                                                        |
| `Observe`'s `PoolSample`, and the wide events `png`, `frames/batch`, `video` and `video/attempt`                                                                                                                                   | Attributes of the span each stood beside                                                                                            |
| `Assets.ResolveImage`                                                                                                                                                                                                              | Gone: pictures are kept in one `Cache`                                                                                              |
| `Drag.between`'s `outside`                                                                                                                                                                                                         | Gone: its two values drew the same                                                                                                  |
| `Cli.ConfigFileError`, `Cli.RenderError` and their twelve reasons (`NotLoaded`, `NotAConfig`, `BuildFailed`, `Missing`, `Clash`, `NoRasterizer`, `NoEncoder`, `VideoFailed`, `NoFrames`, `NotAnimation`, `ToTerminal`, `OutTaken`) | `CliFailure { code, message, cause }`, with the same messages; the codes are the reasons as `"not-loaded"`, `"out-taken"` and so on |
| `Diagram.dragTarget`, `Diagram.generate`, `Diagram.moves`, `Diagram.valueSpec`                                                                                                                                                     | `DragTarget.make`, `generate`, `moves`, `valueSpec`, from `effect-diagram/DragTarget`                                               |
| `Diagram.actor`, `Diagram.thesis`                                                                                                                                                                                                  | `Actor.make`, `Actor.thesis`, from `effect-diagram/Actor`                                                                           |

**A type and its model go by one name.** Import `Flowchart` once and use it for both: as a value it is the diagram type
you hand to `Diagram.draw`, as a type it is the model. So it is in all 33 types, and with their parts: `Node` and `Edge`
of `types/flowchart`, `Participant` of `types/sequence`. `Model_` is gone. The compiler suggests `Model` for it, which is
the Schema: the type is `Flowchart`.

```ts
// 3.0
import type { Model_ as FlowModel } from "effect-diagram/types/flowchart"
const start: FlowModel = { nodes: [{ id: "a" }], edges: [] }

// 4.0
import type { Flowchart } from "effect-diagram/types/flowchart"
const start: Flowchart = { nodes: [{ id: "a" }], edges: [] }
```

A file that draws it too writes `import { Flowchart }`. Nine names are not their path's: `types/architecture` has
`ArchitectureDiagram`, and the others are `BlockDiagram`, `C4Diagram`, `ClassDiagram`, `ErDiagram`, `QuadrantChart`,
`RequirementDiagram`, `StateDiagram` and `UseCaseDiagram`. `Block`, `Class`, `Requirement`, `State` and `UseCase` are
one part of theirs.

`Diagram.Ranged`, `Diagram.Widths`, `Diagram.Salvaged`, `Mermaid.Read` and `Mermaid.Written` are new types.

A range of `Diagram.responsive` is a drawing with the width it starts from, which `Svg.responsive`, `Responsive` and
`Figure` take as it is. Where code read `range.drawn.scene`, it reads `range.scene`. The options of `responsive` and of
`Diagram.atWidths` take no `width`, since each draws at several.

```ts
// 3.0
const ranges = yield * Diagram.responsive(Flowchart, model, { min: 320, max: 1200 })
const svg = Svg.responsive(ranges.map((r) => ({ from: r.from, scene: r.drawn.scene })))

// 4.0
const svg = Svg.responsive(yield * Diagram.responsive(Flowchart, model, { min: 320, max: 1200 }))
```

`Diagram.Generated`, the drags that a type's or a page's `drag` is handed, has a new member that is always there,
`valueSpec`. A `drag` that reads them, or spreads them (`{ ...generated, all }`), is written as before. A `Generated` you
make whole, as a test of a `drag` does, needs it: `valueSpec: DragTarget.valueSpec`. `kit/Draw`'s `valueDrag` calls it.

`ReturnType` and `Parameters` read the last of a function's calls. For `Diagram.draw`, `drawTotal`, `drawUnknown`,
`check`, `problems` and `salvage` and for `Board.make` that was the call with the diagram first, and is now the one that
waits for its diagram, so `ReturnType<typeof Diagram.salvage>` is a function. Name the type itself: `Diagram.Drawn`,
`Diagram.Salvaged`, `Diagram.DrawOptions`, `Data.Checking`, `Board.Board` or `Board.Options`.

`Svg.elements(scene)` takes the whole scene, where `Svg.describeMark` took one mark. It gives an `Svg.Elements`: the
`backing` behind the drawing, and its `nodes`, a tree of `Svg.Element` in the order it is painted. An element that draws
a mark has it as its `mark`. A group, a layer and the camera are each a `<g>` with its transform and opacity, and the
marks are among its `children`. `attrs` holds the geometry and the paint's width, dash and opacity, numbers as numbers
(`Svg.num` writes one). `colours` holds the fill and the stroke, each a token of the palette or a CSS colour. The lines
of a text are its `children`, a `tspan` each.

```ts
// 3.0
for (const mark of scene.marks) {
  const { attrs, paint, spans, tag } = Svg.describeMark(mark, scene.palette)
}

// 4.0
const drawn = (nodes: ReadonlyArray<Svg.Element | string>): ReadonlyArray<Svg.Element> =>
  nodes.flatMap((n) => (typeof n === "string" ? [] : n.mark ? [n] : drawn(n.children ?? [])))

for (const { attrs, children, colours, mark, tag } of drawn(Svg.elements(scene).nodes)) {}
```

### What is drawn or written differently

#### Rules and lines

- **A pin is held.** The layered engine put many parts beside their `Pin`, most of them with no problem said. Now every
  pin is met, and a drawing with a pin keeps its engine's own frame.
- **A line between a part and its own group is drawn.** It was left out, with a problem. A drag offers to connect a part
  to the group around it, too. A `Port` on such a line is not kept.
- **A rule that is not kept is said, whatever the engine.** It is read off the finished drawing. A rule that names a part
  twice takes it once. Two pins on one part, one for each axis, are both held; of two for one axis the later is, and the
  other is said to clash.
- **A `Pin` with a `form` is held in that form** on the graph types. A model that has one, and was drawn as if it had
  not, is drawn with it now.
- **A `Pin` on one axis** moves a block or a C4 part on that axis only. It took the part out of its cell on the other
  axis too.
- **Several `Size` rules on one chart, or one part of it,** are read in turn, as on a graph's parts: a later `width`
  drops the `minWidth` before it, and a later `aspect` makes the height anew from the width. The last rule alone
  counted. To keep a drawing as it was, leave the others out.
- **Lines round a part**: the ends on one side of a box spread about the middle of the side.
- **A rule that names some parts and something that is none** says so, a `dangling-ref` warning with no fix: "the Size
  rule names reviw (did you mean review?): no part here". It is kept for the parts it names, as before, when it said
  nothing. What was said of a rule that is not kept for those (`unmet`, with its fix) is still said, beside it.

#### What a check says

- **A line to a part that is not there** is reported with that part's id: "the edge a->x names x, which is no part". A
  block diagram's is at the end of the edge (`/edges/a->x/to`), as in the other graph types, where it was at the edge
  (`/edges/a->x`).
- **A path with no segment is reported**, `omitted` at its part: an outline is a start and then three points a segment,
  so one given a line's two ends draws nothing. `Scene.polyline` makes an outline through points.
- **A value that may be of several kinds with no `_tag`,** in a type of your own, may hold a key that its kind does not
  have: `check` and `problems` warn of it, as of one in any other object, and give the model without it. They refused
  the value ("matches none of the 3 kinds here"). The library's own types take and refuse the models they did.
- **A part with a field gone wrong is drawn without that field.** `Diagram.salvage`, and so `drawUnknown`, the tools and
  the command, left the whole part out, with every line that names it: a flowchart whose nodes all have the shape
  "rectangle" was drawn empty. Where a type's own check finds a mistake and its fix only takes something away (a
  message ends an activation nobody began, and then ends none), the fix is taken and the part stays. A fix that puts in
  another value is a guess and yours to apply: a step in a block that has ended, while another is open, is left out, as
  before. The problems are the same. A top field gone wrong is left out too, where it took the value of the type's
  example.
- **Problems are shorter.** Where a model has more than twenty ids, the `expected` of a name that is no part
  (`dangling-ref`) holds the twenty nearest it, the nearest first; it held them all. A message quotes a value that is
  none of the choices by its first 80 characters, and names eight of more than 16 choices, as `expected` holds them all.
  Where a model has so many long names that are none, or so many long ids to look for them in, that finding the nearest
  would take seconds, the last of them have neither `expected` nor `fix`, and get them once the others are mended.
- **The words for a diagram past its budget** are the same wherever it is refused: read from a text, in a story, in an
  actor's `InvalidState`, on a board or by the command. They are `2001 parts, past the budget of 2000`. For JSON and the
  line form they were `the model has 2001 parts, past the budget's 2000`, in a story
  `the patch makes the model too large: parts past 2000`, for an actor `past the parts limit`. The command's line for a
  story past it begins like every other refusal, `story.json: 1 error, the first too-large at /: 2001 parts, …`. It was
  `story.json: 2001 parts, …`.
- **Gantt** gives up past 2,000,000 steps of work on one chart, where it took 4,000,000.

#### Words, fonts and shapes

- **A drawing of a type of your own has an alt text** where it wrote none: its `describe`'s words, or general ones. So
  its SVG has a `<desc>`, and a stored one changes. A type of `Diagram.network` is called by its own name there: "a
  route diagram of 3 stops", where it was "a network diagram of 3 stops".
- **An alt text names only parts that have a name.** One with an empty label was an empty word in the list, and one of
  the four that are named: "A flowchart of 2 steps and 0 lines: ; B." is now "A flowchart of 2 steps and 0 lines: B."
  It is still counted. This is so in agent flow, architecture, C4, class, ER, event model, flowchart, git graph,
  Ishikawa, journey, mind map, requirement, state, swimlane, use case and xy chart; a block diagram did it before.
- **SVG text** has its attributes in another order (id and `data-mark`, geometry, class and colours, references), and
  names its clips and filters by what they hold. A stroke can name a gradient; a sheet of several drawings keeps the
  groups and effects of each. A mark filled with a gradient or a pattern says so in its `fill` attribute, where it had a
  class, so a page's own CSS that sets `fill` now wins over it. A gradient or pattern that no mark uses is left out.
- **A font's bytes changed in place** after `Png.layerNative` was given them (`fonts` of `rasterize` and of a session)
  are not seen: it draws with the first ones. It read them anew for each PNG. Give another font as an array of its own.
- **PNGs that 3.0.0 drew** may differ in single pixels of what is faded, clipped, filtered or blended: since 3.0.1 such
  layers are written near the canvas. To compare pictures pixel by pixel, draw the old ones with 3.0.1.
- **A look's own shape or line end** (`shapes`, `markers`) may use every command of SVG path data. `S`, `Q`, `T` and `A`
  were read as straight lines through their numbers, so a round corner written with `Q` was a point; now it is round.
- **A label beside a clipped shape** keeps its colour. The part of a shape that its clip, or its group's, cuts away was
  still taken for the label's ground, so white words were painted on a white canvas. `Scene.overlaps` reads a shape's own
  clip too, and may say of such a drawing that words lie over a line, or no longer say that they lie over the shape.
- **Chinese and Japanese text** breaks between any two characters and after an ideographic space, but not before a
  closing mark or after an opening one, and takes no hyphen. Korean keeps its words whole. The room a narrow graph
  makes for a label still counts a sentence as one word.
- **A look's own fonts** are the ones its words are measured in: its monospace one (`metrics.mono`), and both of a
  model's own `look`. Boxes round such words change their size. Only the label font of the look a draw is given was asked
  for, and words in any other were measured in the bundled face.
- **`FontFiles.layer(files)`** also gives `Text.TextMetrics`, so words are measured in the fonts they are drawn in:
  `Layer.merge(Layers.render, FontFiles.layer(files))`. That took
  `Layer.provideMerge(Text.layerTables, FontFiles.layer(files))`, which works as it did. Where you measure otherwise
  (`Text.layerCanvas`), merge yours after it, since the later of two is taken. So give all your families in one call.
  For TrueType or OpenType fonts that are no file, `FontFiles.layerBytes({ Inter: bytes })` needs no `FileSystem`. As
  before, text is drawn in the family its look names, so name yours there too:
  `Look.merge(Look.standard, { metrics: { font: { family: "Inter" } } })`. For a PNG the name is the family inside the
  file: under any other, its text is drawn in the default face.

#### Films, transitions and drags

- **A circle drawn round something** (`Script`'s and `Motion`'s) is a true ellipse.
- **A live cut** leaves one frame sooner.
- **A staggered `Motion.reveal` or `Motion.hide`** is as long as it plays, its stagger with it. One placed by its own
  length (`Position.percent("self", ...)`) starts by the new one, and `Motion.stagger(clips, { lagRatio })` sets such
  clips further apart: for the old times give a smaller share, or `each` in ms. One on a selection (`{ role: "node" }`)
  still says its length without the stagger, as how many it finds is not known before it is drawn.
- **A transition for less motion** (`Transition.reduced`) fades a text whose face changed also where its box did not. It
  showed the new one at once.
- **`Drag.mainMarks`** gives each mark as it is drawn: its groups' maps and opacity are in its own, and no `group` is
  left on it. The scene's own mark is `Scene.find(scene, mark.id)`.

#### Agents, the command and pictures

- **`Png.write` asks for its rasterizer in its type,** as `Frames.stream` does. A program with none compiled, and failed at
  its first PNG. Provide `Layers.render`, or `Png.layerWasm`, `Png.layerNative` or `Png.layerAuto`; a program that can go
  on without looks first, with `Effect.serviceOption(Png.Rasterizer)`. All of these read files. A page provides one of its
  own, `Layer.succeed(Png.Rasterizer, { rasterize: (svg, options) => … })`, as it had to before.
- **A tool's request** (`Agent.draw` and the other verbs, as an MCP server takes them) is answered with a warning for
  each key it does not know, with the nearest name. The key was dropped with no word. A request that does not read is
  refused with a problem at each wrong place, where it was one text for the whole.
- **A film's or a story's file** (`effect-diagram film` and `render`) is answered with a warning for each key that a film
  or a story does not have. The key was dropped with no word.
- **A tool's answer and the command's** tell a mistake made at many places once. Its problem is at the first of them,
  says how many more there are, and holds their places in `related` and all their fixes in `fix`, the last place
  first, so that they apply as one patch. A script that marks each `at` reads `related` too. `Agent.check` and the other
  verbs as functions, the RPCs and `Diagram.problems` give one problem a place, as before, and `summary` counts every
  one.
- **`Diagram.prefixes`** draws a text still being written as far as its last whole line: `{"title":"One\nTw` has the
  title `One` and its line end, where it had none until the text closed. A text in a list is an element of it from its
  first whole line on. The drawing of the whole text is the same.
- **An agent's refusal** is worded by `Problem.summary`, the same for every verb. A refused edit names the first line
  that does not read, without the number `line 2` that belonged to no text of the caller's.
- **A PNG over AG-UI** (`AgUi.handler`) is an image to the model. In the chat's later runs, where the page sends a tool's
  result back as text, the result has no `png`, and the image follows the results of its round in a user message.
- **A `PROVISIONAL` event of a diagram written as text** has the `omitted` warning until the text closes, as one of a
  `{ type, model }` had. The warning counts the characters of the call's arguments, not of the model alone.

#### Tests and time

- **`Testing.snapshot`** has a `def` line for a gradient or pattern that only a line is drawn in: store such a snapshot
  anew.
- **A law's complaint about a `Nudge`** names the part's key where the rule names its bare id.
- **`Time.offset`** by months or years stops at the month's last day: a month from 31 January is 29 February.
  `Time.utc` is NaN past the dates JavaScript has.

### The drawings

Every type but the graph types is drawn on one sheet (`kit/Sheet`). Colours, engines and the form a drawing takes at
each width are the same. In the docs' 1,957 drawings, natural size and 320 to 1,440 px wide, these changed size; the
types not named kept theirs.

| Type          | Width                                                                | Height                                                        |
| ------------- | -------------------------------------------------------------------- | ------------------------------------------------------------- |
| cynefin       | up to 0.4 px more                                                    | up to 0.7 px more                                             |
| eventmodeling | up to 16 px less                                                     | 8 to 24 px less                                               |
| gantt         | the same                                                             | up to 5 px less, 32 px less with no tasks                     |
| info          | 0.4 px more                                                          | 3 px less                                                     |
| ishikawa      | up to 0.4 px more                                                    | the same                                                      |
| journey       | the same                                                             | 4 px less, or 20 px for each score under the lowest one drawn |
| timeline      | the same                                                             | 4 px less                                                     |
| packet        | the same                                                             | up to 3 px less                                               |
| pie           | the same; elsewhere up to 41 px less, with many slices or long names | up to 1 px less                                               |
| railroad      | 2 px less to 6 px more                                               | 1 px less                                                     |
| sequence      | up to 1 px less                                                      | 6 px less to 12 px more                                       |
| wardley       | up to 62 px less: words that reached past the room are inside it now | 15 px less to 27 px more                                      |
| xychart       | the same                                                             | up to 4 px more                                               |

- **A mark's id is its part, `#`, and what it is of the part**, in every type: `slices/a#rim`, `tasks/1#bar`,
  `points/a#label`, `steps/a->b#number#label`. It was `.` in the charts, sequence and quadrant, and `/` in gantt, gitgraph,
  journey, kanban, timeline and event models. The box behind a label is `#label#back` (it was `halo`), a commit's crossing
  is `#cross`, an actor's body `#figure`. A railroad numbered whatever came next (`rules/digit#4`); it numbers its boxes
  alone now, `rules/digit#1` with its words `rules/digit#1.label`, on a line `#track` from `#start` to `#end`.
  A part's own mark still goes by the part's key. Code that finds a mark by its id
  (a test, a clip's target, CSS) needs the new one; a `Target` that names a part does not.
- **`scene.marks` has another order** in event models, gantt, gitgraph, ishikawa, kanban, pie, quadrant, sequence,
  timeline, wardley and xychart. In gantt, pie, sequence and timeline the parts come in another order too: a sequence's
  note stands between the steps it is written between, where it came after them all. The drawings look the same. Code that goes by a
  mark's place in the list, and a stored list or page, sees the difference.
- **An axis label wider than the room widens an xychart.** It was cut at the drawing's edge.
- **A venn's circles** stand in the middle under a wider title. **A pie** with a slice under 0 takes nothing from the whole
  for it, and starts at its highest mark when a slice is pulled out.
- **Problems.** A type with a drawing of its own says so when a model names an engine for it (`unknown-engine`). A rule
  that is not honoured is said in one way for all: "the Gap rule is not honoured: this form of a venn honours …".
- `Fit`'s `tried[].needed` is the least a form can need for class, er, state, requirement and usecase, not its exact width.
- A swimlane without lanes no longer says "in 0 lanes" in its alt text. An event model's lane with an empty name counts.
- A `Rect` always says its `radius`, 0 when it has none.

### Text and pens

A label was one string in one font, and a family had one table for all its weights. A label can now be set in spans, a
font names what stands in for it, and a family can have a file for each weight and slant. What was written for 3.0 works
as before, but for a `Text.Measure` of your own and code that reads a `Text.Table`'s `kern`.

| 3.0                                                                                                | 4.0                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FontFiles.layer({ Inter: "Inter.ttf" })`, which measured bold and italic words with that file too | The same, or `{ Inter: ["Inter.ttf", "Inter-Bold.ttf", "Inter-Italic.ttf"] }`: a label is measured and drawn with the file CSS would pick                           |
| A label of one font and one colour                                                                 | `text` is a string, or a list of `Text.Span`s: `{ text, font?, fill?, pad? }`, each with what it changes of the label's font, its colour, and room at both its ends |
| A pen of your own, for a drawing that is no type                                                   | `effect-diagram/Pen`: `Scene.repaint(Scene.modify(Scene.empty(width, height), pen.drawn), look)` is its scene, in the look's colours                                |
| A `Text.Measure` written by hand                                                                   | Is also told `wrap`, `keep` and `ellipsis`, and `text` may be a list: `Predicate.isString(text) ? text : Array.join(Array.map(text, (span) => span.text), "")`      |
| `table.kern(left, right)` of a `Text.Table`                                                        | `table.kern?.(left, right) ?? 0`                                                                                                                                    |
| `{ ...Text.builtin, advance }`, a `Text.Table` made of another                                     | The same. A table can also say which characters its family has (`has`), for `fallback`, and give a face for each weight and slant (`cut`)                           |
| Code that reads a text mark's `lines` for its look                                                 | A text mark set in spans has `pieces` beside them: each line's stretches, with width, font and colour; larger words make a line taller (`Scene.overLeading`)        |

A font's `fallback` is written into the SVG's `font-family` too, so a browser draws with the same families, and
`Text.layerCanvas` measures with them. The words of a line with Hebrew or Arabic in it are ordered by the browser: there
a span's `pad` is room in the line, not beside the span.

The library's own types draw as they did, but for these five things:

- **Spaces.** An SVG shows several spaces as one, and none at a line's ends, though all were measured, so the letters
  were stretched to fill the line. They are written as no-break spaces now, which a text copied from the page keeps. A
  label that wraps keeps them as typed, where it made them one.
- **A label cut to its number of lines** fills its last line before the ellipsis: `portrait of a fox in the snow at…`
  where it was `portrait of a fox in the…`.
- **Characters that show nothing** (a variation selector, a joiner, a soft hyphen) take no room. With a font given as a
  file they had that of a missing glyph.
- **An emoji of several code points** (a family, one with a skin tone) is as wide as one. It was as wide as all it is
  made of. A word too long for its line is never cut inside one, inside a flag, or between a letter and its accents.
  Marks over and under letters take no room: Hebrew's points, and vowels in Thai and Hindi.
- **Chinese and Japanese names** in a pie, a quadrant, radar, Sankey, Venn or XY chart break between characters, as in
  every other type. The chart made room for the whole name on one line. Half-width katakana break so in every type, with
  no hyphen. A Korean word stays whole, as a Latin one does.

### Drawing a type of your own

`kit/Sheet` holds what `kit/Order` and most of `kit/Chart` and `kit/Draw` did, once: `sheet(type, model, attempt, own)`
measures words, gives pens for three layers, answers the author's rules, and `done()` puts it all under the title and
inside the margin. `kit/Table` writes a graph type as what each of its collections draws. The old helpers are gone.

| 3.0                                                                                                                                            | 4.0                                                                                                                                                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kit/Order`: `measurer`, `Measured`, `lineHeight`, `text`, `heading`                                                                           | `s.words(text, step, …)`, drawn by `s.text`; the title is the sheet's                                                                                                                                                               |
| `kit/Order`: `boxOf`, `solve`, `boxesOf`, `Boxes`, `arrow`, `namer`                                                                            | `s.card`, `s.solve`, `s.arrow`, `s.keyed`                                                                                                                                                                                           |
| `kit/Order`: `compose`, `scene`, `finish`; `kit/Chart`: `finish`; `kit/Draw`: `frameScene`, `heading`                                          | `s.done(…)`, which sets the title over the drawing                                                                                                                                                                                  |
| `kit/Order`: `wideNarrow`, `runs`, `unused`, `pieces`                                                                                          | The same names in `kit/Sheet`                                                                                                                                                                                                       |
| `kit/Chart`: `text`, `path`, `rect`, `line`, `circle`, `halo`, `Tags`, `At`; `kit/Draw`: `text`, `rect`, `path`, `circle`, `halo`, `arrowHead` | The sheet's pens: `s.rect`, `s.path`, `s.paths`, `s.circle`, `s.text` (`halo`), `s.arrow`                                                                                                                                           |
| `kit/Draw`: `board`, `layered`, `Board`                                                                                                        | `s.under`, `s` itself and `s.over`                                                                                                                                                                                                  |
| `kit/Draw`: `image`, `group`, `outline`, `SubPath`, `unitPath`                                                                                 | The mark or the group as data (`Scene.Mark`); `Scene.cubicOutline` for a path                                                                                                                                                       |
| `kit/Draw`: `hits`                                                                                                                             | `s.press`                                                                                                                                                                                                                           |
| `kit/Draw`: `sayOn`, `honorsNone`, `nudge`; `kit/Chart`: `rules`, `Rules`, `sizeRule`, `gapOf`, `nudges`, `applyNudges`                        | `s.say`; the reason as the sheet's `honors`; `s.size`, `s.gap`, `s.order`, `s.nudge`, `s.put`                                                                                                                                       |
| `kit/Chart`: `legend`, `legendFlow`, `LegendItem`                                                                                              | `s.legend`                                                                                                                                                                                                                          |
| `kit/Chart`: `room`, `settleAxis`, `Settled`, `Named`, `pieces`                                                                                | `s.room`, `s.past`; `s.words` with `keep: "pieces"`                                                                                                                                                                                 |
| `kit/Graph`: the fourth argument of `draw`, a graph that `prepare` measured                                                                    | `drawPrepared(prepared, arrange)`                                                                                                                                                                                                   |
| `kit/Graph`: `addNotes`, `missingEnd`                                                                                                          | `kit/Table` joins notes to their parts and says a missing end                                                                                                                                                                       |
| `kit/Graph`: `PreparedNode`, `PreparedEdge`, `PreparedGroup`, `PreparedPicture`, `PreparedNudge`                                               | Read off `Prepared`: `Prepared["nodes"][number]`, `Prepared["edges"][number]` and so on; a node's picture is its `picture`, `{ at, box, image }`, with `box` as `[x, y, width, height]` from the node's `spot` and none for a badge |
| A type's `draw` module: `describe`, `drawing`, `forms`, `engines`, `lint`                                                                      | `drawable`, which every type has, holds them; a few types still give one apart                                                                                                                                                      |
| packet's `rows` and pie's `wedge`, in their `draw` modules                                                                                     | Parts of their own drawing now. `kit/Chart`'s `arc` draws a wedge's rim                                                                                                                                                             |

A drawing leaves its type, its title and its words to the draw, which takes them from the model's `title` and
`description`, else the type's `describe`, else the model's parts. So `s.done` takes no alt text, a `kit/Graph` spec has
no `description`, and a scene made by hand can leave all three blank. What a drawing does write is kept. `Type.drawing`
called by itself gives no words: the draw adds them. A blank `description` in a model counts as none, and so does a
blank answer from `describe`.

A diagram always has a `describe`, its own or the general one, so `Type.describe?.(model)` is `Type.describe(model)`:
the type's words, where `Diagram.describe(Type, model)` takes the model's own first. Every draw now calls `describe`
where the model has no `description`, an empty model included, so keep it quick. If it throws, the drawing has no words
and says so (`omitted`, "the steps `describe` threw: …").

New beside them: `kit/Sectioned` (cards in runs of sections, across or down), `kit/Tree`'s `engines` and `spec`, and
`Layout.rounded`. A `kit/Graph` spec says with `leaves` which parts of the model its drawing leaves out, so that a rule
that names one is not told that it is no part; `kit/Table` says it by itself. `kit/Draw`'s `misnamed` is that check of a
rule's names, for a drawing that answers its rules on its own.

### Layout solvers

A program that provides `Layout.layerBuiltins`, `Layout.route` or one of `effect-diagram/Elk`'s layers is written as before.
A solver of your own is now handed the very graph an engine gets, and answers as an engine does: nothing is lost on the way.
Its module is `@effect-diagram/layout/Solver`, not `@effect-diagram/scene/Solver`; `effect-diagram/Solver` is as before.

| 3.0                                                                                                | 4.0                                                                                                                                             |
| -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `Solver.LayoutRequest`                                                                             | `Solver.Request`: a `Layout.Graph` with `kind` and `spacing`                                                                                    |
| `Solver.LayoutNode`, `Solver.LayoutEdge`, `Solver.PortSpec`                                        | The `nodes` and `edges` of a `Layout.Graph`, and its `Port` rules                                                                               |
| `direction` may be left out, `nodeSpacing`, `rankSpacing`                                          | `direction`, `spacing: { node, rank, edge }`, always there                                                                                      |
| A group is a node that another names as its `parent`                                               | `groups`, with their `padding` and `label`; a node's `group`                                                                                    |
| An edge's `labelSize`                                                                              | Its `label`, and `minlen` beside it                                                                                                             |
| A node's `ports`, an edge's `fromPort` and `toPort`, a `PortConstraint` rule                       | A `Port` rule for the lines' end: `side`, `order`, `offset`, a `port` that lines share by name, `free` where the side is the solver's to choose |
| `Solver.LayoutRule`: a `Pin` of a box's corner, `at`; `Order` with `nodes`; `Rank` with `relation` | `Layout.Rule`, every one the author wrote: a `Pin` is of a part's middle, `x` and `y`; `Order` and `Rank` have `targets`, and `Rank` a `rank`   |
| `previous`: an `Option` of a placement                                                             | A map from an id to its middle, absent when there is none                                                                                       |
| `Solver.Placed`: `nodes` and `edges` by id, `size`, `frame`                                        | `x` and `y` (middles), `routes` (each a line's cubics, flat), `labels` and `groups` in the request's order, `width`, `height`, `origin`         |
| `Solver.PlacedNode`, `Solver.PlacedEdge`                                                           | `x` and `y` of `Solver.Placed`, and its `routes`                                                                                                |
| `unhonored`: rule tags                                                                             | `unmet`: the rules it could not meet; `problems`: anything else it has to say                                                                   |
| `capabilities.honours` with `PortConstraint`                                                       | The tags of `Layout.Rule`: `Port`                                                                                                               |
| `Layout.requestOf`, `Layout.placementOf`, `Layout.honoursOf`                                       | Nothing to translate                                                                                                                            |
| `Layout.visualGraph`'s `rules`; a port's `side: "auto"`                                            | `Layout.Rule`; a port without a `side`, and one may say its `order`                                                                             |

A solver whole, in 3.0 and in 4.0. It puts the parts one under another, draws each line straight from the foot of one part
to the head of the next, and keeps no rule:

```ts
// 3.0
const column = Layer.succeed(
  Solver.Solver,
  Solver.Solver.of({
    capabilities: { honours: new Set(), interactive: false, incremental: false, deterministic: true },
    solve: ({ edges, nodes, rankSpacing = 48, rules = [] }) =>
      Effect.sync(() => {
        const width = Math.max(0, ...nodes.map((n) => n.width))
        const placed: Record<string, Solver.PlacedNode> = {}
        const lines: Record<string, Solver.PlacedEdge> = {}
        const head = new Map<string, number>()
        const foot = new Map<string, number>()
        let top = 0
        for (const { height, id, width: w } of nodes) {
          placed[id] = { id, box: { x: (width - w) / 2, y: top, width: w, height } }
          head.set(id, top)
          foot.set(id, top + height)
          top += height + rankSpacing
        }
        for (const { from, id, to } of edges) {
          const points = [{ x: width / 2, y: foot.get(from) ?? 0 }, { x: width / 2, y: head.get(to) ?? 0 }]
          lines[id] = { id, points }
        }
        const size = { width, height: Math.max(0, top - rankSpacing) }
        return { nodes: placed, edges: lines, size, unhonored: rules.map((r) => r._tag) }
      })
  })
)
```

```ts
// 4.0
const column = Layer.succeed(
  Solver.Solver,
  Solver.Solver.of({
    capabilities: { honours: new Set(), interactive: false, incremental: false, deterministic: true },
    solve: ({ edges, groups, nodes, spacing }) =>
      Effect.sync(() => {
        const width = Math.max(0, ...nodes.map((n) => n.width))
        const x = new Float64Array(nodes.length).fill(width / 2)
        const y = new Float64Array(nodes.length)
        const head = new Map<string, number>()
        const foot = new Map<string, number>()
        let top = 0
        nodes.forEach(({ height, id }, i) => {
          y[i] = top + height / 2
          head.set(id, top)
          foot.set(id, top + height)
          top += height + spacing.rank
        })
        // Where the line starts, then six numbers: two control points, a third and two thirds of the way, and its end.
        const down = (from: number, to: number) => {
          const third = (to - from) / 3
          return Float64Array.of(width / 2, from, width / 2, from + third, width / 2, to - third, width / 2, to)
        }
        return {
          width,
          height: Math.max(0, top - spacing.rank),
          x,
          y,
          routes: edges.map(({ from, to }) => down(foot.get(from) ?? 0, head.get(to) ?? 0)),
          labels: new Float64Array(edges.length * 2).fill(NaN),
          groups: new Float64Array(groups.length * 4),
          unmet: []
        }
      })
  })
)
```

What to know when you write one:

- `x` and `y` are the middles of the nodes, where a `box` had its corner. `groups` has four numbers for each group: its
  corner, its width and its height. The solver above gives its groups no box.
- A node or a group with no place, or one that is no number, fails the draw with a `LayoutError`, `Unresolved` at its id.
  So does a route of another length than the next point says, a `width` or a `height` that is no number, and an answer
  that lacks one of its lists (`x`, `y`, `routes`, `groups`, `unmet`), as a busy service's does.
- A route of several stretches has six more numbers for each. One left empty is a line not drawn, and is said to be left out.
- A label with no place of its own is `NaN`, twice, not 0: it is then put on its line. `labels` may be left out whole.
- `honours` names the rules the solver keeps. A draw tells the author of each rule of theirs that is not in it, unless the
  solver says something of that rule itself. `unmet` is for a rule that is in it and could not be kept this time.
- A solver without `Pin` in `honours` is not asked for a drawing made of pins: a free layout, a block or a C4 diagram. The
  built-in engine draws it. In 3.0 the solver was asked, and the places were lost.
- A `Size` rule is in the sizes of the nodes already, and a `Nudge` is applied to the answer: leave both alone.
- A rule whose `pointer` is `Layout.OWN` is one the library asks for itself, such as those that stack the boxes on a narrow
  page, and `Layout.RULES` is one a type writes from its model. Keep them as you would the author's. The author is not told
  of one that `honours` does not name.
- Give every node a place. `Layout.visualGraph` fails with the name of a node that has none.

In `Layout.visualGraph`, a port's `side` is kept. In 3.0 it was a wish, unless a `PortConstraint` held it: leave `side` out
where the engine may choose. A solver is told of a port only by the lines that use it, in `Port` rules, and answers with
their ends: `Placed` has no `ports`. A port that no line uses is put on its side by `visualGraph`: at its `offset`, or
spread evenly among the others there.

A solver that knows only where the parts go is easiest written as an engine: its `run` answers as `solve` does above, with
`routes: []`, and the lines are routed for it:

```ts
const mine: Layer.Layer<Solver.Solver> = Layout.layerEngine(Layout.engine({ name: "mine", honors: ["Rank"], run }))
```

**Drawings under ELK change.** A group has its padding and its caption's room. A line that ELK gives no way (in a tree, a
stress layout or a grid) is drawn all the same, and one that ends at a group with a side asked for no longer fails the whole
drawing: ELK brings it to the group by the side it likes, and that is said. Nor does a line between a part and a group round
it, which ELK takes in no layout but a layered one: it goes straight to the near border. A line's label has room between the
parts, and ELK is told how far apart lines go. A swimlane keeps its lanes. A drawing made of pins (a free layout, a block or
a C4 diagram) is drawn by the built-in engine, since ELK keeps none. What ELK does not do is said: a rule other than `Port`,
`Size` and `Nudge`, a `Port` whose side a line does not take, and a line asked to be longer than its ends need. Among 836
drawings of all types, those with one part on another went from 125 to 28 (8 without ELK), and those that lost a line from 28
to none.

### Mermaid

Mermaid itself reads everything written from the library's 522 sample texts. The writer reads its own text back, and
says what the text does not keep:

- **The same model is laid out otherwise** in 17 types: lines two spaces in, and four in a section (pie, xychart, Venn,
  radar, quadrant, event model, gantt, journey, timeline), a line for each axis of a radar, `Idle` for `state Idle`, a
  class on a `class` line at the end, a sequence's links after its messages. So a `.mmd` file that is written again, by
  `edit --write` or `Mermaid.write`, differs in most of its lines the first time, and so does a stored snapshot of one.
- A difference is a `lossy` problem at the model's own path, and more of them are said. What Mermaid would refuse is an
  error: a class member with a brace, a state note with no text, a name that is a word of the grammar and takes no
  quotes.
- `Mermaid.read(codecs)(text)` answers with the diagram that read the text, so `Diagram.draw(read.diagram, read.model)`
  draws it, whichever of the types it was. Code looked the codec up again by the read's `type`. The model has its type,
  one of those the codecs read. It was `unknown`. To tell which one it is, look at the model (`"nodes" in read.model`):
  the read's `type` is any string to the compiler. Write the codecs out to have it, as in `Mermaid.read([flowchart,
  kanban])`: `Types.all` names no models, so its reads still give `unknown`.
- An option out of its range is refused with a warning, not capped. A line that does not read says "does not read: …;
  expected …".
- `title` beats `accTitle`. `er` is read in any case. Every type that reads `#…;` codes takes the names and the
  hexadecimal ones (`#copy;`, `#xA9;`).
- Items outside a section are written before the sections, and a title that a line cannot hold goes in front matter.
- A name that Mermaid refuses is an error when it is written (`Mermaid reads no id "graph" in nodes`), or is quoted where
  quotes help. 3.0 wrote it with no word. A few state ids with a `-` that Mermaid would take are refused too.
- A `;` may end a line in most types. It is part of the words in a timeline, a tree view and an Ishikawa diagram, in the
  title of a pie, a radar, a cynefin or a Wardley map, in a state's label and in a class's member. A `%%` comment may end
  the first line of any type, and a later one where Mermaid takes one: 3.0 refused it in class, pie, quadrant and xy
  charts, git graph, kanban, packet, block, C4, architecture and radar.
- A flowchart may stand on one line, `graph TD; a --> b; b --> c`, and a directive (`%%{init: ...}%%`) after a line's words.
- An ER attribute's line needs a type and a name, as in Mermaid. `float` alone is a `syntax` error at its line, where 3.0
  left the attribute out with no word.
- Writing takes about three times as long as in 3.0, under a millisecond for each sample.

A form is a list of statements. Tell it what they write, or front matter says it a second time: `titled: true` with
`meta("line")`, `directed: true` with `heading` or `direction`, and `styled` with what `styles` is given. Without `styled`, a
model that is written and read has each look rule twice.

A format of your own, in 3.0 and in 4.0. Its text begins with `arrows`; then `a -> b` is an edge of a flowchart and
`a = Start` a node's label. Either `grammar` goes to `Mermaid.make(Flowchart, grammar)`:

```ts
// 3.0
import * as Grammar from "effect-diagram/Grammar"
import type { Model_ } from "effect-diagram/types/flowchart"

const node = (m: Model_, id: string): Model_ =>
  m.nodes.some((n) => n.id === id) ? m : { ...m, nodes: [...m.nodes, { id }] }

const grammar = Grammar.make<Model_>({
  keyword: "arrows",
  empty: () => ({ nodes: [], edges: [] }),
  patterns: [
    { pattern: "arrows", slots: {}, read: (m) => m },
    {
      pattern: "{id:Id} = {label:Rest}",
      slots: {},
      read: (m, v) => {
        const [id, label] = [String(v["id"]), String(v["label"]).trim()]
        return { ...m, nodes: node(m, id).nodes.map((n) => (n.id === id ? { ...n, label } : n)) }
      }
    },
    {
      pattern: "{from:Id} -> {to:Id}",
      slots: {},
      read: (m, v) => {
        const [from, to] = [String(v["from"]), String(v["to"])]
        const both = node(node(m, from), to)
        return { ...both, edges: [...both.edges, { from, to }] }
      }
    }
  ],
  write: (m, w) => {
    w.line("arrows")
    for (const n of m.nodes) if (n.label !== undefined) w.line(`${n.id} = ${n.label}`)
    for (const e of m.edges) w.line(`${e.from} -> ${e.to}`)
  }
})
```

```ts
// 4.0
import * as Grammar from "effect-diagram/Grammar"
import { type Form, lines } from "effect-diagram/kit/Mermaid"
import { Flowchart } from "effect-diagram/types/flowchart"

// How an id and a label look in a line, how each is read, and how each is written.
const ID: Grammar.Names = { re: "[\\w.-]+", read: (id) => ({ id }), write: (id) => id }
const REST: Grammar.As = { re: ".+", read: (s) => s.trim(), write: (s) => s }
const LABEL = Grammar.opt` : ${Grammar.text("label", REST)}`
const { add, on } = Grammar.of(Flowchart)

const grammar: Form = {
  keyword: "arrows",
  expects: "an arrow such as a -> b, or a name such as a = Start",
  lines,
  statements: [
    on("nodes", Grammar.line`${Grammar.name(ID)} = ${Grammar.text("label", REST)}`),
    add("edges", Grammar.line`${Grammar.ref("from", ID, "nodes")} -> ${Grammar.ref("to", ID, "nodes")}${LABEL}`)
  ]
}
```

- `Grammar.of(Type)` makes the statements, and the compiler checks each against the type's fields: `add` for a line that
  is a new part, `part` for a part by its id, `on` for one more line of a part, `group` for a line that opens a group,
  `chain` for `a --> b --> c`, and `own` for fields of the model.
- In a `line` a piece stands for a field: `name` for the part's own id, `ref` for another part's, which it makes in the
  collection you name when no line has named it before, and `text`, `num`, `words`, `choice` or `list` for the others. What
  stands in an `opt`, a template of its own as `line` is, may be left out: the arrow above may end in `: yes`.
- The first line is the `keyword` and needs no pattern. `expects` ends what is said of a line that does not read.
- The lines are written in the order of the statements, with two spaces before each but the first, and two more in a group.
  3.0 wrote what `write` said, so a text you keep or compare may change by its spaces.

What `kit/Mermaid` had for patterns, states and writers is said by statements:

| 3.0 `kit/Mermaid`                                                                                                 | 4.0                                                                                                                 |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `title`, `accTitle`, `titles`, `accDescr`, `readMeta`, `writeDescr`, `writeChartMeta`, `titled`, `Titled`         | The statement `meta`: `meta("line")` writes the title as a line, `meta("front")` as front matter                    |
| `header`, `directedHeader`, `onceHeader`                                                                          | The form's `keyword` and `aliases`, or a `header` of its own: `heading(word)` takes a direction                     |
| `stmt`, `rest`, `skipLine`                                                                                        | A statement of your own, `{ line: { re }, read }`; `skip` for a line that is dropped, `dropped` for the rest of one |
| `num`, `bool`, `str`, `oneOf`, `plainFront`, `chartFront`, `graphFront`, `orderFront`                             | The form's `config`: each key with the field of the model it sets, checked by that field's own Schema               |
| `classDefLine`, `styleLine`, `classLine`, `multiRuleLine`, `deferStyle`, `applyStyles`, `emitClasses`, `classify` | The statement `styles`, the pieces `classes` and `className`, and `Grammar.classify`                                |
| `Group`, `openGroup`, `closeOwner`, `graphHead`, `groupDirs`                                                      | `Grammar.of(Type).group`: the parts first named in it are its own; `direction` for the lines inside it              |
| `spans`, `ensure`, `flushSpans`, `findKey`                                                                        | `named` and `find` of the `Reading`; the place of every part is kept                                                |
| `section`, `inSection`, `writeSectioned`, `Named` (a section's `id` and `name`)                                   | `Grammar.of(Type).group("sections", SECTION, SECTIONED)`                                                            |
| `TreeState`, `initTree`, `pushTree`, `writeTree`, `checkId`                                                       | `Grammar.of(Type).group` with `tree: true`: a deeper line is a child                                                |
| `uniqueId`, `written`                                                                                             | `Grammar.unique(slug(raw), taken, "_")`, `Grammar.written`                                                          |
| `cleaner`, `Quoting`, `oneLine`, `safeCodePoint`                                                                  | How a text is written in a line: `LABEL`, `QUOTED` or `bare`                                                        |
| `warn`, `unsupported`, `expected`                                                                                 | `report` and `fail` of the `Reading`                                                                                |
| `splitComma`, `csvRow`                                                                                            | `Grammar.list`, or a pattern of the line's own, as sankey's cells have                                              |
| `Mut`, `opt`, `arr`, `groupBy`, `tail`                                                                            | Gone: a form keeps no state while it reads                                                                          |

Five helpers of `kit/Mermaid` keep their names and are called in another way. `direction(groups)` is a statement.
`lossy(message, at)` gives the problem and no longer reports it: `cx.report(lossy(…))`. `ruleLine(model, styled)` gives the
function that writes one rule. `metaOf` and `unquote` read double quotes only, and `unquote(text, true)` leaves each `\` as
it is.

### Transitions and blends

`Transition.between`, `Morph.blend`, `blendInto` and `between` are called as before, with the same options. A transition is
now a blend of its two drawings by the same code, so a drag, a timeline's `Show` and a board's change move alike. The first
and the last frame are as they were. What is between looks different here:

| What changes                                                                           | 3.0                                                                 | 4.0                                                          |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------ |
| A dash, a head, an effect, a gradient, a clip or a picture, in a drag or `Morph.blend` | Jumps half way                                                      | Cross-fades, as in a transition                              |
| A group's transform or opacity, in a transition                                        | Is at its end from the first frame                                  | Moves and fades                                              |
| A mark that leaves a group that moves                                                  | Stays where it was                                                  | Goes with its group while it fades                           |
| A mark that leaves from in front of another, in a transition                           | Goes under all that stays on the first frame                        | Fades where it was, in front of what it covered              |
| A fill or a stroke that appears, or goes, in a transition                              | Two copies cross-fade, and the rest of the mark turns pale half way | Fades on the one mark                                        |
| A line whose ends change places, in a transition, or a blend with more or fewer bends  | Its ends are matched by nearness, so it comes off its parts         | Keeps its direction                                          |
| A line of one name turned round between parts that stay, in a transition               | Stays, and its head slides along it                                 | Cross-fades, its head too                                    |
| A line with no head or tail that becomes another one (by `match`), in a blend          | Keeps its direction, and can shrink to a point                      | Is run the way round that moves it least, as in a transition |
| A mark whose group moved or is drawn otherwise (a clip, an opacity), under less motion | Is as the group is at once                                          | Cross-fades                                                  |
| A blend's canvas, past a curve's end                                                   | Runs past its size as the marks do                                  | Stops at its size                                            |

- **Two marks that cross-fade in a blend** are both drawn in the colours the two mix to, or each in its own where one is
  a gradient. A gradient or an effect that two drawings define apart under one name still jumps half way in a blend, as
  in 3.0.
- **A mark that leaves** goes with its group as far as the group moves or fades. Where the later drawing gives the group
  another clip, effect or parent, the mark stays in the group as it was.

Code or styles that look for a copy by its name have to change:

- **A fading copy** is `id~1`, `id~2` and so on, the first name no mark has. It was `id~from`. Each copy keeps its own
  role, class and group.
- **A colour token** the two drawings define apart is under a `mix-…` name in the frame's palette. It was `name~from`. A
  gradient or an effect they define apart is still `name~from` in the frame's `defs`.
- **A group** kept as it was for a mark that leaves is `g~1` in the frame's `groups`. It was `g~from`.
- **`Morph.blendInto`**: go on from the scene it returns. The one handed in has the marks, but not the palette their mixed
  colours are named in, and a blend from it cross-fades those colours.

`pinnedPoses` holds in a transition too, and in its less-motion form. `splits` holds in `Morph.blend`, `blendInto` and
`between` too, among any number of drawings: each that draws the whole draws it for every piece it does not draw itself.
3.0 took the option there and did nothing with it.

### Boards and drags

- **A board's view sends one message**, `Said`, with the words of its live region. A press, a move, a key, a wheel or a
  pinch goes from the page straight to the board, so Effect UI's log and a replay of it no longer hold them.
  `Board.makeRecorded` keeps what a board was told and showed.
- **`TestBoard.answer`** speaks for a plugin's mount. The board's own mount takes the view's props and reports only words,
  so a test uses `down`, `move`, `up`, `key` and the rest.
- **`TestBoard`'s `wheel` and `scroll`** turn at the view's point they are given, also after `scrollPage`. They turned
  as far from it as the page had scrolled: a test that allowed for that must stop. Its fingers need no DOM now.
- **A film's board** (`Board.cast`) is a board like the one it was made from, on a clock the film steps. It gives the same
  frames. Its bindings react now, and what it commits is told to the `Observe` sink in effect. A time between two of its
  frames shows the earlier one: give `rate` for more of them.
- **An arrow key** with a part in hand moves it on from the last place asked for. It went on from the last one shown, so
  keys pressed faster than the board drew were lost. On a stage a key's sample has the clock's time.
- **A `Figure`** asks the window of its own element for a `ResizeObserver`. In a browser that is the global one, as
  before. A test that gives a simulated page an observer of its own puts it on `document.defaultView`, which there need
  not be `globalThis`.
- **A stage goes on a page as a board does**: `BoardView.make(stage, options)`. Before, a page over its own state turned
  each pointer, touch, wheel and key into a `Stage.Input` itself, and drew the scene, the ring and the live region.

  ```ts
  // `stage` is what `Stage.make({ state, target })` gives; `view(h)` places it in a parent's view.
  const view = BoardView.make(stage, { label: "Two shelves of books", plugins: [BoardView.plugins.zoomHud()] })
  ```

  A stage with no `A11y.Announcer` in context says its steps in its view's live region. It said nothing. `TestBoard`
  drives a board's view only: test a stage by its `input`.
- **A page that mounts a board on layers of its own provides an `AtomRegistry`.** `Layers.browser` holds one now. Without
  it, a board mounted while the page is busy stays empty, the second of two nearly always. Add `AtomRegistry.layer`, from
  `effect/reactivity/AtomRegistry`, to what the program that mounts the view runs on.
- **A plugin that reads no model has no type argument.** `BoardView.BoardPlugin` fits a board of any model and a stage,
  and so do the six in `BoardView.plugins`. One of your own that reads the model names the adapter it reads it from. Over
  a board's, its body stays as it was:

  ```ts
  // 3.0
  const count: BoardView.BoardPlugin<Model_> = { id: "count", toolbar: (h, adapter) => … }
  BoardView.plugins.zoomHud<Model_>()

  // 4.0
  const count: BoardView.BoardPlugin<Board.ViewAdapter<Flowchart>> = { id: "count", toolbar: (h, adapter) => … }
  BoardView.plugins.zoomHud()
  ```

  Over `Stage.ViewAdapter<Flowchart>` it fits a stage of that state too. `adapter.state` is no `SubscriptionRef` there:
  read `adapter.state.value`. `BoardView.Options<M>` is `BoardView.Options<Board.ViewAdapter<M>>` likewise. An adapter
  written by hand can give `tied`, the parts that stay lit beside a picked one; without it a pick dims nothing. It gives
  no `pin`, which nothing read.
- **A picked part keeps lit all that the model ties to it.** A box keeps its lines and its group; a group all that is in
  it, with the lines between; a note what it is for; a topic its branch; a line its two ends. 3.0 went by the parts' keys
  and missed some, as the ends of a line with an id of its own. `GraphView.tied` gives the same to a page of yours.
- **New: a drawing whose parts a reader presses, with no board and no library on the page.** `partsOf` makes plain JSON
  of a scene, and `PartsView` draws it: each part a button to a mouse, a finger, the keys and a screen reader, the one
  pressed pinned, and what it isn't tied to faint. Both are in `effect-diagram/ui`. If you wrote this over
  `Svg.describeMark`, which is gone, use them in its place:

  ```ts
  // In the build, or on the server.
  const drawing = partsOf(scene, { tied: GraphView.tied(Flowchart)(model) })
  // In the page's view. `model.pinned` is your own state: the part pressed, or `undefined` once none is.
  PartsView(h, drawing, { pinned: model.pinned, onPress: (part) => Message.Pressed({ part }) })
  ```

- **A binding is a function.** `Board.Binding<M>` takes the model and answers with the patch that makes its rule hold, or
  none. It was a record of five fields, of which the board used one, so keep the body of `react` and delete the rest. If
  yours read `react`'s second argument, drop that too: it was `from` and then `to` after every edit, whatever had
  changed.

  ```ts
  // 3.0
  const edgesFollowNodes: Board.Binding<Model_> = {
    type: "edges-follow-nodes",
    from: Flowchart.part("edges", "*"),
    to: Flowchart.part("nodes", "*"),
    react: (model) => …
  }

  // 4.0
  const edgesFollowNodes: Board.Binding<Flowchart> = (model) => …
  ```

- **A stage** shows a drag's previews while a slow `setState` still draws.
- **A stage says where a drag would land.** `Drag.state(next, { label })` names a place, and the stage says it as the
  drag shows it. It said only the target's own `labelOf`, so a place's label went unheard. The words are on each preview
  as `Drag.Preview.label`, `""` for none. A preview built by hand gives one. Where a place and its target both have
  words, the place's own are said; they were the target's. A place with neither is said in none, where its key was read.
- **A part with nowhere to go is left alone.** On a stage, a part whose drag can only end where it began is picked up by
  no press, and the keys pass it by, as on a board. Before, it was picked up and put back. The keys also pass a `vary` by
  whose `step` (8 unless you give one) is past its constraints, since they can't move it. `Drag.varies(spec)` and
  `Drag.reach(spec, target)` ask the same of a drag of your own.
- **After a drop with the keys, the part dropped stays the keys' own**, so Space picks it up again. A stage forgot it.
  Where the drop changes the part's key, as a move to another place in a list does, a stage's keys and a board's
  selection are on its new key, the rest of the selection as it was. A board's stayed on the old one, which was by then
  another part's.
- **A `between`'s blend is said in the target's words** (`labelOf`), or in none. It was said as its states and their
  shares.
- **Less motion**, asked for in the middle of a character's drag, holds at once. It waited for the next drag.
- `Session.rebase` on a drag that has ended lists the choices it held. The list was empty.
- **A drag's modifier acts on what it is written round**, where `onDrop`, `during`, `withFloating`, `withSnapRadius` and
  `withChaining` round one choice acted on every other too. Code that wrote one round the first choice of a `closest` or
  a `custom` and relied on it for all writes it round the `closest` or the `custom`. In a `between` it holds while its
  state is the heaviest, or with a `join` while that state weighs anything. The two transitions are still the whole
  drag's, wherever the spec names them.

  One round the spec of a `whenFar` no longer holds over its background, so a part that is to follow the pointer there
  too floats round both:

  ```ts
  // 3.0
  Drag.whenFar(Drag.withFloating(near), background, gaps)

  // 4.0
  Drag.withFloating(Drag.whenFar(near, background, gaps))
  ```

### Timelines

A timeline has one language now, its steps. A clip is a step made by a constructor, and a spec is a list of steps as data.
`Motion.show`, `reveal`, `animate`, `all`, `seq` and the other constructors, `Motion.gen`, `Motion.add` and the functions of
`Position` are called as before. What code or stored JSON spells out itself changes:

| 3.0                                                                         | 4.0                                                                       |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `easing` in a step, a stagger or a keyframe                                 | `curve` (a preset given as an object keeps its `easing`)                  |
| `{ _tag: "Along", mark: "dot", … }`                                         | `{ _tag: "Along", targets: ["dot"], … }`                                  |
| An `Overlay` step's `scene: (t) => Scene`                                   | `at`, which gives marks or a scene                                        |
| `Motion.Spec`: `{ clips: [{ clip, position }] }`                            | `{ steps: [step] }`, the position in the step as its `start`              |
| A spec's `target: "a"` or `target: ["a", "b"]`                              | `targets: ["a"]`, `targets: ["a", "b"]`                                   |
| A spec's `All`, `Seq`, `Stagger` with `each` and `clips`                    | `Parallel`, `Sequence`, `Parallel` with `stagger` and `steps`             |
| A spec's `Animate` with no `composite`                                      | `composite: "replace"`, unless its moves are to add up in turn            |
| A spec's `Show` with `duration`                                             | `transition: { duration }`                                                |
| A spec's camera: `focus: "a"`, `zoom: 2`                                    | `frame: ["a"]`, `minZoom: 2` and `maxZoom: 2`                             |
| A spec's camera with no `focus`, `focus: []` or `focus: "all"`              | `frame: "all"` (`frame: "home"` is what `Motion.camera("reset")` goes to) |
| A position as data: `AfterPrevious`, `WithPrevious`                         | `After`, `With`                                                           |
| `offsetMs` in a position, `AtEnd` and `AtLabel` too                         | `offset`                                                                  |
| `{ _tag: "Absolute", atMs: 100 }`                                           | `{ _tag: "At", time: 100 }`                                               |
| `Motion.ClipSpec`, `Motion.TargetSpec`, `Motion.Anchor`                     | `Motion.StepSpec`, its `targets`, `Position.Position`                     |
| `Clip.id` of `all`, `seq` (and `morph`), `stagger`: `all`, `seq`, `stagger` | `parallel`, `sequence`, `parallel`                                        |
| A problem's `at`: `/clips/2`, `/clips/2:animate`                            | `/steps/2/start` for where it starts, `/steps/2` for what it writes       |
| `body` in a clip's JSON                                                     | `clip.step._tag`                                                          |

The same timeline as data, in both:

```ts
// 3.0
const before = {
  clips: [
    { clip: { _tag: "Reveal", target: "a", duration: 300 } },
    {
      clip: { _tag: "Animate", target: "a", keyframes: [{ pose: { x: 40 } }], duration: 200 },
      position: { _tag: "AtEnd", offsetMs: 500 }
    },
    { clip: { _tag: "Camera", focus: "a", zoom: 2, duration: 400 }, position: { _tag: "WithPrevious", offsetMs: 0 } }
  ]
}

// 4.0
const after = {
  steps: [
    { _tag: "Reveal", targets: ["a"], duration: 300 },
    {
      _tag: "Animate",
      targets: ["a"],
      keyframes: [{ pose: { x: 40 } }],
      duration: 200,
      composite: "replace",
      start: { _tag: "AtEnd", offset: 500 }
    },
    { _tag: "Camera", frame: ["a"], minZoom: 2, maxZoom: 2, duration: 400, start: { _tag: "With" } }
  ]
}
```

- **Two steps that write one property of one mark at once** replace each other: the later one wins, and the timeline says
  `motion/overlap`. In a timeline of steps they added up. Say `composite: "add"` for that, or `overwrite: "auto"` when the
  later one is meant to win. One after the other they add up, as before: a move by 40 to the right, then one by 20 down,
  ends 40 to the right and 20 down. Clips replace in turn too, as before: `Motion.animate` writes `composite: "replace"`
  into its step unless told. An `Animate` in a stored spec of 3.0 did the same with no `composite`, so write
  `composite: "replace"` into its step.
- **An animation that replaces another** (each clip of `Motion.animate`, unless told) goes on from where that one has the mark
  by then, and ends where it did. It started from how the mark is drawn, so a turn to 90 degrees and then one to 120 jumped
  back to 0 first. To start from there, say so: `[{ at: 0, pose: {} }, { pose: { rotate: 120 } }]`. So does one that cuts
  into a player (`interrupt`).
- **A step placed `At` a time inside a `Parallel` or a `Sequence`** counts from the start of that group. It counted from the
  start of the timeline.
- **`Motion.windows` and a player's `Started`** have an entry for each step, those inside a group too, under
  `<n>:<name>` as a clip always had (`1:reveal`; a step was `1:Reveal`). A group has an entry of its own when it has a
  `name`: `{ _tag: "Sequence", name: "intro", steps }`. One without a name counts for nothing itself: when it is empty, or
  its steps all play before the place it was given, the timeline is no longer kept open up to that place.
- **`Timeline.steps`** are the steps as they were given. They were the steps a clip was compiled to. A clip added to a
  `Motion.timeline` comes after all of its steps, as before, so there they are one group before it.
- **`Motion.fromSpec`** checks its spec against `Motion.SpecSchema` and throws for what isn't one. Both refuse a key no step
  has, by its name and at any depth, whoever reads the spec: a spec of 3.0, and one with a key of 3.0 left in a step
  (`easing`, `offsetMs`). 3.0 left such a key out, and the step played without it. The agent's `animate` refuses it too.
- **A selection in a spec** (`targets: { role: "node" }`) picks marks by `ids`, `role`, `class` and `collection`, one of them
  at least. `where` and `type` need a model, which a timeline's scenes have not, so a step's selection has neither key.
- **`Motion.along` by a part's key** moves all of the part, as the other clips do. Where the part's key is also the id of
  one of its marks, as a node's box has it, that mark went alone and left its label behind.
- **More mistakes are said** in a timeline of steps: two that overwrite each other, a label or a word that nothing has.
- Under less motion a moving target's group keeps the id it has in the full form.

### Checking your own types

**A law that does not hold fails**, with a `LawError`: the law, why, the smallest model that breaks it, and the token
that replays it. A test of a law is the law itself. In 3.0 a law gave a `LawResult` whatever it found, and a test that did
not read `ok` passed.

```ts
// 3.0
const results = yield * Testing.laws(Parcel)
expect(results.filter((r) => !r.ok)).toEqual([])

// 4.0
yield * Testing.laws(Parcel)
```

`Testing.laws` runs every law and fails with all that do not hold, a reason each. `contrast` and `geometry` are plain
functions, as before, and give a `LawResult`. `typeIdGuardLaw` and `durationValidationLaw` are Effects.

The laws of an actor and of a drag, `ScriptTesting.laws` and `DragTesting.feel`, are not in `effect-diagram/testing` and do
not fail: each still gives a list of results, so a test of them goes on reading `ok`.

A run of `layoutHonest` or `reducedCuts` (both are in `Testing.laws`) that checked nothing fails, where it passed: no
model drawn had two parts in one frame, or no edit changed the drawing. The message says so. With few `runs`, draw
more. A type whose models can hold no such pair gives its own with `models`, which are checked as they are.

A law takes the options it reads. `LawOptions` holds all of them, for `laws` and each law of a type's drawing; a law that
reads a type's models but not how they are drawn (`patchInverse`, `dragFeel`, a story's, most of `InteractionLaws`) takes
`ModelOptions`, without `look`, `widths` and `drawn`; one that draws values of its own (`roundTrip`, `SceneLaws`,
`MotionLaws`) takes `CheckOptions`: `runs`, `seed` and `replay`. In 3.0 these took every option and ignored the rest.

### Recordings and logs

- Text logs are in Effect's own formats, with the trace's ids after the line, and `fiberId` for `fiber_id`.
- `freezeOnP99` compares with the exact 99th percentile, worked out every 32 events. `onFreeze` may be given no entry.
- A recording made by 3.0 that holds a breadcrumb or a `PoolSample` cannot be read.
- `scene/overlaps` counts in `pairs` the marks behind each text whose boxes meet it.
- The link from a drag's render to the pointer it answers is `ed.link: "drag.pointer"`, as other links are named. It was
  `drag.link: "pointer"`: a saved query or a dashboard that reads it needs the new name.

### Fixed

- `Diagram.draw(type, model)` with a model typed `any`, as `JSON.parse` gives it, was taken for the call that waits for
  its diagram: its type was a function. So were `check`, `problems`, `salvage`, `drawTotal`, `drawUnknown` and
  `Board.make`.
- A line with an id of its own, picked or pinned on a board, was drawn with its two boxes faint, and a box with its line
  faint. So was a sequence's participant with its messages.
- `Mermaid.write` never ended on a block diagram with a group that has no id. Six of the docs' own texts were written in
  a form Mermaid refuses.
- `Scene.Schema` refused every C4 drawing, and every drawing in a look with no dark palette.
- The `grid` engine never ended when a part had its group's name.
- A stroke that named a gradient drew nothing. A board's view ignored a line's fixed width.
- `Png.write` failed when a fading group was drawn in two runs and one of them was off the canvas.
- A word that a film's narration never says is a problem, `script/unknown-word`: the clip played at once. A word it says more
  than once is one too, `script/ambiguous-word`, and `motion/ambiguous-cue` in a timeline: the cue is on the first, as
  before, and each use is listed. Say which one is meant: `m.onCue({ line: "intro", word: "order", nth: 2 }, clip)`, and the
  same for `Script.onWord` and a film's JSON, by the `line` that `Motion.withNarration` may give each word, by `nth`
  (1 the first, whatever its case), or by both. A bare word in code that is said in other letters alone (`order`, where
  the narration has `Order`) is found now; it was `motion/unknown-cue`, and its clip came after the one before.
- A fact told and taken back within one frame is not played, and every `tell` still waiting when its line ends gets an
  answer.
- `Motion.frames` with a rate that is no rate falls back to 60 a second. It threw.
- A clip with a position of its own inside `Motion.all` or `Motion.stagger` is placed there, and a timeline used as a clip
  plays its steps at their own times. What a flash, a circle or a camera's reset acts on no longer depends on the order in
  which clips are written.
- A move timed by its start that starts late for want of room (`script/no-room`) is not `pinned` in its line's `moments`. It
  said that it was, and an actor with such moves could fail the `frames` law of `ScriptTesting.laws`.
- A drag closed before its first turn left whoever read its `previews` or waited on `awaitSettled` waiting for ever.
- A plugin's chord or a new size that died took the board's view down with it. It is logged, and the view goes on.
- The host of a picture's web address is sent no trace headers.
- After a rebase that makes a new spec, `Session.spec` was still the old one.
- In a film or a timeline, a scene shown or morphed to after a camera move started zoomed in again, so the picture
  jumped. Such a film has other frames than in 3.0.
- A picture's web address is asked for as it is written. Its query was written anew, which a signed address does not
  survive.
- A key that holds `undefined` is a key left out, as the types and `Diagram.draw` have it. `Diagram.check` refused it,
  and `salvage` and `drawUnknown` removed the part that had it. A key whose Schema takes `undefined` keeps it.
- A word of many thousand letters took time by the square of its length.
- The command takes a model that is alone in its JSON file for the type that has its keys, and says that type's faults.
  Most were taken for an `info` diagram, because a key that a type does not know is only a warning. Where two types know
  the same keys and find as little wrong, the first served is taken, so a swimlane's model is read as a flowchart:
  `--type swimlane` says what it is, and so does `{ "type": ..., "model": ... }`.
- A morph grows a hole that one shape lacks from its middle. It grew from a point beside it, as the closing edge was left
  out. An open outline drawn back to its start meets a closed one as the loop it is; it bulged on its way to the same
  outline closed.

## 3.0: one Effect pipeline

Everything that lays out is an `Effect`: a drawing, a layout engine, a visual's preparation. One pass draws a model and
waits where it must, so an engine or a solver that takes time works everywhere, `Diagram.responsive` and
`Diagram.toVisual` too. A draw that nothing holds up still ends in one go, under `Effect.runSync` as well.

| 2.0                                                                 | 3.0                                                                                                                                                                            |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Diagram.DrawEnv`                                                   | `Diagram.DrawAttempt`, with `prepared`: what the form's `needs` worked out (`Fit.Need.prepared`)                                                                               |
| `drawing: (model, env) => Kernel.done(scene)`                       | `drawing: (model, attempt) => Effect.succeed(scene)`                                                                                                                           |
| `drawing: (model, env) => Kernel.map(Kit.draw(spec), f)`            | `drawing: (model, attempt) => Effect.map(Kit.draw(spec, attempt), f)`                                                                                                          |
| `Kernel.make({ init, step, peek })`                                 | `Kernel.cooperative({ init, step, peek })`, an `Effect`                                                                                                                        |
| `Kernel.run`, `sliced`, `progress`                                  | The work is an `Effect`: run it. `BudgetExceeded` is past `maxUnits`; `Kernel.Provisional` is given each best so far                                                           |
| `Kernel.map`, `flatMap`, `best`, `tap`, `drain`                     | `Effect.map`, `Effect.flatMap`, `Effect.all` and a minimum, `Kernel.Provisional`, `Effect.runSync`                                                                             |
| `ChartKit.finish`, `OrderKit.finish`, `DrawKit.frameScene`          | The same, each giving an `Effect` of the scene                                                                                                                                 |
| `Layout.EffectEngine`, `Layout.isEffectEngine`                      | `Layout.Engine`: every engine's `run` gives an `Effect`                                                                                                                        |
| `Visual<"sync">`, `Visual<"async">`                                 | `Visual`                                                                                                                                                                       |
| `Visual.prepareSync`, `Visual.compileSync`                          | `Visual.prepare`, `Visual.compile`; with `{ measure }` they need no service                                                                                                    |
| `sink` in `CompileOptions`, `Fit.Options`, `RunOptions`             | `Observe.Current`, read where the work runs (`Effect.provideService(self, Observe.Current, sink)`)                                                                             |
| `Diagram.toVisual(type, model, env)`                                | The same call, giving an `Effect` of the visual                                                                                                                                |
| `Fit.run`, `Fit.boundaries`                                         | The same calls, giving an `Effect`                                                                                                                                             |
| `Motion.visualSignal(signal, render)`                               | The same call, giving an `Effect` of the clip: it lays out before it plays, at 60 frames a second                                                                              |
| `Data.csv(diagram, options?)(text)` (returning `Result`)            | Returns `Effect.Effect<M, Problem.DiagramError>` (no sync twin; zero `Effect.runSync` in `packages/*/src`). Needs no service, so a host may still run it with `Effect.runSync` |
| `Agent.Refs` (`put` / `get` sync)                                   | `put` and `get` return `Effect` (backed by `effect/Cache`, reading the calling fiber's `Clock`, with `>=` TTL expiry)                                                          |
| `Png.layerWasmPool({ size, spawn })`                                | `Png.layerWasmPool({ size })`, needing `Worker.WorkerPlatform` and `Worker.Spawner` (`effect/workers`): `Png.layerWebWorkers`, or the host's own (below)                       |
| `Png.Thread`, a host's `spawn(module)` and the worker's `run(port)` | The host's `Worker.WorkerPlatform` and `Worker.Spawner` (Node: `NodeWorker.layer`), and a worker entry that launches `Png.layerWorker` over its `WorkerRunnerPlatform`         |

### The worker pool speaks `effect/rpc` over `effect/workers`

`Png.layerWasmPool`'s workers are `effect/workers` workers serving an `RpcGroup` of one request, a frame; each
worker's setup (resvg's WASM, the fonts and pictures) is its protocol's initial message. The bespoke `spawn` option
and `Png.Thread` are gone: the pool takes the standard `Worker.WorkerPlatform` and `Worker.Spawner` services, so any
platform's workers serve it. Where there are Web Workers (Bun, Deno, browsers), provide `Png.layerWebWorkers`;
`Png.layerAuto` already does.

```ts
// 2.0
Png.layerWasmPool({ size: 4 })

// 3.0: Bun, Deno and browsers
Png.layerWasmPool({ size: 4 }).pipe(Layer.provide(Png.layerWebWorkers))
```

On Node, where 2.0 took a `spawn` that started a `worker_threads` thread on the module it was given, the host gives its
platform and spawner (`@effect/platform-node`), and its own worker entry runs `Png.layerWorker`:

```ts
// png-worker.ts: the worker's entry
import * as NodeRuntime from "@effect/platform-node/NodeRuntime"
import * as NodeWorkerRunner from "@effect/platform-node/NodeWorkerRunner"
import * as Png from "effect-diagram/Png"
import * as Layer from "effect/Layer"

NodeRuntime.runMain(Layer.launch(Layer.provide(Png.layerWorker, NodeWorkerRunner.layer)))

// The host
import * as NodeWorker from "@effect/platform-node/NodeWorker"
import { Worker } from "node:worker_threads"

const rasterizer = Png.layerWasmPool({ size: 4 }).pipe(
  Layer.provide(NodeWorker.layer(() => new Worker(new URL("./png-worker.ts", import.meta.url))))
)
```

A frame interrupted while its worker draws is no longer the end of that worker: the worker is told (the protocol's
`Interrupt`), finishes the frame it cannot stop, and draws the next one, whose answer is told apart by its request's
id. A worker that fails as a thread is still dropped and replaced. `PoolSample`'s `invalidate` is that drop, and its
`setup` times a worker from its spawn to its answer, its setup sent.

## 2.0 release notes

2.0 is the rewrite's first release. ["From 0.1.0-beta.0"](#from-010-beta0) maps the release before it onto it; this
section is what the betas of the rewrite (0.1.0-beta.1 and 0.1.0-beta.2) did not have, and what changed since them. The
guides show each piece whole, in code that the repository's tests run (`apps/docs/guides`, built into the docs site),
and each guide's entry point, which provides its services, is `apps/docs/examples/code/guide-<guide>.ts`.

**Breaking changes are in one place:** ["Breaking changes"](#breaking-changes) below, two tables. The root
[CHANGELOG.md](../CHANGELOG.md) is this section in short.

### New in 2.0

- **`effect-diagram/Layers`**: the usual services in one `Effect.provide`. `Layers.headless` is the measure, the fonts,
  the built-in layout engines as the `Solver`, the drag's solver and motion at full strength, with no platform;
  `Layers.render` adds the fastest rasterizer the host has, over the host's `FileSystem` and `Path`; `Layers.browser`
  is a page's (animation frames, the reader's motion preference, live regions); `Layers.test` is `headless` for a
  test. The single-service layers (`Text.layerBuiltin`, `Png.layerWasm`) still work.
- **`effect-diagram/Visual`**: the layer every type draws with, for graphics that are no diagram. Rows, columns,
  grids, text and boxes; `Visual.ref` and `Visual.bind` name a visual, `connect` and `callout` draw between anchors,
  `surround`, `align` and `distribute` settle over refs; `Visual.compile` gives a scene, `Visual.prepare` a visual
  that `Motion` can move, and `Visual.sameLayout` / `Visual.repaint` repaint a prepared visual without re-running
  layout.
- **`effect-diagram/Story`**: one diagram at several moments (`Story.make`, `step`, `scenario`, `layer`), drawn in
  order (`Story.drawAll`) or played on one timeline (`Story.compile`). A story is data too (`Story.toSpec`,
  `Story.fromSpec`, `Story.SpecSchema`): the command line films that JSON (`effect-diagram render story.json --to
  mp4`), and the agent's `animate` verb takes a story's entries or a motion spec and answers with its length, its
  labels and the audit's findings.
- **`Motion.gen`**: a timeline written as a generator, each clip yielded with `yield*` after the one before (as an
  Effect is in `Effect.gen`), with a cursor that places a clip beside another (`withPrev`, `overlap`, `label`, `at`).
  `Motion.timeline([...])` still works. A clip takes its curve by name, as data, or as a `Curve` itself
  (`effect-diagram/Curve`), and so does every signal of `effect-diagram/Signal`.
- **`effect-diagram/Units`**: screen and world px, milliseconds and frames told apart when compiling. `Units.millis`
  reads a duration and answers `InvalidDuration` as a value; `Units.millisUnsafe` throws it.
- **`Scene.unproject(scene, point)`**: the point of the drawing that shows at a point of the screen, `project`
  undone (an `Option`: none where the camera flattens the drawing). **`Scene.CombinerDefs`** merges two sets of
  defs by name, the second's over the first's, as `effect/Combiner` folds.
- **`effect-diagram/Video`**: `Video.encode(options)` hands a stream of frames (`Frames.stream`) to the
  `Video.Encoder` service in context. `@effect-diagram/render/Video` ships optional ffmpeg layers
  (`Video.layerFfmpeg`, `Video.layerFfmpegAt`, and `Video.layerFfmpegFirst`) that spawn `ffmpeg` through Effect's
  `ChildProcessSpawner` with no platform-specific imports in the library (the host supplies the spawner and any
  `ffmpeg` binary), while `Video.Encoder` remains swappable for browser WebCodecs or custom encoders.
- **`effect-diagram/Geometry`**: plain 2D geometry primitives (vectors, affine maps, cubic Bézier chains, SVG path
  data, boxes, rays, and line-end markers) shared across scene, layout, morph, and core kits.
- **`effect-diagram/Order`**: base-62 fractional order keys (`OrderKey`, `keyBetween`) for conflict-free single-field
  list reordering.
- **`Diagram.define` and `Diagram.byName`**: compose a built-in diagram type from a model Schema and its Schema-free
  `Drawable`, and look up a diagram type by name among served entries (`Diagram.Types`).
- **`Drag.target`** and **`effect-diagram/Stage`**: a drag over any state, with no diagram. A target says how a state
  is drawn and what a press on a part may do; `Stage.make({ state, target })` runs it on a page and takes pointer,
  key, wheel and pinch events as plain values. `DragTesting.feel(target, cases)` holds any target to the 18 feel
  laws with no browser. `@effect-diagram/drag` depends on scene and morph alone, and `Drag.solve` and
  `Drag.targetOf` fail with its own `Drag.Unreachable`.
- **Boards**: `Board.batch(board, effect, { history })` makes several edits one undo step; `bindings` keep two kinds
  of part in step inside one commit; `camera` sets the zoom's steps and what a wheel does;
  `effect-diagram/Board/EventLog` (`layer`, `sync`, `events`, `compact`) keeps boards on several machines in step
  over Effect's event log (experimental, as that is).
- **`effect-diagram/Solver`**: the contract a layout solver keeps, a service. `Layout.layerBuiltins` is the built-in
  engines', `effect-diagram/Elk` has ELK's (`elkjs`, an optional peer), and `Layout.route([{ when, layer }],
  otherwise)` picks one by the request.
- **`Png.layerAuto`**: the native resvg where it is installed, else the WASM pool on workers, else WASM in place.
- **`effect-diagram/AgUi`**: the agent's verbs as an AG-UI handler (`AgUi.handler(options).run`), for a chat page.
- **`effect-diagram/testing/Ecosystem`**: `EcosystemLaws`, the laws of the opt-in integrations (the event log,
  AG-UI), on a path of their own, so `effect-diagram/testing` loads neither `effect/eventlog` nor `effect/ai`.
- **The command line**: `--watch` runs a command again on every save, with its services built afresh;
  `--otlp[=url]` sends traces, metrics and logs to an OpenTelemetry collector; a config's `assets` slot fetches
  pictures by address over a client that resolves each name once and pins the connection to the addresses it
  checked. Its own knobs are five environment variables: `ED_OTLP_URL`, `ED_DEVTOOLS_URL`, `ED_WORKERS`,
  `ED_FFMPEG` and `ED_LOG_LEVEL`. `effect-diagram --help` names `--watch`, `--devtools[=url]` and `--otlp[=url]`.

### Breaking changes

Two tables. The first is what code written for 0.1.0-beta.2 must change. The second is what changed late, after
0.1.0-beta.2 and before the release: nothing in it was ever in a beta, but a program or a note written against an
earlier build of 2.0, or an earlier copy of these docs, has to change.

#### Since 0.1.0-beta.2

| 0.1.0-beta.2                                                                                                                              | 2.0                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Board.make(type)(model, options)`                                                                                                        | `Board.make(type, model, options)`; `Board.make(model, options)` is the piped form                                                                                                                                                                                                                                                                       |
| a board's `options.drag` (a page's drags over the type's)                                                                                 | `options.target`: `DragTarget.make(type)` is the type's own drags, `DragTarget.make(type, { drag })` adds a page's                                                                                                                                                                                                                                       |
| `Drag.generate(type)(model, scene, part)`                                                                                                 | `DragTarget.generate(type, model, scene, part)`                                                                                                                                                                                                                                                                                                          |
| `Drag.Spec<M>`, a spec over a model whose states are choices                                                                              | `Drag.Spec<S, A>`, over any state `S` and action `A`; `Drag.state(next)` is a state reached directly, `Drag.fixed(action)` one reached by action                                                                                                                                                                                                         |
| `BoardView(h, board, { zoom, build, cards, copy })` from `effect-diagram/ui`                                                              | `BoardView.make(board, { plugins })(h)` from `effect-diagram/BoardView`                                                                                                                                                                                                                                                                                  |
| the features `zoom`, `build(...)`, `cards(...)`, `copy(...)` (`BoardFeature`)                                                             | plugin values: `BoardView.plugins.zoomHud()`, `build(options)`, `cards(card)`, `copy(png)`, and the new `minimap()` and `snapGuides()`                                                                                                                                                                                                                   |
| zoom, on only where the view was given `zoom`                                                                                             | the board's own camera (`Board.make`'s `camera` option); `zoomHud()` only adds its buttons                                                                                                                                                                                                                                                               |
| `effect-diagram/Stage`: what an actor reads of where it acts                                                                              | `effect-diagram/Page` (`Page.Page`, `PageError`, `Board.page`); `effect-diagram/Stage` is now the drag runtime, `Stage.make`                                                                                                                                                                                                                             |
| `effect-diagram/Frame`: fixed sizes for video (`Frame.reel`)                                                                              | `effect-diagram/Viewport`: `Viewport.vertical()`, `landscape()`, `square()`, `slide()` and `og()`, each taking options                                                                                                                                                                                                                                   |
| `PngError` with a `reason`                                                                                                                | `PngError` with a `reason` and the `cause`, which a rasterizer of one's own passes on                                                                                                                                                                                                                                                                    |
| a program provides `Text.layerBuiltin`, a rasterizer and a solver apiece                                                                  | `Layers.headless` or `Layers.render` provides the set; each service is still its own layer to swap                                                                                                                                                                                                                                                       |
| `Motion.between`, `Motion.curve`, `Motion.spring`, `Motion.lerp`, `Motion.mixMarks`                                                       | `Transition.between`, `Curve.fromSpec`, `Spring.channel`, `Morph.between` and `Morph.blend`, with no aliases left: the table under ["From 0.1.0-beta.2"](#from-010-beta2-curves-springs-blends-and-transitions-are-morphs)                                                                                                                               |
| `Figure(h, diagram, model, options)` from `effect-diagram/ui`, which drew as it was read                                                  | `Figure(h, forms, options?)`: draw the forms in your own Effect (`Diagram.responsive(type, model, { min, max })`) and pass them as they are; the view runs no Effect                                                                                                                                                                                     |
| a negative or `NaN` duration given as a number, which morph and motion clamped                                                            | every duration is checked as its text form is: a clip is finite and at least 0, an offset finite, and only a loop lasts `Infinity`. The plain functions that take a `Duration.Input` (`Transition.between`, `Motion`'s clips and positions, a `Player`'s seek) throw `InvalidDuration` (`not a clip duration: -1`); `Units.millis` answers it as a value |
| `Drag.solve` and `Drag.targetOf` failing with motion's `Script.Unreachable`; `@effect-diagram/drag` depending on `@effect-diagram/motion` | they fail with `Drag.Unreachable` (`{ reason }`); drag depends on scene and morph alone                                                                                                                                                                                                                                                                  |
| `BoardView.plugins.copy(png)` in any browser with a clipboard                                                                             | it needs ES2024's `Promise.withResolvers` (Chrome 119, Firefox 121, Safari 17.4); in an older browser the live region says the picture could not be copied, and nothing throws                                                                                                                                                                           |

#### Since earlier builds of 2.0

| An earlier build, or an earlier copy of the docs                                                                                                 | 2.0                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EcosystemLaws` exported from `effect-diagram/testing`                                                                                           | `import * as EcosystemLaws from "effect-diagram/testing/Ecosystem"` (`@effect-diagram/testing/testing/Ecosystem`); `effect-diagram/testing` no longer exports it |
| the command's `EFFECT_DIAGRAM_OTLP`, `EFFECT_DIAGRAM_DEVTOOLS`, `EFFECT_DIAGRAM_WORKERS`, `EFFECT_DIAGRAM_FFMPEG` and `EFFECT_DIAGRAM_LOG_LEVEL` | `ED_OTLP_URL`, `ED_DEVTOOLS_URL`, `ED_WORKERS`, `ED_FFMPEG` and `ED_LOG_LEVEL`; the old names are read no more                                                   |
| `yield clip` inside `Motion.gen`, the only form                                                                                                  | `yield* clip`, as in `Effect.gen` (a clip is iterable and gives itself once); a plain `yield` still places the clip, so nothing breaks                           |
| `Units.millisUnsafe(n)` letting any number through                                                                                               | it checks a number for its kind as it checks a string, and throws `InvalidDuration`                                                                              |
| a story filmed only by a program of one's own (`Story.compile`, `Frames.stream`, `Video.encode`)                                                 | also `effect-diagram render story.json` and the agent's `animate`; the program still works                                                                       |
| `prepared.boxOf(id)` of a connector or a callout, or of a ref inside one, giving an empty box                                                    | none: a link has no box in the layout; `Scene.boundsOf(scene, [id])` gives what it draws                                                                         |
| an edge to a missing one-letter id retargeted to another one-letter id                                                                           | the fix removes the edge: a one-letter name has no near name. Among longer names a tie still goes to the first                                                   |
| a pie's slice or a sankey's link dragged to any value                                                                                            | a value over 100 times what the collection came to at the press is refused                                                                                       |
| `effect-diagram render story.json` drawing each entry at its own size                                                                            | one frame for the whole film, the widest entry's width by the tallest's height, each entry centred                                                               |
| `DragTesting.feel`'s `rateInvariance` comparing every match of the 120 Hz run                                                                    | it compares the two rates where a 60 Hz frame ends, which is all a 60 Hz page can show                                                                           |
| a board's last edits lost from `Board/EventLog` when its scope closed at once                                                                    | closing the sync's scope writes what is left first                                                                                                               |
| per-type `describe()` alt-text phrasing differing across the 33 diagram types                                                                    | all 33 types share one `describe()` builder in `kit/Draw`, normalizing diagram alt-text wording while drawn scenes stay identical                                |

A board view written for the beta:

```ts
// 0.1.0-beta.2
import { BoardView, zoom } from "effect-diagram/ui"
const view = BoardView(h, board, { label: "Signup flow", zoom })

// 2.0
import * as BoardView from "effect-diagram/BoardView"
const view = BoardView.make(board, { label: "Signup flow", plugins: [BoardView.plugins.zoomHud()] })(h)
```

## From 0.1.0-beta.0

0.1.0-beta.0 is the release before the rewrite (`main` at 9fed63dc, not on npm). The rewrite keeps its 33 diagram types
and their Mermaid, and changes nearly everything around them: one package with an entry per module and per type, Effect
4.2, models as Effect Schemas with parts and references, a look instead of themes, problems with 36 shared codes, and a
command line whose verbs are the MCP server's. Each section from here to the end says what you wrote against
0.1.0-beta.0 and what you write now. Every claim was checked in both trees when the rewrite was done, and the commands
were run.

## Install and support

```sh
bun add effect-diagram effect             # effect ~4.2.2; the library needs nothing else
bun add @resvg/resvg-wasm                 # only to write PNGs
bun add -d effect-diagram-cli             # the command line, on Bun; @effect/platform-bun comes with it
```

|                        | 0.1.0-beta.0                                                 | now                                                                                                                                                                             |
| ---------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Effect                 | `effect` ~4.1.7                                              | `effect` ~4.2.2, a peer                                                                                                                                                         |
| Effect UI              | `@effect/ui`, a snapshot from pkg.pr.new, an optional peer   | inside `effect` 4.2 (`effect/ui`): nothing to install                                                                                                                           |
| `@effect/platform-bun` | an optional peer, for the bins                               | a dependency of `effect-diagram-cli`, the command's own package (its bin imports it first); the library has none                                                                |
| PNG                    | `@resvg/resvg-js` (native), an optional peer                 | `@resvg/resvg-wasm` (WASM), an optional peer                                                                                                                                    |
| Fonts                  | `geist`, an optional peer                                    | Geist built in (a subset, "Geist ED", embedded in the SVG and PNG); `effect-diagram/fonts/geist` is the face                                                                    |
| Lint                   | `effect-oxlint`, an optional peer, for `effect-diagram/lint` | gone (see "The lint plugin")                                                                                                                                                    |
| TypeScript             | not stated (built with TypeScript 7.1 beta)                  | TypeScript 7 only: the declarations are checked with TypeScript 7 alone, in a project that installs the packed package (bundler and nodenext resolution, `skipLibCheck: false`) |
| Runtimes               | the bins on Bun                                              | the library on Bun and Node (the tests run under Node, the yardstick measures both); the command, the package `effect-diagram-cli` (bin `effect-diagram`), runs on Bun          |

## Mermaid text

Every Mermaid text 0.1.0-beta.0 read in its corpus reads now, by the corpus law (`testing.corpus`): each of the 522
inputs in `bench/fixtures/corpus.json` (Mermaid's own documentation examples, all 33 types) reads, is a model its
type accepts, writes back as Mermaid with no error, reads back as the same model, and draws. Each type's test in
`bun run ready` holds it:

| type          | inputs     | type          | inputs   | type        | inputs   |
| ------------- | ---------- | ------------- | -------- | ----------- | -------- |
| agentflow     | 12 of 12   | info          | 2 of 2   | requirement | 9 of 9   |
| architecture  | 6 of 6     | ishikawa      | 1 of 1   | sankey      | 8 of 8   |
| block         | 30 of 30   | journey       | 1 of 1   | sequence    | 38 of 38 |
| c4            | 6 of 6     | kanban        | 3 of 3   | state       | 22 of 22 |
| class         | 38 of 38   | mindmap       | 13 of 13 | swimlane    | 13 of 13 |
| cynefin       | 3 of 3     | packet        | 4 of 4   | timeline    | 14 of 14 |
| er            | 25 of 25   | pie           | 2 of 2   | treemap     | 8 of 8   |
| eventmodeling | 12 of 12   | quadrantChart | 3 of 3   | treeView    | 13 of 13 |
| flowchart     | 114 of 114 | radar         | 3 of 3   | usecase     | 24 of 24 |
| gantt         | 11 of 11   | railroad      | 14 of 14 | venn        | 8 of 8   |
| gitGraph      | 35 of 35   |               |          | wardley     | 19 of 19 |
|               |            |               |          | xychart     | 8 of 8   |

What a text asks for that a type does not draw is said, not dropped: `lossy` (kept out, at severity info, such as
animation, icons, a curve style) or `unsupported` (read, but not done, such as a link a drawing may not open).
Text that does not read is `syntax`, at its line. Where 0.1.0-beta.0 gave a code of its own (`pie-syntax`,
`gitgraph-merge`), the table under "Problem codes" gives the code now.

In code, `Mermaid.read(codecs)(text)` reads any of the types whose codecs you pass (each type's
`effect-diagram/types/<type>/mermaid`), and `Mermaid.write(codec)(model)` writes one back.

## Model JSON

A model is now a plain value of its type's Schema: the type's export is the Schema itself (`Pie`, `Flowchart`, ...)
with its drawing, forms, engines, catalog and guide attached, and its encoded form is the JSON. Parts are the
top-level collections (`nodes`, `edges`, `slices`, `tasks`), each part with a key; a field that names another part is a
reference the checks follow. The shapes differ from 0.1.0-beta.0's: its `layout`, `steps`, bands, hubs, kinds and `look`
fields left the models (layout is rules beside the model, see `effect-diagram/Layout`). Each type's Schema, with an
example and its problem codes:

```sh
bunx effect-diagram guide --type pie           # the type names: bunx effect-diagram types
```

In code, `Diagram.toJsonSchema(Pie)`, and the type's guide is `Pie.guide`. A JSON file the bin reads is
`{ "type": "pie", "model": { ... } }`, or the bare model with `--type pie`.

### Moving stored models

Write each stored model as Mermaid with 0.1.0-beta.0, then read the Mermaid with the rewrite: Mermaid is the form
both versions read and write, and the corpus law above is what holds the two to the same meaning.

1. With 0.1.0-beta.0 installed (its `effect-diagram/types` and `effect-diagram/mermaid` entries):

   ```ts
   import { Schema } from "effect"
   import { Mermaid } from "effect-diagram/mermaid"
   import { Pie } from "effect-diagram/types"

   const toMermaid = Schema.encodeSync(Mermaid.codec(Mermaid.Pie, Pie.Model))
   const text = toMermaid(Schema.decodeUnknownSync(Pie.Model)(stored)) // stored: the JSON you kept
   ```

   Each type has its grammar (`Mermaid.Flowchart`, `Mermaid.GitGraph`, ...) and its model (`Flowchart.Model`, ...).

2. With the rewrite, read the text and take the new JSON:

   ```sh
   bunx effect-diagram check pets.mmd --reply json | jq '{type, model: .diagram}' > pets.json
   bunx effect-diagram check pets.json            # reads it back: "pie, 2 slices: no problems"
   ```

   In code: `Mermaid.read([mermaid])(text)` with the type's codec (`import { mermaid } from
   "effect-diagram/types/pie/mermaid"`), then `Schema.encodeSync(Pie)(model)` for the JSON.

`check` exits 1 on an error, so a folder of converted files can be checked in a loop.

## Imports

0.1.0-beta.0 had 22 entries; the rewrite has an entry per module, and four per type (`effect-diagram/types/<type>`,
and its `/model`, `/draw` and `/mermaid`). Import modules by path (`effect-diagram/Diagram`); the root
`effect-diagram` re-exports 31 of them as namespaces for convenience.

| 0.1.0-beta.0                                                                         | now                                                                                                                                                                           |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `effect-diagram`                                                                     | the modules by path; the barrel's 23 namespaces are mapped below                                                                                                              |
| `effect-diagram/types`                                                               | `effect-diagram/types/<type>`: the type (its Schema), with `/model`, `/draw` and `/mermaid`; `effect-diagram/Types`: all 33 by folder (`Types.all`)                           |
| `effect-diagram/mermaid`                                                             | `effect-diagram/Mermaid` (`read`, `write`, `make`) and each type's `effect-diagram/types/<type>/mermaid` codec                                                                |
| `effect-diagram/formats`                                                             | `effect-diagram/Data`: JSON, JSON5, JSONC, YAML and TOML models, CSV rows, the line form                                                                                      |
| `effect-diagram/drag`                                                                | `effect-diagram/Drag` (see "Drags")                                                                                                                                           |
| `effect-diagram/board`                                                               | `effect-diagram/Board`, a headless session (see "Boards")                                                                                                                     |
| `effect-diagram/browser`                                                             | `effect-diagram/ui` (the views mount the gestures) and `Text.layerCanvas` (measuring in a page)                                                                               |
| `effect-diagram/layered`                                                             | built in: `Layout.layered`, one of `Layout`'s engines                                                                                                                         |
| `effect-diagram/score`, `/score/review`, `/score/act`, `/score/seek`, `/score/scene` | `effect-diagram/Transition`: transitions between two scenes; `effect-diagram/Motion`: seekable timelines; the score's acts, cues, cameras and seek left                       |
| `effect-diagram/testing`                                                             | `effect-diagram/testing` (laws, `fixedText`, `arbitrary`, `geometry`, `TestSession`), `effect-diagram/testing/agent` (`TestAgent`), `effect-diagram/ui/testing` (`TestBoard`) |
| `effect-diagram/ui`                                                                  | `effect-diagram/ui` (`DiagramView`, `Responsive`, `Figure`) and `effect-diagram/BoardView` (`make`, `plugins`) on `effect/ui`                                                 |
| `effect-diagram/png`, `/png/service`                                                 | `effect-diagram/Png` (`Png.write`, the `Rasterizer` service, `Png.layerWasm`) and `effect-diagram/FontFiles` (faces read from files)                                          |
| `effect-diagram/cli`                                                                 | `effect-diagram/Cli` (the command, derived from the verbs)                                                                                                                    |
| `effect-diagram/cli/mcp`                                                             | `effect-diagram/Agent` (the verbs; `Agent.mcpStdio`, `Agent.mcpHttp`)                                                                                                         |
| `effect-diagram/examples`                                                            | none in the package: each type's `guide.example` (`guide --type`), and the docs app's pages                                                                                   |
| `effect-diagram/lint`                                                                | gone (see "The lint plugin")                                                                                                                                                  |
| `effect-diagram/board.css`                                                           | none: `Svg.toCss(palette, scheme)` writes a look's palette as custom properties, and the views carry their own styles                                                         |
| bin `effect-diagram`                                                                 | bin `effect-diagram`                                                                                                                                                          |
| bin `effect-diagram-mcp`                                                             | `effect-diagram mcp`                                                                                                                                                          |

The 0.1.0-beta.0 barrel's namespaces:

| `effect-diagram` namespace | now                                                                                                                                                               |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Algorithm`                | `effect-diagram/Layout` (`Layout.Engines`; the engines `layered`, `tree`, `grid`, `radial`, `stress`, `rail`, `manual`)                                           |
| `Channel`                  | `effect-diagram/Look` (what a rule sets: `Look.Rule`) and `Look.affects` (layout, redraw, paint or none; colours redraw, as types read them, and only defs paint) |
| `Diff`                     | `effect-diagram/Agent` `diff` (by key: words, a patch, a picture) and `effect-diagram/Patch`                                                                      |
| `Drawer`                   | `effect-diagram/Diagram` (`Diagram.draw`, `Diagram.responsive`, `Diagram.atWidths`)                                                                               |
| `Figure`                   | `effect-diagram/Diagram` (a type is its Schema with members) and `effect-diagram/ui` `Figure`                                                                     |
| `Font`                     | `effect-diagram/Text` (`TextMetrics`, `Fonts`, `layerBuiltin`, `layerTables`, `layerCanvas`) and `effect-diagram/FontFiles`                                       |
| `Form`                     | `effect-diagram/Fit` (each type's forms, widest first, ending in a rail)                                                                                          |
| `Format`                   | `effect-diagram/Data` and `effect-diagram/Mermaid`                                                                                                                |
| `Guide`                    | each type's `guide` and `Agent.guide`                                                                                                                             |
| `Limits`                   | the `too-large` problem, from `Kernel.Budget` and the readers' `maxSource` and `maxParts`                                                                         |
| `Look`                     | `effect-diagram/Look` (palette, metrics and rules; `standard`, `print`, `contrast`, `mermaid`) and `effect-diagram/Layout` (rules beside the model)               |
| `Mark`                     | `effect-diagram/Scene` (marks with ids, roles and part keys)                                                                                                      |
| `Motion`                   | `effect-diagram/Motion`                                                                                                                                           |
| `Paint`                    | `effect-diagram/Svg` (`Svg.write`, `Svg.toCss`) and the look's palette                                                                                            |
| `Panel`                    | none: a look's settings are its Schema (`Look.OverrideSchema`)                                                                                                    |
| `Part`                     | `effect-diagram/Part` (collections and references on the Schema)                                                                                                  |
| `Picture`                  | `effect-diagram/Scene`                                                                                                                                            |
| `Problem`                  | `effect-diagram/Problem` (one flat record: code, severity, pointer, message, a fix as a patch)                                                                    |
| `Rule`                     | `effect-diagram/Layout` (layout rules) and `Look.Rule` (paint rules)                                                                                              |
| `Selector`                 | a rule's selection (`type`, `collection`, `role`, `ids`, `class`, `where`), in `Look`                                                                             |
| `Svg`                      | `effect-diagram/Svg`                                                                                                                                              |
| `Type`                     | `effect-diagram/Diagram` (`Diagram.make(Model, options)`)                                                                                                         |
| `View`                     | `effect-diagram/ui` (`DiagramView`, `Responsive`) and `Svg.responsive`                                                                                            |

The 33 types moved from `effect-diagram/types`' namespaces (`Flowchart.Model`, `Flowchart.make`, `Flowchart.check`,
`Flowchart.type`) to an entry each: `import { Flowchart } from "effect-diagram/types/flowchart"` is the Schema,
`Diagram.check(Flowchart)` and `Diagram.draw(Flowchart)` replace the namespace's functions, and the type names are
`Diagram`'s (`gitGraph`, `quadrantChart`, `treeView`, the rest in lower case, as `effect-diagram types` lists them).

### From 0.1.0-beta.2: curves, springs, blends and transitions are morph's

Motion's blending moved to `@effect-diagram/morph` (`effect-diagram/Curve`, `/Spring`, `/Morph`, `/Transition`), with
no aliases left behind:

| 0.1.0-beta.2                                        | now                                                                                       |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `Motion.between(from, to, options)`                 | `Transition.between(from, to, options)`; its `easing` option is `curve`                   |
| `Motion.Transition`, `Motion.TransitionOptions`     | `Transition.Transition` (`durationMs`, `duration`, `at`, `sample`), `TransitionOptions`   |
| `Motion.isTransition`, `Motion.reducedTransition`   | `Transition.isTransition`, `Transition.reduced`                                           |
| `Motion.curve(c)`, `Motion.Curve`                   | `Curve.fromSpec(c).sample(x, durationMs)`, `Curve.CurveSpec`                              |
| `Motion.spring`, `Motion.isSpring`, `Motion.Spring` | `Spring.channel`, `Spring.step`, `Spring.retarget`, `Spring.isSettled`                    |
| `Motion.lerp`, `Motion.mixMarks`                    | `Morph.between(a, b, t)` and `Morph.blend(states, weights)`; a number's lerp is one's own |

What an actor reads of where it acts is `effect-diagram/Page`, no longer `effect-diagram/Stage`: `Page.Page`,
`PageError`, `Board.page` and `Board.PageOptions`, and a film's `page` (it was `stage`).

## Command line

The command is its own package, `effect-diagram-cli`, whose bin is `effect-diagram`: `bunx effect-diagram <verb>`
once it is installed, `bunx -p effect-diagram-cli effect-diagram <verb>` when it isn't. Its commands are the agent's
verbs, so the command line and the MCP server answer the same questions with the same JSON. A diagram file is JSON, Mermaid or the line form; YAML, TOML and JSON5 are read in code
(`effect-diagram/Data`).

| 0.1.0-beta.0                             | now                                                                                                                                                                 |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `check <files or folders...>`            | `check <diagram>`: one file; problems, the salvaged diagram (`--reply lines`, `json` or `none`) and a summary; exits 1 on an error                                  |
| `check --strict`                         | none: `check` fails on an error only                                                                                                                                |
| `check --room`, `--format`               | none                                                                                                                                                                |
| `fix <file>`                             | `check <diagram> --fix`                                                                                                                                             |
| `types`                                  | `types`; `types --skill <dir>` writes the Agent Skill                                                                                                               |
| `draw <file>`                            | `draw <diagram>`, which writes the PNG beside the diagram (`a.mmd` to `a.png`) and prints its path as `wrote`                                                       |
| `draw -o x.png`, `-o x.svg`, `-o x.json` | `draw --png x.png`, `draw --svg x.svg`, `draw --as parts` (each part's pointer, role, label and box) or `--as scene`; with neither, the PNG goes beside the diagram |
| `draw --theme light\|dark`               | `draw --scheme light\|dark`                                                                                                                                         |
| `draw --theme auto\|none`                | none in the bin: `Svg.write(scene, { scheme: "auto" })` follows the OS, `"attribute"` a `data-theme` on an ancestor                                                 |
| `draw --room <w>[x<h>]`, `--width`       | `draw --width <w>`: the room the drawing re-forms to fit                                                                                                            |
| `draw --height`, `--scale`, `--around`   | none (`Png.write`'s `scale` in code)                                                                                                                                |
| `draw --step`, `--walk`, `--pin`         | none: steps left the models                                                                                                                                         |
| `look <file>`                            | `draw <diagram> --png <file>` (a PNG is `draw`'s default `--as`)                                                                                                    |
| `marks <file>`                           | `draw <diagram> --as parts`, or `--as scene` for every mark                                                                                                         |
| `sheet <file> --room <w>...`             | `draw <diagram> --widths '[390,768,1440]' --png <file>`: up to six widths side by side                                                                              |
| `sheet --forms`                          | none: each width shows the form it takes                                                                                                                            |
| `diff <before> <after>`                  | `diff <before> <after>`, by key: words and the patch (the default, `--as words`), `--as patch`, or `--as png` with `--png <file>`                                   |
| `choices <file> <part>`                  | `moves <diagram> --part <pointer or id>`: each state with its patch                                                                                                 |
| `choices --pick <n>`                     | `edit <diagram> --ops '<the move's patch>' --write`                                                                                                                 |
| `describe <file>`                        | `draw <diagram> --as words`; every `draw` answer carries `words`                                                                                                    |
| `schema <type>`                          | `guide --type <type>`: the JSON Schema, an example and the codes                                                                                                    |
| `--font role=path[@weight]`              | none: the bin draws in Geist; `effect-diagram/FontFiles` reads other faces in code                                                                                  |
| `--type`                                 | `--type`, for a JSON model that names none                                                                                                                          |
| (new)                                    | `guide --need <words>`, `edit` (JSON Patch or line-form lines), `mcp`, `render`, `film`, `doctor`, `--config`, `--watch`, `--devtools[=url]`, `--otlp[=url]`        |
| `effect-diagram-mcp`                     | `effect-diagram mcp`: guide, check, draw and edit, and `--verbs` for diff and moves                                                                                 |

## Problem codes

0.1.0-beta.0 gave each type its own codes, 324 of them, counted from its source. The rewrite has 36 built-in codes
that every type shares (`effect-diagram/Problem`'s `codes`, and `guide --type`) and a few of a type's own, written
`<type>/<name>`. The table maps each old code by meaning; a code with none says what happens instead. A script
wrote it from the two trees while both were kept side by side (`bench/codes.ts`, retired with the rest of the
0.1.0-beta.0 tooling), so the table is as that script left it: every code in its "now" column is one of today's 36
or one a type declares, and the built-in codes added since it ran (36 now, 31 then) map from no old code.

<!-- codes:begin (written by bench/codes.ts, since retired; kept as written) -->

324 codes in 0.1.0-beta.0: 228 have a code now (of the 36 built-in codes and the 50 types' own), 96 have none, and the note says what happens instead.

| 0.1.0-beta.0                    | made in                                         | now                                 | note                                                                                                                                                           |
| ------------------------------- | ----------------------------------------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `align-few`                     | Architecture                                    | none                                | `align` reads as an `Align` layout rule; a rule of one part says nothing                                                                                       |
| `align-twice`                   | Architecture                                    | none                                | `align` reads as an `Align` layout rule; a part named twice in it says nothing                                                                                 |
| `align-unknown`                 | Architecture                                    | none                                | `align` reads as an `Align` layout rule; a rule naming no part says nothing                                                                                    |
| `animation-without-id`          | Usecase                                         | `lossy`                             | animation is not drawn                                                                                                                                         |
| `annotation-twice`              | Wardley                                         | `duplicate-id`                      |                                                                                                                                                                |
| `apart`                         | check/ModelCheck                                | none                                | a graph in pieces is laid out as it is                                                                                                                         |
| `backward-span`                 | check/ModelCheck                                | none                                | a swimlane is a flowchart whose lanes are its groups                                                                                                           |
| `bad-columns`                   | Block                                           | `wrong-value`                       |                                                                                                                                                                |
| `bad-front-matter`              | Agentflow                                       | `syntax`                            |                                                                                                                                                                |
| `bad-json`                      | Usecase                                         | `syntax`                            |                                                                                                                                                                |
| `bad-row`                       | C4                                              | `wrong-value`                       |                                                                                                                                                                |
| `bad-span`                      | Block                                           | `wrong-value`                       |                                                                                                                                                                |
| `beat-too-soon`                 | score/act/Time                                  | none                                | 0.1.0-beta.0's score left (acts, cues, cameras, seek); `Motion` plays the change between two states and checks no plan                                         |
| `block-branches`                | Sequence                                        | `sequence/wrong-branch`             |                                                                                                                                                                |
| `boundary-cycle`                | C4                                              | `cycle`                             |                                                                                                                                                                |
| `camera-no-read`                | score/scene/CameraTrack                         | none                                | 0.1.0-beta.0's score left (acts, cues, cameras, seek); `Motion` plays the change between two states and checks no plan                                         |
| `camera-no-subject`             | score/scene/CameraTrack                         | none                                | 0.1.0-beta.0's score left (acts, cues, cameras, seek); `Motion` plays the change between two states and checks no plan                                         |
| `choice-empty`                  | Railroad                                        | `wrong-value`                       |                                                                                                                                                                |
| `collapsed-node`                | Flowchart                                       | `lossy`                             | a collapsed group is drawn open                                                                                                                                |
| `confusion-overflow`            | Cynefin                                         | `omitted`                           |                                                                                                                                                                |
| `connector-unresolved`          | Agentflow                                       | `dangling-ref`                      |                                                                                                                                                                |
| `contact-not-drawn`             | score/act/Contact                               | none                                | 0.1.0-beta.0's score left (acts, cues, cameras, seek); `Motion` plays the change between two states and checks no plan                                         |
| `contact-off`                   | score/act/Contact                               | none                                | 0.1.0-beta.0's score left (acts, cues, cameras, seek); `Motion` plays the change between two states and checks no plan                                         |
| `created-twice`                 | Sequence                                        | `sequence/created-twice`            |                                                                                                                                                                |
| `crosses-node`                  | check/DrawingCheck                              | none                                | not checked when drawn: `testing.geometry` tests where a part is drawn, in your tests                                                                          |
| `date-invalid`                  | Gantt                                           | `gantt/date`                        |                                                                                                                                                                |
| `destroyed-by-itself`           | Sequence                                        | `sequence/destroyed-by-itself`      |                                                                                                                                                                |
| `direction-unused`              | State                                           | none                                | a direction on a state that holds none is kept, and says nothing                                                                                               |
| `domain-twice`                  | Cynefin                                         | `duplicate-id`                      |                                                                                                                                                                |
| `dotted-words`                  | check/ModelCheck                                | none                                | a label is drawn as written                                                                                                                                    |
| `drag-data`                     | drag/Data                                       | none                                | `fromData` and `toData` left (Drags, 38)                                                                                                                       |
| `duplicate-actor`               | Usecase                                         | `duplicate-id`                      |                                                                                                                                                                |
| `duplicate-attribute`           | Er                                              | `duplicate-id`                      |                                                                                                                                                                |
| `duplicate-band`                | check/ModelCheck                                | none                                | bands left the flowchart model                                                                                                                                 |
| `duplicate-boundary`            | Usecase                                         | `duplicate-id`                      |                                                                                                                                                                |
| `duplicate-class`               | Class, State                                    | `duplicate-id`                      |                                                                                                                                                                |
| `duplicate-edge-id`             | check/ModelCheck                                | `duplicate-id`                      |                                                                                                                                                                |
| `duplicate-element`             | Requirement                                     | `duplicate-id`                      |                                                                                                                                                                |
| `duplicate-entity`              | Er                                              | `duplicate-id`                      |                                                                                                                                                                |
| `duplicate-frame`               | Er                                              | `duplicate-id`                      |                                                                                                                                                                |
| `duplicate-group`               | check/ModelCheck                                | `duplicate-id`                      |                                                                                                                                                                |
| `duplicate-id`                  | check/ModelCheck, Agentflow, Block, C4          | `duplicate-id`                      |                                                                                                                                                                |
| `duplicate-kind`                | check/ModelCheck                                | none                                | node kinds left the flowchart model; a node's look is its `class`                                                                                              |
| `duplicate-lane`                | check/ModelCheck                                | `duplicate-id`                      | a swimlane is a flowchart whose lanes are its groups                                                                                                           |
| `duplicate-namespace`           | Class                                           | `duplicate-id`                      |                                                                                                                                                                |
| `duplicate-participant`         | Sequence                                        | `duplicate-id`                      |                                                                                                                                                                |
| `duplicate-relationship-id`     | Usecase                                         | `duplicate-id`                      |                                                                                                                                                                |
| `duplicate-requirement`         | Requirement                                     | `duplicate-id`                      |                                                                                                                                                                |
| `duplicate-state`               | State                                           | `duplicate-id`                      |                                                                                                                                                                |
| `duplicate-style`               | Class                                           | `duplicate-id`                      |                                                                                                                                                                |
| `duplicate-table`               | Usecase                                         | `duplicate-id`                      |                                                                                                                                                                |
| `duplicate-use-case`            | Usecase                                         | `duplicate-id`                      |                                                                                                                                                                |
| `duration-negative`             | Gantt                                           | `gantt/backwards`                   |                                                                                                                                                                |
| `edge-group-border`             | Architecture                                    | none                                | the edge is drawn between the two ends, and says nothing                                                                                                       |
| `edge-to-group`                 | Architecture                                    | none                                | an edge may end at a group (`{group}`)                                                                                                                         |
| `edge-unknown`                  | Architecture                                    | `dangling-ref`                      |                                                                                                                                                                |
| `element-is-requirement`        | Requirement                                     | none                                | ids are checked within each collection                                                                                                                         |
| `empty-composite`               | State                                           | none                                | drawn as a state that holds none                                                                                                                               |
| `empty-group`                   | check/ModelCheck                                | none                                | drawn as an empty group                                                                                                                                        |
| `empty-id`                      | Sequence                                        | `wrong-value`                       |                                                                                                                                                                |
| `empty-item`                    | Cynefin                                         | `wrong-value`                       |                                                                                                                                                                |
| `empty-label`                   | check/ModelCheck                                | none                                | a node with no label shows its id                                                                                                                              |
| `empty-route`                   | check/ModelCheck                                | none                                | routes and their steps left the flowchart model                                                                                                                |
| `end-unreadable`                | Gantt                                           | `gantt/no-end`                      |                                                                                                                                                                |
| `entity-is-frame`               | Er                                              | none                                | ids are checked within each collection                                                                                                                         |
| `eventmodeling-data`            | EventModeling                                   | `dangling-ref`                      | in a model; from Mermaid, `eventmodeling/dropped-ref`                                                                                                          |
| `eventmodeling-duplicate-frame` | EventModeling                                   | `duplicate-id`                      |                                                                                                                                                                |
| `eventmodeling-empty`           | EventModeling                                   | `missing-field`                     |                                                                                                                                                                |
| `eventmodeling-note`            | EventModeling                                   | `dangling-ref`                      | in a model; from Mermaid, `eventmodeling/dropped-ref`                                                                                                          |
| `eventmodeling-source`          | EventModeling                                   | `dangling-ref`                      | in a model; from Mermaid, `eventmodeling/dropped-ref`                                                                                                          |
| `eventmodeling-source-later`    | EventModeling                                   | none                                | no check of its own: a source that is not before its frame draws no line                                                                                       |
| `eventmodeling-specification`   | EventModeling                                   | `dangling-ref`                      | in a model; from Mermaid, `eventmodeling/dropped-ref`                                                                                                          |
| `eventmodeling-syntax`          | EventModeling                                   | `syntax`                            |                                                                                                                                                                |
| `excluded-always`               | Gantt                                           | `gantt/excluded-always`             |                                                                                                                                                                |
| `flow-cycle`                    | Agentflow                                       | `cycle`                             |                                                                                                                                                                |
| `forms-gap`                     | draw/Form                                       | none                                | each type's forms are its own (`Fit`); under the narrowest the drawing scrolls (`scrolls`)                                                                     |
| `frame-covers-node`             | check/DrawingCheck                              | none                                | not checked when drawn: `testing.geometry` tests where a part is drawn, in your tests                                                                          |
| `frame-off-plane`               | check/DrawingCheck                              | none                                | not checked when drawn: `testing.geometry` tests where a part is drawn, in your tests                                                                          |
| `frames-overlap`                | check/DrawingCheck                              | none                                | not checked when drawn: `testing.geometry` tests where a part is drawn, in your tests                                                                          |
| `gantt-semantic`                | Gantt                                           | `syntax`                            |                                                                                                                                                                |
| `gitgraph-branch-exists`        | GitGraph                                        | `syntax`                            | the reader refuses the text                                                                                                                                    |
| `gitgraph-checkout`             | GitGraph                                        | none                                | a checkout of a branch not made yet reads, and says nothing                                                                                                    |
| `gitgraph-cherry-pick`          | GitGraph                                        | `syntax`                            | the reader refuses the text                                                                                                                                    |
| `gitgraph-duplicate-id`         | GitGraph                                        | `gitGraph/same-id`                  |                                                                                                                                                                |
| `gitgraph-empty`                | GitGraph                                        | `missing-field`                     |                                                                                                                                                                |
| `gitgraph-merge`                | GitGraph                                        | `gitGraph/refused`                  |                                                                                                                                                                |
| `gitgraph-order`                | GitGraph                                        | `wrong-value`                       |                                                                                                                                                                |
| `gitgraph-syntax`               | GitGraph                                        | `syntax`                            |                                                                                                                                                                |
| `grid-missing-node`             | draw/Grid                                       | none                                | 0.1.0-beta.0's grid placement left; `Align` rules place parts in rows and columns                                                                              |
| `grid-twice`                    | draw/Grid                                       | none                                | 0.1.0-beta.0's grid placement left; `Align` rules place parts in rows and columns                                                                              |
| `grid-unknown-frame`            | draw/Grid                                       | none                                | 0.1.0-beta.0's grid placement left; `Align` rules place parts in rows and columns                                                                              |
| `grid-unknown-node`             | draw/Grid                                       | none                                | 0.1.0-beta.0's grid placement left; `Align` rules place parts in rows and columns                                                                              |
| `group-loop`                    | check/ModelCheck                                | `cycle`                             |                                                                                                                                                                |
| `id-twice`                      | Architecture, Gantt                             | `duplicate-id`                      |                                                                                                                                                                |
| `id-unknown`                    | Gantt                                           | `gantt/dropped-ref`                 | from Mermaid; a model's dangling `after` or `until` is `dangling-ref`                                                                                          |
| `image-not-allowed`             | Flowchart                                       | `lossy`                             | images are not drawn                                                                                                                                           |
| `in-itself`                     | Architecture                                    | `cycle`                             |                                                                                                                                                                |
| `inactive-participant`          | Sequence                                        | `sequence/inactive`                 |                                                                                                                                                                |
| `inside-itself`                 | Class, Er, State                                | `cycle`                             |                                                                                                                                                                |
| `ishikawa-empty`                | Ishikawa                                        | none                                | drawn empty                                                                                                                                                    |
| `ishikawa-syntax`               | Ishikawa                                        | `syntax`                            |                                                                                                                                                                |
| `ishikawa-text`                 | Ishikawa                                        | `wrong-value`                       |                                                                                                                                                                |
| `journey-empty`                 | Journey                                         | none                                | drawn empty                                                                                                                                                    |
| `journey-score`                 | Journey                                         | `wrong-value`                       |                                                                                                                                                                |
| `journey-score-range`           | Journey                                         | `journey/score`                     |                                                                                                                                                                |
| `journey-section-missing`       | Journey                                         | none                                | a task before any section belongs to none, and says nothing                                                                                                    |
| `journey-syntax`                | Journey                                         | `syntax`                            |                                                                                                                                                                |
| `kanban-column-width`           | Kanban                                          | `wrong-value`                       |                                                                                                                                                                |
| `kanban-empty`                  | Kanban                                          | `missing-field`                     |                                                                                                                                                                |
| `kanban-priority`               | Kanban                                          | `wrong-value`                       |                                                                                                                                                                |
| `kanban-syntax`                 | Kanban                                          | `syntax`                            |                                                                                                                                                                |
| `kanban-ticket-placeholder`     | Kanban                                          | none                                | tickets are not drawn as links; the address is kept in the model                                                                                               |
| `kanban-ticket-url`             | Kanban                                          | none                                | tickets are not drawn as links; the address is kept in the model                                                                                               |
| `label-covers-node`             | check/DrawingCheck                              | none                                | not checked when drawn: `testing.geometry` tests where a part is drawn, in your tests                                                                          |
| `labels-overlap`                | check/DrawingCheck                              | `overlap`                           |                                                                                                                                                                |
| `layered-lanes`                 | draw/Layered                                    | none                                | a swimlane is a flowchart whose lanes are its groups, which every engine draws                                                                                 |
| `left-out`                      | Block, Flowchart                                | `unsupported`                       |                                                                                                                                                                |
| `line-crosses-frame-label`      | check/DrawingCheck                              | `overlap`                           |                                                                                                                                                                |
| `link-not-allowed`              | Flowchart                                       | `unsupported`                       | a link a drawing may not open (`javascript:`) is not drawn                                                                                                     |
| `link-to-itself`                | Wardley                                         | none                                | drawn as written                                                                                                                                               |
| `link-to-nowhere`               | Wardley                                         | `dangling-ref`                      |                                                                                                                                                                |
| `low-contrast`                  | picture/Contrast                                | `low-contrast`                      |                                                                                                                                                                |
| `marker-covers-node`            | check/DrawingCheck                              | none                                | not checked when drawn: `testing.geometry` tests where a part is drawn, in your tests                                                                          |
| `meaning`                       | Agentflow, Flowchart, Grammar, State, Usecase   | `syntax`                            |                                                                                                                                                                |
| `mindmap-empty`                 | Mindmap                                         | `missing-field`                     |                                                                                                                                                                |
| `mindmap-node-empty`            | Mindmap                                         | `wrong-value`                       |                                                                                                                                                                |
| `mindmap-node-width`            | Mindmap                                         | `wrong-value`                       |                                                                                                                                                                |
| `mindmap-syntax`                | Mindmap                                         | `syntax`                            |                                                                                                                                                                |
| `missing-band`                  | check/ModelCheck                                | none                                | bands left the flowchart model                                                                                                                                 |
| `missing-boundary`              | Usecase                                         | `dangling-ref`                      |                                                                                                                                                                |
| `missing-class`                 | Class                                           | `dangling-ref`                      |                                                                                                                                                                |
| `missing-entity`                | Er                                              | `dangling-ref`                      |                                                                                                                                                                |
| `missing-frame`                 | Er                                              | `dangling-ref`                      |                                                                                                                                                                |
| `missing-group`                 | check/ModelCheck                                | `dangling-ref`                      |                                                                                                                                                                |
| `missing-lane`                  | check/ModelCheck                                | `dangling-ref`                      | a swimlane is a flowchart whose lanes are its groups                                                                                                           |
| `missing-namespace`             | Class                                           | `dangling-ref`                      |                                                                                                                                                                |
| `missing-node`                  | check/ModelCheck                                | `dangling-ref`                      |                                                                                                                                                                |
| `missing-part`                  | Usecase                                         | `dangling-ref`                      |                                                                                                                                                                |
| `missing-source`                | check/ModelCheck                                | `missing-field`                     |                                                                                                                                                                |
| `missing-state`                 | State                                           | `dangling-ref`                      |                                                                                                                                                                |
| `move-to-itself`                | Cynefin                                         | `syntax`                            | the reader refuses the text                                                                                                                                    |
| `never-starts`                  | Gantt                                           | `gantt/never-starts`                |                                                                                                                                                                |
| `no-choice`                     | cli/internal/rpc/Answers                        | none                                | `moves` gives each choice as a patch and `edit --ops` applies the one sent: no number to miss                                                                  |
| `no-diagram`                    | draw/Format                                     | `syntax`                            |                                                                                                                                                                |
| `no-lane`                       | check/ModelCheck, Swimlane                      | none                                | a swimlane is a flowchart whose lanes are its groups; a node outside every group is drawn outside the lanes                                                    |
| `no-lanes`                      | check/ModelCheck, Swimlane                      | none                                | a swimlane is a flowchart whose lanes are its groups; one with no groups is drawn as a flowchart                                                               |
| `no-mark`                       | cli/internal/rpc/Answers                        | none                                | `marks` left; `draw --as parts` lists the parts with their boxes                                                                                               |
| `no-part`                       | cli/internal/rpc/Answers                        | `dangling-ref`                      | `moves --part` naming no part                                                                                                                                  |
| `no-participants`               | Sequence                                        | `sequence/no-participants`          |                                                                                                                                                                |
| `no-pin`                        | check/ModelCheck                                | none                                | 0.1.0-beta.0's `layout` block left; layout is rules (`Pin`, `Align`, `Size`, ...) that target parts by key                                                     |
| `no-reader`                     | Format                                          | `unsupported`                       |                                                                                                                                                                |
| `no-rules`                      | Railroad                                        | none                                | drawn empty                                                                                                                                                    |
| `no-step`                       | cli/internal/rpc/Answers                        | none                                | routes and their steps left the flowchart model; `--step` left the CLI                                                                                         |
| `no-tasks`                      | Gantt                                           | `gantt/no-tasks`                    |                                                                                                                                                                |
| `no-type`                       | cli/internal/rpc/Answers                        | `unsupported`                       |                                                                                                                                                                |
| `node-twice`                    | Wardley                                         | `duplicate-id`                      |                                                                                                                                                                |
| `nonterminal-unnamed`           | Railroad                                        | `wrong-value`                       |                                                                                                                                                                |
| `not-a-number`                  | picture/Picture                                 | `wrong-value`                       | the scene's own check                                                                                                                                          |
| `not-agentflow`                 | Agentflow                                       | `syntax`                            |                                                                                                                                                                |
| `not-block`                     | Block                                           | `syntax`                            |                                                                                                                                                                |
| `not-c4`                        | C4                                              | `syntax`                            |                                                                                                                                                                |
| `not-imported`                  | cli/Commands                                    | none                                | the CLI imports no module: a look is JSON (`draw --look`)                                                                                                      |
| `not-loaded`                    | model/Problem                                   | `syntax`                            |                                                                                                                                                                |
| `not-read`                      | cli/Commands                                    | none                                | the command fails with its message; problems are for diagrams                                                                                                  |
| `not-swimlane`                  | Swimlane                                        | `syntax`                            |                                                                                                                                                                |
| `not-written`                   | cli/internal/rpc/Answers, model/Reader          | `lossy`                             |                                                                                                                                                                |
| `note-participants`             | Sequence                                        | `sequence/note-participants`        |                                                                                                                                                                |
| `off-picture`                   | picture/Picture                                 | none                                | not checked when drawn: `testing.geometry` tests where a part is drawn, in your tests                                                                          |
| `off-plane`                     | check/DrawingCheck                              | none                                | not checked when drawn: `testing.geometry` tests where a part is drawn, in your tests                                                                          |
| `orphan-node`                   | check/ModelCheck                                | none                                | a node with no lines is drawn, and says nothing                                                                                                                |
| `out-of-range`                  | Wardley                                         | `wrong-value`                       |                                                                                                                                                                |
| `over-without-par`              | Sequence                                        | `sequence/over-without-par`         |                                                                                                                                                                |
| `overlap`                       | check/DrawingCheck                              | none                                | `overlap` now means text over text or over a line; a part over a part is not checked when drawn: `testing.geometry` tests where a part is drawn, in your tests |
| `packet-empty`                  | Packet                                          | `missing-field`                     |                                                                                                                                                                |
| `packet-field-label`            | Packet                                          | none                                | a field with no label is drawn empty                                                                                                                           |
| `packet-field-width`            | Packet                                          | `wrong-value`                       |                                                                                                                                                                |
| `packet-row-width`              | Packet                                          | `wrong-value`                       |                                                                                                                                                                |
| `packet-syntax`                 | Packet                                          | `syntax`                            |                                                                                                                                                                |
| `packet-too-long`               | Packet                                          | `too-large`                         |                                                                                                                                                                |
| `page-no-layout`                | score/scene/PageTrack                           | none                                | 0.1.0-beta.0's score left (acts, cues, cameras, seek); `Motion` plays the change between two states and checks no plan                                         |
| `page-no-place`                 | score/scene/PageTrack                           | none                                | 0.1.0-beta.0's score left (acts, cues, cameras, seek); `Motion` plays the change between two states and checks no plan                                         |
| `parent-not-composite`          | State                                           | none                                | a state with states inside is composite                                                                                                                        |
| `parent-not-group`              | Architecture                                    | `dangling-ref`                      |                                                                                                                                                                |
| `parent-unknown`                | Architecture                                    | `dangling-ref`                      |                                                                                                                                                                |
| `parse`                         | formats/Data                                    | `syntax`                            |                                                                                                                                                                |
| `part-of-nowhere`               | Wardley                                         | `dangling-ref`                      |                                                                                                                                                                |
| `participant-in-two-boxes`      | Sequence                                        | `sequence/participant-in-two-boxes` |                                                                                                                                                                |
| `pie-duplicate`                 | Pie                                             | `lossy`                             | the first value of a slice named twice is kept                                                                                                                 |
| `pie-empty`                     | Pie                                             | `pie/empty`                         |                                                                                                                                                                |
| `pie-label-at`                  | Pie                                             | `wrong-value`                       |                                                                                                                                                                |
| `pie-legend`                    | Pie                                             | `wrong-value`                       |                                                                                                                                                                |
| `pie-no-slices`                 | Pie                                             | `pie/no-slices`                     |                                                                                                                                                                |
| `pie-ring`                      | Pie                                             | `wrong-value`                       |                                                                                                                                                                |
| `pie-syntax`                    | Pie                                             | `syntax`                            |                                                                                                                                                                |
| `pie-unrecognized`              | Pie                                             | `syntax`                            |                                                                                                                                                                |
| `pie-value`                     | Pie                                             | `syntax`                            | the reader refuses the text                                                                                                                                    |
| `pipeline-of-nowhere`           | Wardley                                         | `dangling-ref`                      |                                                                                                                                                                |
| `pipeline-twice`                | Wardley                                         | `duplicate-id`                      |                                                                                                                                                                |
| `quadrant-class`                | Quadrant                                        | `quadrantChart/class`               |                                                                                                                                                                |
| `quadrant-color`                | Quadrant                                        | `quadrantChart/color`               |                                                                                                                                                                |
| `quadrant-empty`                | Quadrant                                        | `quadrantChart/empty`               |                                                                                                                                                                |
| `quadrant-range`                | Quadrant                                        | `syntax`                            | the reader refuses the text                                                                                                                                    |
| `quadrant-syntax`               | Quadrant                                        | `syntax`                            |                                                                                                                                                                |
| `quadrant-unrecognized`         | Quadrant                                        | `syntax`                            |                                                                                                                                                                |
| `radar-axes`                    | Radar                                           | `radar/axes`                        |                                                                                                                                                                |
| `radar-axis-repeated`           | Radar                                           | `duplicate-id`                      |                                                                                                                                                                |
| `radar-curve-repeated`          | Radar                                           | `duplicate-id`                      |                                                                                                                                                                |
| `radar-empty`                   | Radar                                           | `radar/empty`                       |                                                                                                                                                                |
| `radar-range`                   | Radar                                           | `radar/range`                       |                                                                                                                                                                |
| `radar-syntax`                  | Radar                                           | `syntax`                            |                                                                                                                                                                |
| `radar-ticks`                   | Radar                                           | `wrong-value`                       |                                                                                                                                                                |
| `radar-unrecognized`            | Radar                                           | `syntax`                            |                                                                                                                                                                |
| `radar-value`                   | Radar                                           | `radar/range`                       | a value past the scale is drawn at its end                                                                                                                     |
| `radar-values`                  | Radar                                           | `wrong-value`                       |                                                                                                                                                                |
| `region-alone`                  | State                                           | none                                | no check of its own: a region is a state of kind `region`                                                                                                      |
| `repetition-count`              | Railroad                                        | `wrong-value`                       |                                                                                                                                                                |
| `route-crosses-node`            | check/DrawingCheck                              | none                                | routes and their steps left the flowchart model                                                                                                                |
| `route-step`                    | check/ModelCheck                                | none                                | routes and their steps left the flowchart model                                                                                                                |
| `rule-twice`                    | Railroad                                        | `duplicate-id`                      |                                                                                                                                                                |
| `rule-unnamed`                  | Railroad                                        | `wrong-value`                       |                                                                                                                                                                |
| `same-id`                       | picture/Picture                                 | `duplicate-id`                      | the scene's own check                                                                                                                                          |
| `sankey-alignment`              | Sankey                                          | `wrong-value`                       |                                                                                                                                                                |
| `sankey-color`                  | Sankey                                          | `sankey/color`                      |                                                                                                                                                                |
| `sankey-cycle`                  | Sankey                                          | `sankey/cycle`                      |                                                                                                                                                                |
| `sankey-empty`                  | Sankey                                          | `sankey/empty`                      |                                                                                                                                                                |
| `sankey-self`                   | Sankey                                          | `sankey/self`                       |                                                                                                                                                                |
| `sankey-syntax`                 | Sankey                                          | `syntax`                            |                                                                                                                                                                |
| `sankey-unrecognized`           | Sankey                                          | `syntax`                            |                                                                                                                                                                |
| `sankey-value`                  | Sankey                                          | `syntax`                            | the reader refuses the text                                                                                                                                    |
| `sankey-zero`                   | Sankey                                          | `sankey/zero`                       |                                                                                                                                                                |
| `seek-draw`                     | score/seek/Seek                                 | none                                | 0.1.0-beta.0's score left (acts, cues, cameras, seek); `Motion` plays the change between two states and checks no plan                                         |
| `seek-enter`                    | score/seek/Seek                                 | none                                | 0.1.0-beta.0's score left (acts, cues, cameras, seek); `Motion` plays the change between two states and checks no plan                                         |
| `seek-key-order`                | score/seek/Seek                                 | none                                | 0.1.0-beta.0's score left (acts, cues, cameras, seek); `Motion` plays the change between two states and checks no plan                                         |
| `seek-no-main`                  | score/seek/Seek                                 | none                                | 0.1.0-beta.0's score left (acts, cues, cameras, seek); `Motion` plays the change between two states and checks no plan                                         |
| `seek-path`                     | score/seek/Seek                                 | none                                | 0.1.0-beta.0's score left (acts, cues, cameras, seek); `Motion` plays the change between two states and checks no plan                                         |
| `seek-room`                     | score/seek/Seek                                 | none                                | 0.1.0-beta.0's score left (acts, cues, cameras, seek); `Motion` plays the change between two states and checks no plan                                         |
| `seek-spec`                     | score/seek/Seek                                 | none                                | 0.1.0-beta.0's score left (acts, cues, cameras, seek); `Motion` plays the change between two states and checks no plan                                         |
| `seek-unmet`                    | score/seek/Seek                                 | none                                | 0.1.0-beta.0's score left (acts, cues, cameras, seek); `Motion` plays the change between two states and checks no plan                                         |
| `self-edge`                     | check/ModelCheck, Agentflow, C4                 | none                                | no check of its own: a line from a part back to it is drawn                                                                                                    |
| `semantic`                      | Architecture, Wardley                           | `syntax`                            |                                                                                                                                                                |
| `sequence-empty`                | Railroad                                        | `wrong-value`                       |                                                                                                                                                                |
| `shape`                         | model/Problem                                   | `wrong-value`                       | a value its Schema refuses                                                                                                                                     |
| `shared-id`                     | Usecase                                         | none                                | ids are checked within each collection                                                                                                                         |
| `short-line`                    | check/DrawingCheck                              | none                                | not checked when drawn: `testing.geometry` tests where a part is drawn, in your tests                                                                          |
| `size-clamped`                  | Wardley                                         | `wrong-value`                       |                                                                                                                                                                |
| `stage-boundaries-some`         | Wardley                                         | none                                | no check of its own: the stages are drawn at their boundaries only when every stage gives one                                                                  |
| `stages-few`                    | Wardley                                         | none                                | no check of its own: a map's stages are drawn as given                                                                                                         |
| `style-not-allowed`             | Flowchart                                       | `unsupported`                       |                                                                                                                                                                |
| `svg-not-xml`                   | picture/SvgReader                               | none                                | reading SVG left: the library writes SVG and reads none                                                                                                        |
| `svg-root`                      | picture/SvgReader                               | none                                | reading SVG left: the library writes SVG and reads none                                                                                                        |
| `syntax`                        | mermaid/Tokenizer                               | `syntax`                            |                                                                                                                                                                |
| `target-size`                   | check/DrawingCheck, picture/Picture             | `small-target`                      |                                                                                                                                                                |
| `task-unnamed`                  | Gantt                                           | `gantt/no-name`                     |                                                                                                                                                                |
| `timeline-empty`                | Timeline                                        | none                                | drawn empty                                                                                                                                                    |
| `timeline-period-label`         | Timeline                                        | `syntax`                            | the reader refuses the text                                                                                                                                    |
| `timeline-section-missing`      | Timeline                                        | none                                | a period before any section belongs to none, and says nothing                                                                                                  |
| `timeline-syntax`               | Timeline                                        | `syntax`                            |                                                                                                                                                                |
| `today-invalid`                 | Gantt                                           | `gantt/date`                        |                                                                                                                                                                |
| `too-deep`                      | draw/Limits                                     | `too-large`                         |                                                                                                                                                                |
| `too-large`                     | draw/Limits                                     | `too-large`                         |                                                                                                                                                                |
| `too-long`                      | draw/Limits, Block, C4                          | `too-large`                         |                                                                                                                                                                |
| `too-many-edges`                | draw/Limits, Agentflow, Flowchart, Grammar      | `too-large`                         |                                                                                                                                                                |
| `too-many-marks`                | draw/Limits                                     | `too-large`                         |                                                                                                                                                                |
| `too-many-nodes`                | draw/Limits                                     | `too-large`                         |                                                                                                                                                                |
| `too-many-spaces`               | mermaid/BlockParser                             | `too-large`                         |                                                                                                                                                                |
| `too-much-work`                 | Gantt                                           | `gantt/too-much-work`               |                                                                                                                                                                |
| `too-small`                     | cli/Commands                                    | `wrong-value`                       | a request's value its Schema refuses                                                                                                                           |
| `treemap-class`                 | Treemap                                         | none                                | a class no `classDef` defines is not applied, and says nothing                                                                                                 |
| `treemap-empty`                 | Treemap                                         | none                                | drawn empty                                                                                                                                                    |
| `treemap-negative`              | Treemap                                         | `syntax`                            | the reader refuses the text                                                                                                                                    |
| `treemap-no-nodes`              | Treemap                                         | `missing-field`                     |                                                                                                                                                                |
| `treemap-repeated`              | Treemap                                         | `duplicate-id`                      |                                                                                                                                                                |
| `treemap-syntax`                | Treemap                                         | `syntax`                            |                                                                                                                                                                |
| `treemap-unrecognized`          | Treemap                                         | `syntax`                            |                                                                                                                                                                |
| `treemap-value`                 | Treemap                                         | `syntax`                            | the reader refuses the text                                                                                                                                    |
| `treeview-empty`                | TreeView                                        | none                                | drawn empty                                                                                                                                                    |
| `treeview-name`                 | TreeView                                        | `wrong-value`                       |                                                                                                                                                                |
| `treeview-syntax`               | TreeView                                        | `syntax`                            |                                                                                                                                                                |
| `trend-of-nowhere`              | Wardley                                         | `dangling-ref`                      |                                                                                                                                                                |
| `unexpected`                    | mermaid/BlockParser, mermaid/C4Parser           | `syntax`                            |                                                                                                                                                                |
| `unknown-boundary`              | C4                                              | `dangling-ref`                      |                                                                                                                                                                |
| `unknown-class`                 | Block                                           | none                                | a class nothing defines is not applied, and says nothing                                                                                                       |
| `unknown-end`                   | Agentflow, Block, C4, Requirement               | `dangling-ref`                      |                                                                                                                                                                |
| `unknown-flow`                  | Agentflow                                       | `dangling-ref`                      |                                                                                                                                                                |
| `unknown-format`                | draw/Format                                     | none                                | the CLI's `--as` takes its choices only, and refuses others before it runs                                                                                     |
| `unknown-key`                   | model/Problem                                   | `unknown-field`                     |                                                                                                                                                                |
| `unknown-kind`                  | check/ModelCheck                                | none                                | node kinds left the flowchart model; a node's look is its `class`                                                                                              |
| `unknown-lane`                  | check/ModelCheck                                | none                                | 0.1.0-beta.0's `layout` block left; layout is rules (`Pin`, `Align`, `Size`, ...) that target parts by key                                                     |
| `unknown-node`                  | check/ModelCheck                                | none                                | 0.1.0-beta.0's `layout` block left; layout is rules (`Pin`, `Align`, `Size`, ...) that target parts by key                                                     |
| `unknown-participant`           | Sequence                                        | `dangling-ref`                      |                                                                                                                                                                |
| `unknown-type`                  | cli/internal/rpc/Handlers, formats/Data, Format | `unsupported`                       | no type here is named so                                                                                                                                       |
| `unread-lane`                   | check/ModelCheck                                | none                                | a swimlane is a flowchart whose lanes are its groups                                                                                                           |
| `unreadable`                    | mermaid/BlockParser, mermaid/C4Parser           | `syntax`                            |                                                                                                                                                                |
| `unrecognized-text`             | mermaid/Tokenizer                               | `syntax`                            |                                                                                                                                                                |
| `unused-bands`                  | check/ModelCheck                                | none                                | bands left the flowchart model                                                                                                                                 |
| `unused-hub`                    | check/ModelCheck                                | none                                | hubs and tracks left the flowchart model                                                                                                                       |
| `unused-lane`                   | check/ModelCheck                                | none                                | routes and their steps left the flowchart model                                                                                                                |
| `venn-duplicate`                | Venn                                            | `duplicate-id`                      |                                                                                                                                                                |
| `venn-duplicate-text`           | Venn                                            | `duplicate-id`                      |                                                                                                                                                                |
| `venn-empty`                    | Venn                                            | `venn/empty`                        |                                                                                                                                                                |
| `venn-overlap-big`              | Venn                                            | `venn/big`                          |                                                                                                                                                                |
| `venn-overlap-sets`             | Venn                                            | `wrong-value`                       |                                                                                                                                                                |
| `venn-size`                     | Venn                                            | `venn/size`                         |                                                                                                                                                                |
| `venn-syntax`                   | Venn                                            | `syntax`                            |                                                                                                                                                                |
| `venn-text-region`              | Venn                                            | `dangling-ref`                      |                                                                                                                                                                |
| `venn-text-sets`                | Venn                                            | `dangling-ref`                      |                                                                                                                                                                |
| `venn-unknown-set`              | Venn                                            | `dangling-ref`                      |                                                                                                                                                                |
| `venn-unrecognized`             | Venn                                            | `syntax`                            |                                                                                                                                                                |
| `vert-milestone`                | Gantt                                           | `gantt/vert-milestone`              |                                                                                                                                                                |
| `which-type`                    | formats/Data                                    | `syntax`                            | for text no reader takes; a JSON model with no `type` and no `--type` gets `unknown-field` for its fields                                                      |
| `words-on-line`                 | picture/Picture                                 | `overlap`                           |                                                                                                                                                                |
| `words-on-node`                 | picture/Picture                                 | none                                | not checked when drawn: `testing.geometry` tests where a part is drawn, in your tests                                                                          |
| `words-overlap`                 | picture/Picture                                 | `overlap`                           |                                                                                                                                                                |
| `words-run-together`            | picture/Picture                                 | none                                | not checked when drawn: `testing.geometry` tests where a part is drawn, in your tests                                                                          |
| `wrong-type`                    | Grammar                                         | `syntax`                            |                                                                                                                                                                |
| `xychart-empty-series`          | XyChart                                         | `xychart/values`                    |                                                                                                                                                                |
| `xychart-labels`                | XyChart                                         | `lossy`                             |                                                                                                                                                                |
| `xychart-no-categories`         | XyChart                                         | none                                | bars or lines with no categories are numbered                                                                                                                  |
| `xychart-no-series`             | XyChart                                         | `xychart/no-series`                 |                                                                                                                                                                |
| `xychart-syntax`                | XyChart                                         | `syntax`                            |                                                                                                                                                                |
| `xychart-unrecognized`          | XyChart                                         | `syntax`                            |                                                                                                                                                                |
| `xychart-value`                 | XyChart                                         | `xychart/values`                    |                                                                                                                                                                |
| `xychart-x-range`               | XyChart                                         | `xychart/axis`                      |                                                                                                                                                                |
| `xychart-y-range`               | XyChart                                         | `xychart/axis`                      |                                                                                                                                                                |

<!-- codes:end -->

## Themes to looks

0.1.0-beta.0 coloured a drawing by a theme (`--theme light|dark|auto|none`, `Paint.css(scope, theme)`, the tones and
`series-N` classes, and `board.css`). Now a look is data passed to every draw (`Diagram.draw(T, model, { look })`):
its palette (tokens such as `accent`, `edge`, `text2`, with a light and a dark value each), its metrics (font, sizes,
spacing) and its rules (a selection and the style it sets). `Look.standard` is the default; `print`, `contrast`
and `mermaid` are the others, and `Look.merge(look, override)` changes a few tokens (the `--look` flag takes
an override as JSON). The scheme is the writer's choice, not the look's: `Svg.write(scene, { scheme })` with `light`
(the default), `dark`, `auto` (the OS) or `attribute` (a `data-theme` on an ancestor), and `Svg.toCss` gives the
palette as custom properties for a page. Contrast is a law: `testing.contrast(look)` holds a look's pairs at 4.5:1 for
text and 3:1 for lines; venn, radar and xychart report an author's colour under those as `low-contrast`.

A rule is painted the same way for every type, once, after the drawing: its fill, stroke (with its width and dash),
opacity and text colour go on every mark of the parts it picks, of the role it names (any, when it names none), and
`hidden` leaves them out. A type of your own (`Diagram.make`, `Diagram.draw(drawable)`) reads from
`Diagram.DrawAttempt.style` only what changes what it measures or places (`Look.Shaping`: text size, weight and face,
shape, icon, line ends) and `hidden`, and names in `draws` the fields it honours itself: a shaping field it draws, or
paint it derives from a rule (a wash of its fill), which the draw then leaves as drawn. A rule setting a shaping field
the type does not draw is `unhonored`. A page with no Schema finds the parts its rules pick by each list in the model
(by `id`, else `from->to`, else index), or by the `collections` its drawable declares.

A type of your own can give some of its parts a style of its own (`Drawable.styles`, by part key: a fork's filled
bar, a person's tone): it sits under the look's rules, and `Context.style` gives the two merged. In Venn diagrams,
Mermaid `styles` entries now sit under look rules too (previously `styles` took precedence over look rules). A diagram's
`collections` (how it keys its parts) is read from its catalog once, by `Diagram.make`. The graph types draw a rule's
`shape` (sectioned nodes stay boxes and report `unhonored`), and architecture draws a rule's `icon` on its services and
groups. `Look.sketch` is gone, as nothing drew it
(`{ ...Look.standard, name: "sketch" }` names a look of your own), and so is a rule's presenter `state`, as nothing
styled one; the live board still marks a part's state as `data-state`, for a page's CSS. A rule that names a state
now applies at all times (a model's own look and a tool's `look` report the field as `unknown-field`; the `--look` flag
refuses it; a request over RPC drops it), so delete it. A layout rule's id that names no part is kept as written, so a
type's own line (xychart's `plot`) takes a
nudge; a timeline or journey section's id names every run of the section; a selector picks gitgraph's implicit
lanes. Unhonoured and unmet layout rules now carry the fix that removes them where no engine switch applies (charts,
self-placed nudges, graph-kit `unmet`, and engine-level `unhonored` rules). Pie,
sankey (nodes and links), quadrant and xychart's bars take a rule's `stroke` as their colour when it sets no `fill`.

## The lint plugin

`effect-diagram/lint` (an oxlint plugin through `effect-oxlint` that checked a `Flowchart.make({...})` literal as you
typed) is gone, with its peer. A model literal is typed by its Schema (`import type { Flowchart } from
"effect-diagram/types/flowchart"`), so TypeScript flags a wrong field as you type, and the checks the plugin ran are
`Diagram.check(Flowchart)` in code and `effect-diagram check` on a file.

## PNG

PNGs go through a `Rasterizer` service: `Png.layerWasm` (resvg compiled to WASM, `@resvg/resvg-wasm`) in the bin and
the MCP server, one of your own in a page. `@resvg/resvg-wasm` is an optional peer; without it a PNG fails with
`PngError`: "PNGs need @resvg/resvg-wasm, an optional peer dependency that did not load (...): install it beside
effect-diagram, as `bun add @resvg/resvg-wasm`", and the bin's `draw` says so (`unsupported`, "no PNG: ..."), and
`draw --png` exits 1. The native `@resvg/resvg-js` is no longer the default: `Png.layerNative` draws through it, an
optional peer too, for a video's frames (`Frames`), whose filters it draws several times faster than WASM. Fonts are
embedded before rasterizing: the default face ships in the package (`fonts/geist-*.ttf`), so a PNG needs no font
installed.

## Drags

In this section and the next, "today" is 0.1.0-beta.0, and each feature is named by its number in its board and drag
features (s1 RESULTS section 6).

Today's page-written drag specs come back as one drag algebra (`effect-diagram/Drag`): `fixed`, `vary`,
`dropTarget`, `closest`, `between`, `whenFar`, `switchToStateAndFollow`, `withFloating`, `withSnapRadius`,
`withChaining`, `onDrop` and `during`, over the specs each type generates from its catalog (`DragTarget.generate`). A
state is a JSON Patch on the model with the layout rules that place it, so a drop lands as a checked edit that undo
reverses. Three of today's specs have no counterpart (items 38, 39, and 80 below); `lockPast` (item 29) stays on
`Drag.closest`.

### 29. `lockPast`: holding the shown winner near the pointer

`Drag.closest(specs, { stickiness, lockPast })` keeps `lockPast` in v2: the shown state keeps winning until another is
`stickiness` screen px nearer (`Feel.stickinessPx` by default), and wins outright while it is within `lockPast` screen
px of the pointer (`0` disables locking):

```ts
const spec = Drag.closest([g.stay, ...moves], { stickiness: 8, lockPast: 16 })
```

For a one-way transition that commits to a state and continues with a new spec from there, use
`Drag.switchToStateAndFollow(action, (next) => specFrom(next))` (and `Drag.whenFar` to switch to a background spec
once the pointer moves past a gap).

### 38. A spec as JSON (`Drag.fromData`, `Drag.toData`)

Today a spec could be written as data with no function in it (states as JSON Patches, numbers to search for as
JSON pointers, constraints as terms), and `fromData` made the spec from it.

Instead, the states are data already: each `Diagram.Choice` is `{ key, label, gesture, patch, layout }`, plain JSON
that an agent writes and reads. The spec over them holds functions (a `vary`'s state, its constraint) and is not
written down: a type's generated specs are rebuilt from its catalog for each drag (`DragTarget.generate`), and a page's
own are code (`DragTarget.make(type, { drag })`, given to a board as its `target`). An agent that wants a move applies the choice's
patch (`Board.edit`), which the page's `accept` vetoes like any change; a drag in progress is plain data in
`Board.State.drag` (the part, the state a drop lands on, its scene).

### 39. Goals met by the same least-squares solve (`goals`, `Goal.Touch`, `Goal.InView`, `Goal.Share`)

Today a page could give a drag more goals than the pointer (a part touching a target, parts in view, a part's
share of the room), which a `vary` met beside the grab in one solve, and a moment's pose was solved for goals with
no pointer.

Instead, a `vary` solves for the pointer alone, under its `constraint` (each entry at most 0); its `step` is the
keyboard's nudge. A goal that is a bound on the numbers is a constraint:

```ts
Drag.vary({
  params: [x, y],
  state: ([x, y]) => moveTo(x, y),
  constraint: ([x, y]) => [x - right, left - x, y - bottom, top - y]
})
```

A goal that reads the drawing (touching, in view, a share of the room) is a layout rule the drawing honours
(`Near`, `Gap`, `Size`, `Pin`), which the state's patch adds with its `layout`. A pose between two states for
motion is `Morph.between`, and a moment that holds a pose is a step of `Motion.build`.

### 80. `Drag.trace` and `Drag.tree`

Today `trace` gave a step with what each part of the spec found (the gaps a `closest` weighed, a `between`'s
weights, a `whenFar`'s side), and `tree` the spec as a tree of nodes, for the views of a running drag.

Instead, a running drag is read from its previews: `Drag.Session.previews` streams each `Drag.Preview` (the state a
drop lands on as `choice`, its scene, the pointer, how many states are drawn of all the spec reaches, whether the drag
has settled),
and `Drag.reach(spec)` lists every state a spec reaches, in order. `Testing.dragFeel` checks the feel laws over a
type's drags with no browser, and `Testing.TestSession` drives a board's drags frame by frame for a test.

## Boards

### 2. A page's own board kind (`Board.Allow` with `name`, `pressable` and `update`)

Today a page could add a kind of its own beside `Board.pin`, `Board.steps` and `Board.zoom`: the presses and keys
it answered went to its `update` first, and the board passed the rest to the next kind.

Instead, the board is a headless session the page drives (`effect-diagram/Board`): it sends inputs with
`Board.input`, edits with `Board.edit` and `Board.restyle`, and reads `Board.state` and the `Board.events` stream
(`Edited`, `Restyled`, `Refused`, `Drawn`, `Hovered`). A page that answers some presses itself does so in its own
handler before or instead of `Board.input`, and its veto of any change is `Board.Options.accept`. The type's drags,
and the page's over them (`DragTarget.make(type, { drag })`, the board's `target`), are the only drags a board runs.

### 71. Ways at forks on the rail (`PickedWay`, the board's `ways`)

Today a board narrow enough for the reader's form drew one way at each fork, and the reader picked another by a
press, Enter or Space on its mark. The board kept the ways picked (`ways`, each fork's way) through hovers, pins and
measures, let the pin go when the way picked left the pinned part off, and let the ways go on a new step. They were
the board's own, so a page that allowed no pin had them too.

Instead, the rail (`engines/rail.ts`, step 7) draws every branch, indented under its stop, so every way shows at once
and there is no fork to pick at. A page that follows one way draws a model with that way alone, or names the way's
parts with the board's `select` (read back as `Board.State`'s `selection`). Left out by the lead's call (2026-12-02),
since the rail has no forks.
