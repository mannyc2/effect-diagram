# Changelog

Every package under `packages/` and the command under `apps/cli` is released together, at one version
([RELEASING.md](RELEASING.md)). This file is each release in short. The whole of it, with the code before and after,
is in [docs/MIGRATING.md](docs/MIGRATING.md).

## Next — unreleased

### Added

- **A style runs last.** A look may hold a finish (`Look.finish`): what each surface becomes by what it is made of, and
  lines, words, the sheet and the frame, as plain data. A scene in that look carries it, and what writes the scene lays it
  on (`Scene.finished`), so one drawing goes in any style with nothing laid out again, and dragging, morphing, hit tests
  and motion work on marks no style has touched. Words take the first of a finish's colours that reads on what is behind
  them, in light and in dark, or a plate ([docs/styles.md](docs/styles.md)).
- A mark says what it is made of and how it is lit (`made`), and words what they stand on (`on`). Every diagram type says
  what its surfaces are, by its colour's name or, where that is not what the thing is, by `made`: a chart's first series
  is its first category, though the look draws it in `accent`, and a timeline's period is of its section's. A colour a rule
  gives a thing says more than either.
- A style keeps a border that says something: one in a category's colour, in `accent` or `danger`, a heavy one, or one an
  author picked. A row of `line.of` may give a dash and a width beside its colour.
- `effect-diagram/Shape`, unstable: a truck or a counter drawn once and used anywhere. It names its points, so another
  shape with the same points takes its place by a service. `Testing.shapeSound` holds one to its size, its points and its
  names.
- A motion that draws a thing draws the line round it, where its finish has one, and fades the rest in under it.
- `Scene.lint` says a colour that a finish names and nothing has, and a material that a finish has no row for, of a mark or
  of what words are said to stand on (`wrong-value`, a warning), with the name nearest it.
- A look's motion says two things more, for a film to read: the curve of going from one place to another
  (`motion.travel`), and how many pictures a second it is drawn at (`motion.cadence`).

### Faster

- Reading and drawing take a fifth less time than in 4.0.0, writing a tenth, and a layout makes half the garbage: about
  what 3.0.0 took. Every drawing is the same.

### Fixed

- A `---` round a text's front matter may end in a line or paragraph separator (U+2028, U+2029), as in any other space:
  the text was refused.

## 4.0.0 — 2026-12-30

A smaller library: the same diagrams, looks, films and boards from less code. What went, and what to write instead, is
in [docs/MIGRATING.md, "4.0: a smaller library"](docs/MIGRATING.md#40-a-smaller-library).

### Breaking

- **Effect 4.2.2 is the lowest version:** the peer range is `~4.2.2`. A film's kept layers are written with Effect's own
  checksum, in half the time.
- **A type's text is written once and read both ways:** `Grammar.of(Schema)` with `line`, `text` and the pieces beside
  them, in place of `Grammar.make`, `Grammar.Pattern` and `Grammar.Values`. The writer reads its own text back and says
  what the text does not keep (`lossy`), and what Mermaid would refuse is an error. In 17 types it lays the text out
  otherwise, so a file written again differs in most of its lines the first time.
- **A type and its model go by one name:** `import { Kanban } from "effect-diagram/types/kanban"` gives the diagram type
  and the type of its model, `Board.Board<Kanban>`. `Model_` is gone, and each part's type has its Schema's name
  ([docs/MIGRATING.md, "Names"](docs/MIGRATING.md#names)).
- **An option asks for what is used, and a type for what is needed:** a board's `Binding` is a function of the model, where
  it was a record whose other four fields did nothing, and `Png.write` asks for a `Png.Rasterizer` in its type, as
  `Frames.stream` does, where a program without one compiled and always failed.
- **Every type but the graph types is drawn on one sheet** (`kit/Sheet`), and a graph type is a table of what its
  collections draw (`kit/Table`). `kit/Order` and most of `kit/Chart` and `kit/Draw` are gone. Some drawings change by a
  few px.
- **A mark's id is its part, `#`, and what it is of the part**, in every type: `tasks/1#bar`, `slices/a#rim`.
- **A text is drawn as wide as it was measured, spaces and all.** An SVG writes several spaces in a row, or one at a
  line's end, as no-break spaces, which a text copied from it keeps. A label that wraps keeps them as typed, and one cut
  to its number of lines fills its last line first. A `Text.Measure` written by hand is also told how lines fill, and is
  given a list where a label has spans; a `Text.Table` may leave `kern` out
  ([docs/MIGRATING.md, "Text and pens"](docs/MIGRATING.md#text-and-pens)).
- **A pin is held by every engine,** a line between a part and its own group is drawn, and a rule that is not kept is
  always said.
- **A law that does not hold fails** with a `LawError`: `yield* Testing.laws(Type)` is the whole test. In 3.0 it gave
  results to read, as `ScriptTesting.laws` and `DragTesting.feel` still do.
- **A transition is a blend of its two drawings,** by the code `Morph.blend` runs, so a drag, a timeline's `Show` and a
  board's change move alike. The first and the last frame are as they were; some of what is between looks different
  ([docs/MIGRATING.md, "Transitions and blends"](docs/MIGRATING.md#transitions-and-blends)). A fading copy is `id~1`, not
  `id~from`, and a frame's palette has no `name~from` tokens.
- **A board's view sends one message, `Said`.** A press, a move, a key, a wheel or a pinch goes from the page straight
  to the board, so Effect UI's log and a replay of it no longer hold them. `Board.makeRecorded` keeps what a board was
  told and showed.
- **A layout solver is handed the graph an engine gets, and answers as an engine does.** `Solver.Request` is a
  `Layout.Graph` with a `kind` and its `spacing`, and `Solver.Placed` is `Layout.Placed`, in place of `LayoutRequest`,
  `LayoutNode`, `LayoutEdge`, `LayoutRule`, `PortSpec`, `PlacedNode` and `PlacedEdge`. `effect-diagram/Solver` is
  `@effect-diagram/layout/Solver` now. A draw still tells the author of each rule that the solver does not say it
  honours, and no longer of one that the solver honours where only the built-in engine of that name does not. An answer
  with no place for a part, or with a place, a size or a line that is not whole, fails the draw by that part's name, and
  one that lacks a list (`{ error: "busy" }`) by that list's, so a plan goes on to its next solver. Drawings under ELK
  change.
- **A drag's target and a script's actor are entries of their own**, `effect-diagram/DragTarget` (`make`, `generate`,
  `moves`, `valueSpec`) and `effect-diagram/Actor` (`make`, `thesis`), in place of the six names they had on `Diagram`.
  A page that only draws loads no drag, motion or morph. `Diagram.Generated` has a new member, `valueSpec`, which one
  made whole by hand needs.
- `Svg.elements(scene)` is the drawing as a tree of SVG elements, in place of `Svg.describeMark`, `writeNode` and eight
  names beside them.
- The command's failures are one, `CliFailure { code, message, cause }`, in place of `Cli.ConfigFileError`,
  `Cli.RenderError` and their twelve reasons.
- **A timeline has one language, its steps.** A clip is a step made by a constructor, and `Motion.Spec` is
  `{ steps: [...] }`, in place of `{ clips: [{ clip, position }] }`. `easing` is `curve`, a position's tags are a step's
  `start`'s, and `Along`'s `mark` is `targets`. Two steps that write one property of one mark at once replace each
  other, and the timeline says so, unless told to add up; one after the other they add up, as before.
  `Motion.SpecSchema` refuses a key no step has, so that a name of 3.0 left in a stored spec is refused, not left out.
- `Fit.runWith`, `Assets.ResolveImage`, `Observe.BreadcrumbRecord`, `Observe`'s `PoolSample` and `Drag.between`'s
  `outside` are gone. A recording made by 3.0 that holds a breadcrumb or a `PoolSample` cannot be read.
- **A range of `Diagram.responsive` is the drawing itself:** `range.scene`, where it was `range.drawn.scene`. The options
  of `responsive` and `Diagram.atWidths` take no `width`.
- **A plugin of a board's view names the adapter it reads:** `BoardPlugin<Board.ViewAdapter<Flowchart>>`, where it was
  `BoardPlugin<Model_>`. One that reads no model has no type argument, nor do the six in `BoardView.plugins`.

### Added & Changed

#### Models, text and checks

- `Patch.fromLines` turns edits in the line form into a patch: `ship "Ship"` puts a part in, `-ship` takes one away. Only
  an agent could apply such an edit.
- `Data.partialJson` reads a JSON object while it streams in, and says how much of it is still open.
- `Diagram.prefixes` draws a text still being written as far as its last whole line, in a list too. It waited for the
  text's end.
- Mermaid text is drawn while a model writes it, as JSON and the line form are.
- Mermaid text may have a `%%` comment at a line's end wherever Mermaid takes one, and at the end of every type's first
  line. It was refused in eleven types, such as pie, class, git graph and C4. A `;` may end a line in most types.
- Mermaid text of a flowchart may stand on one line, `graph TD; a --> b; b --> c`, and a directive (`%%{init: ...}%%`)
  after a line's words. Both were refused.
- **An alt text names only parts that have a name.** One with an empty label was an empty word in the list, as in
  `: ; B`, in agent flow, architecture, C4, class, ER, event model, flowchart, git graph, Ishikawa, journey, mind map,
  requirement, state, swimlane, use case and xy chart.
- A value that its field refuses is told what the field takes: `Expected a number from 0`, where it said
  `Expected a valid value`.
- A graph type's line to a part that is not there is reported with that part's id, and a block diagram's at the end of
  the edge (`/edges/a->x/to`), as in the other graph types.
- `DiagramError.problems` says what went wrong as problems, whatever the reason: a passed limit is one `too-large`.
  `Problem.invalid` makes the failure for a list of problems.
- Reading a text takes about as long as in 3.0. Writing one takes about three times as long, under a millisecond for
  each sample.
- `Part.references`: every reference a document holds, with where it stands.

#### Layout and drawing

- `EngineMeta.moves`: a layout engine that a type of your own lists says how its parts are moved by hand, `"free"`,
  `"ranks"` or `"sequence"`. Parts could be put anywhere only under an engine named `manual`.
- **The words of a label can each be set their own way.** `Text.Run`'s `text` takes a list of spans, each with what it
  changes of the label's font, its colour and room beside it. A line is as tall as the tallest of its words, over their
  baseline and under it, a blend mixes each one's colour, and the lint reads each one's colour and size. A font's
  `fallback` names the families that draw what it has no glyph for, in the measure and in the SVG, and `FontFiles.layer`
  takes a file for each weight and slant of a family. `wrap: "fill"` breaks a paragraph as a browser does,
  `wrap: "none"` breaks no line and cuts each that is too wide, and `keep` says what is never cut.
- `Geometry.parsePath` reads every command of SVG path data: `S`, `Q`, `T` and `A` too, which were read as straight lines
  through their numbers. So a look's own shapes and line ends may use them.
- **The `problems` a layout engine gives** with its places are among the drawing's, also when it places one group
  alone. A draw left them out.

#### Boards and drags

- **A drag over state of your own goes on a page in one line:** `BoardView.make(stage)`. It is a board's view, so it
  takes the mouse, touch, the wheel and the keys, says each step to a screen reader, and has the same plugins. A plugin
  that reads no model needs no type argument
  ([docs/MIGRATING.md, "Boards and drags"](docs/MIGRATING.md#boards-and-drags)).
- **`GraphView.tied(type)(model)(part)`** is what stays lit when a reader picks a part: what it names in the model and
  what names it, as a box's lines and the boxes they lead to, its group, its notes; and of a group, all that is in it. A
  board dims the rest by it, and a page with its own picks can.
- **A drawing whose parts a reader presses, and none of the library on the page.** `partsOf(scene)` makes plain JSON of a
  drawing, and `PartsView` draws it with each part a button, the one pressed pinned and the rest faint
  ([the guide](apps/docs/guides/boards.ts)).
- An arrow key with a part in hand moves it on from the last place asked for, so keys pressed faster than the board
  draws are not lost.
- `Drag.mainMarks` gives each mark as `Scene.placed` does: its groups' opacity is in its own, and no `group` is left.
- A `Figure` asks the window of its own element for a `ResizeObserver`, not the global object. A browser has one; a test
  that stubs it does so on `document.defaultView`.

#### Films and transitions

- A keyframe of a stored spec (`Motion.SpecSchema`, an agent's `animate`) takes the whole pose, as code does: an
  `origin`, so that a limb turns about its joint, a `skew`, and a `scale` across and down. It took `x`, `y`, `rotate`
  and one `scale`.
- A film's board (`Board.cast`) is a board like the one it was made from, on a clock the film steps.
- A timeline's steps can do what its clips could, and a spec all that data can say: flashes, circles, spotlights, labels,
  every position, curves, staggers in an order, and selections of marks (by id, role, class and collection). A
  `Parallel` or a `Sequence` with a `name` has a window in `Motion.windows` and a `Started` event of its own.
- A cue can say which use of a repeated word it means: `m.onCue({ line: "intro", word: "order", nth: 2 }, clip)`, and the
  same in `Script.onWord` and a film's JSON; `nth` counts a word's uses whatever their case. `Motion.withNarration` takes
  the `line` a word is in. A word said more than once with nothing to say which is a problem that lists each use; the clip
  is on the first, as before.
- **An animation that replaces another goes on from where that one has the mark,** as in CSS: `Motion.seq([to(90),
  to(120)])` turns from 90 to 120. It jumped back to how the mark is drawn and turned from there. A first keyframe at 0
  still says where it starts.
- **`Motion.along` sends a group or a part as one thing,** its middle on the path. By a group's name it moved nothing, and
  by a part's key nothing or one mark of it, and said nothing of it. Marks named one by one each go there, as before. A
  path can go through a group by name too, and through what a posed group holds where it is drawn.
- `Color.mixOklab` blends colours already read. A frame that keeps its texts' contrast takes about a quarter as long on
  a drawing of 300 marks. A transition takes a little longer to make, and its less-motion form about three times as long:
  1 ms for such a drawing.
- `Transition.reduced` fades a text whose face changed also where its box did not. It showed the new one at once.

#### Agents, the command and pictures

- `Agent.read`, `Agent.mcpVerbs`, and the types `Agent.Read`, `Agent.VerbOf` and `Agent.Request`.
- `Png.layerNative` reads each font given to it once for a PNG, not twice, and not at all when it is given the same
  arrays again. So a font's bytes must not be changed in place once a rasterizer has them: it draws with the first ones.

#### Tests, laws and recordings

- `effect-diagram/testing/text`: the text measures alone (`fixedText`, `TestTextMetrics`), for a test that needs no more
  of `effect-diagram/testing`.
- `ui/testing`'s fingers (`touchDown`, `touchMove`, `touchUp`) play with no DOM, as its mouse does. After `scrollPage`,
  `wheel` and `scroll` turn at the view's point they are given, where they were off by as much as the page had scrolled.
- Text logs are in Effect's own formats, with the trace's ids after the line.
- `Observe.taking` and `Observe.told` tell an observer of work, the first in plain code, the second around an Effect.
  `Observe.nowOf`, `Observe.linkOf` and the type `Observe.Said` go with them.
- In a recording, the `ms` of a drawing and of a live line planned anew is by the fiber's clock, also where the
  recorder has a clock of its own (`now`).
- `Observe.cache` makes an `effect/Cache` that tells an observer its hits and misses, by a name and a key you choose.
  The layout solvers' cache and the pictures' use it. A picture's hit is now told once its lookup ends, as a solver's
  was; it was told as the lookup began.
- Developed and tested on Effect 4.2.2.
- The feel laws `blend` and `jitter` let a mark that a blend cross-fades (another dash, head, effect, gradient, clip or
  picture) fade as fast as that takes, as they let a text whose words change.

#### For code of your own

- `kit/Sectioned`, `kit/Tree`'s `engines` and `spec`, `Layout.rounded`, `Svg.elements`, `Morph.poses`.
- **`effect-diagram/Pen`** is the pen the kits draw with, for a drawing that is no diagram type: boxes with a radius for
  each corner, circles, paths, words, pictures, gradients, and groups that move, fade and are cut together.
  `Scene.repaint` gives its scene a look's colours by name, and `Pen.make(names)` keeps apart what two pens name in one
  scene. It has no look to take an arrowhead from, so a head is a path of its own. Beside it are `Geometry.arc`,
  `Geometry.boxOutline`, `Scene.fontsOf`, `Scene.overLeading` and `Scene.piecesAt`.
- `Geometry.contains` (whether a box holds a point or a box), `Geometry.farthest` (the farthest number that still holds,
  by halving), `kit/Draw`'s `misnamed` and the `leaves` of a `kit/Graph` spec.
- **What one part gives, the next takes.** A range of `Diagram.responsive` is a drawing with the width it starts from,
  and goes straight into `Svg.responsive`, `Responsive` and `Figure`. `Mermaid.read` keeps its model's type, and gives
  the diagram that draws it.
  `FontFiles.layer` measures words in the fonts it draws them in, and `FontFiles.layerBytes` takes fonts that are no file.
- **A type says its words once.** Every drawing carries its model's title and its words, so a type of your own no longer
  writes them into each scene, and a drawing that had none gets the general ones
  ([docs/MIGRATING.md, "Drawing a type of your own"](docs/MIGRATING.md#drawing-a-type-of-your-own)).
- `Scene` says what a mark is: `isRect` and the other guards, `matchMark`, `placed`, `numbersOf`, `drawnBy`, `alike`,
  `inkOf`, `fillOf`, `leading`.
- `Layout` says what a rule is and where it was written: `isPin` and the other guards, `namesOf`, `renamed`, `asked`,
  `pointerOf` and `refused`.

### Fixed

#### Models, text and checks

- A `"` or a `{` in a Mermaid title, description or other text without quotes no longer swallows the lines after it,
  and a label may end in a backslash (`a["C:\"]`).
- A graph's label with several emphasised words (`*n* and *m*`), or with two underscores (`__bold__`), is drawn without
  the marks. A run of underscores, a blank to fill in, stays.
- A block diagram reads `a --> b --> c` as two lines, where it was one from `a` to `c` with the words `> b`. An
  entity's field keeps a key written in small letters (`int id uk`), and a git graph refuses a merge of a branch that
  starts after it.
- A Mermaid title that starts with a colon (`title :-) smile`) keeps it. What a journey leaves out after a task's actors
  is named without a stray colon.
- A number in the CSV of a Sankey, an XY chart or a radar loses its commas only where they part thousands. `1,5` was read
  as 15, and a cell of nothing but commas as 0; both are refused now, and so is `1,00,000`.
- A diagram whose `model` a model writes before its `type` is drawn while it is written, by its own type and not by a
  part's.
- **`Diagram.draw(type, model)` with a model typed `any`,** as `JSON.parse` gives it, was taken for the call that waits
  for its diagram, and gave a function by its type. So were `check`, `problems`, `salvage`, `drawTotal`, `drawUnknown`
  and `Board.make`.
- **A layout rule says which of its names is no part here,** with the nearest there is (a `dangling-ref` warning), and
  is kept for the others. Where it is not kept for them, that is said beside it, with its fix.
- **A field gone wrong no longer takes its part out of the drawing.** A node whose `shape` is none was left out, and
  every line that names it, so a flowchart of such nodes was drawn empty. The field is left out alone, and the part only
  where the field must be there. Nor does a message go that ends an activation nobody began: a type's own fix is taken
  where it only takes something away. A thousand such nodes also took 17 s to check, and take 0.1 s.
- **What the checker says is short, and soon said.** The problem of a name that is no part listed every id of the model:
  a thousand such names were 10 MB of problems, and a minute's work where the ids are file paths. It lists the twenty
  nearest, in under a second. A `shape` that is none is told with eight of the 54 there are, as `expected` holds
  them all, and such a value by its first 80 letters.
- **An ER attribute with a type and no name is said not to read,** at its line, as Mermaid says it. It was left out with
  no word, and `int "the age"` was read as an attribute `age` of the type `the`.
- `Mermaid.write` never ended on a block diagram with a group that has no id.
- A draft with two groups in each other, which the checks refuse, drew nothing in the types whose groups nest. The first
  is drawn round the other.
- A field that other tools name otherwise has a fix, where one here says the same and is not set: `text` for `label`,
  `source` and `target` for `from` and `to`. A choice too: `rectangle` is `box`, and `decision` is `diamond`.
- A key that holds `undefined` is a key left out, as the types and `Diagram.draw` have it. `Diagram.check` refused it,
  and `salvage` and `drawUnknown` removed the part that had it. A key whose Schema takes `undefined` keeps it.
- A row of a table that is not as long as its header is evened out in the description a screen reader reads, as GitHub
  and Effect's own Markdown do: a short row gains empty cells, and cells past the header's last are left out. Only a
  description you write yourself can hold a table.
- A name in `layout.forms` that the type doesn't have is an `unhonored` problem that lists the names there are.
- `Scene.lint` says a colour that is neither the scene's nor CSS (`wrong-value`, a warning), with the name nearest it: a
  misspelt one was drawn black, and nothing said so. It reads fills and lines, and what gradients, patterns and effects
  are coloured with.

#### Layout and drawing

- The words of a sequence's block stay inside its band, the details of a state inside its border in the narrow form,
  and the name of a class or an entity made higher by a `Size` rule above its attributes.
- A period named twice in one timeline has two places in each timeline that shares a scale with it, so the later ones
  line up.
- A shape of a look's own with `filled: false` is only stroked. A curve that comes back to where it began, or runs past
  its ends, is drawn whole.
- **An `Align` across the flow of a layered drawing** follows the last of its parts' pins that is across the flow too. A
  pin along the flow counted, so one could move the whole line to another part's place.
- An architecture drawn with the layered engine, as a narrow one is, said "the engine could not meet a Order rule" where
  no rule was written: the order is its own, for services with no line, and nothing is said of it now. Nor does a mind
  map with the manual engine say that `Port` is not honoured: the sides of its lines are its own too.
- `Scene.Schema` refused every C4 drawing, and every drawing in a look with no dark palette.
- The layered engine put most parts beside their `Pin`, usually with no word.
- **A pin for a form is held in that form** on the graph types, where it did nothing. Two pins on one part, one for each
  axis, are both held by every engine that keeps pins.
- **Several `Size` rules on one thing are read in turn on a chart too,** as the engines read them. A chart took the last
  one alone: `width: 300`, then `height: 200`, drew it 200 px wide. A side out of bounds is said of the rule that asks
  it.
- **A line laid round a part ends on its box.** Where lanes down the page and across it left the same box, it could end
  far from it, and where several left one side, a little past the side's end.
- Of two `Gap` rules between the same two things, the larger holds on a pie as on a kanban.
- The `grid` engine never ended when a part had its group's name.
- Several spaces in a row were measured and then drawn as one, the letters stretched to fill the line: `a          b`
  came out 2.6 times as wide.
- With a font given as a file, characters that show nothing (a variation selector, a joiner, a soft hyphen) took the
  room of a missing glyph.
- A Chinese or Japanese name in a pie, a quadrant, radar, Sankey, Venn or XY chart was kept on one line, and the chart
  was laid out round it. A word of half-width katakana was cut with hyphens.
- An xychart's longest axis label was cut at the drawing's edge.
- A column of an XY chart is never drawn with a width below 0, nor the columns from right to left: a gap an author asks
  between two, or a label of the value axis, could be wider than the chart, and what was left for the columns was less
  than nothing. The chart asks for the width it needs.
- Under ELK a line in a tree, a stress layout or a grid was not drawn, a swimlane lost its lanes, a block or C4 diagram
  its places, and a group had no room for its caption.
- In `Layout.visualGraph` a label on a straight line, as the `grid`, `manual` and `stress` engines draw most, lay on the
  border of the part its line goes to. It is at the middle of the line.
- Under ELK a line's label was put in the drawing's corner, with no room for it between the parts, and ELK was not told
  how far apart lines go. A line that ends at a group, with a side asked for that end (as every line of an architecture
  diagram has), failed the whole drawing.
- Under ELK the `width` and `height` that a solve of a tree gives reach as far as its groups do. They could end short of
  one. A draw took its size from what it drew, as it does now.
- A stroke that named a gradient drew nothing. A board's view ignored a line's fixed width.
- **A label beside a clipped shape keeps its colour.** The part of a shape that its clip, or its group's, cuts away was
  still taken for the label's ground: `Scene.legible` painted white words on a white canvas, and `Scene.lint` said they
  did not read. `Scene.overlaps` reads a shape's own clip too: what it cuts away hides no line and lies under no words.
- Words in a look's own monospace font were measured in another face, and so were all words of a model whose own `look`
  names a font.
- Chinese and Japanese lines break between characters and after an ideographic space, and no longer with a hyphen in the
  middle of a sentence. The room a narrow graph makes for a label still counts a sentence as one word.
- A word of many thousand letters took time by the square of its length.
- A word too long for its line is no longer cut inside a letter with its accents, an emoji of several code points or a
  flag. Such an emoji (a family, one with a skin tone) is as wide as one, not as all it is made of, and marks over and
  under letters take no room: Hebrew's points, and vowels in Thai and Hindi.
- `Svg.responsive` and the live view never show a form larger than its size, and a font given is in the page once. A
  phone's form grew with its room, words and all, until the next form starts.
- A look's `metrics.label.wrap` counts in graphs that run down the page too, where labels wrapped at 10 em whatever it
  said: one of 10 to 14 is 10 there, a wider one five sevenths of itself, and a narrower one is taken as it is.
- Text in a monospaced face without a table is measured as monospaced, and a browser with another face changes the space
  between its letters and not their shape. Drawings with code in them change by a few pixels.
- A scene placed in another (`Scene.place`), and so each line of a film, keeps its own gradients, patterns and effects.
  Where the host had another by the same name, the guest was painted with the host's, and where a gradient had the name
  of a colour of the host's, the host's own marks were painted with it. A colour both palettes name is still the host's.

#### Boards and drags

- **A binding's patch lands whole.** A board left out an op that repeated another's kind and path. So a rule that takes a
  box's lines away with it had the box's delete refused where two of them had one key, and one that adds twelve lines
  got eight of them.
- **Every board of a page shows.** One mounted while the page was busy stayed empty, the second of two nearly always, and
  the console said that no `AtomRegistry` was provided. `Layers.browser` holds one now; a page on layers of its own adds
  `AtomRegistry.layer`.
- `Drag.withSnapRadius` snaps a part into its place in a `dropTarget`'s state too. A `vary` constraint that comes to
  `NaN` is not met, and a `Drag.custom` that picks nothing is not given its old pick back.
- A drag that goes on from a state (`Drag.withChaining`, `Drag.switchToStateAndFollow`) keeps that state's words in
  `Preview.label`, so a board says where the part would land.
- A board that syncs over an event log (`EventLog.sync`) loses no edit made while it was out of step, even where the sync
  is stopped while they are written. One that syncs again after the log refused an edit, or after it was in step with
  another document, hears the others' edits. The board is caught up as `sync` returns, also straight after an edit.
- **A field over a board keeps every key.** An `<input>`, `<textarea>`, `<select>` or `contenteditable` that a plugin
  drew, with no key handler of its own, lost Space, Enter, the arrows, `0`, `+`, `=` and `-` to the board, and Control
  or Command with a key to a plugin's `chord`. A `<button>` there keeps Space and Enter, which press it.
- **A board says why it refuses a change that goes past a limit.** Its `Refused` event had no problem to show.
- **A picked line keeps its two boxes lit, an id of its own or not.** A board read a line's ends off its name, so a line
  with an id was drawn beside two faint boxes, and a sequence's participant beside its own faint messages.
- A drag on a page leaves no words selected. A press on a part began a selection, which showed once the part was dropped.
- A drag closed before its first turn left whoever read its `previews` or waited on `awaitSettled` waiting for ever.
- Where an edit from elsewhere changed the words of the part a drag holds, the old words faded out over the new ones.
- A plugin's chord or a new size that died took the board's view down with it.
- A board kept its hover after the mouse had left it, while a third finger lay there, one put down beside a pinch.
- **A drag's modifier acts where it is written.** `Drag.onDrop`, `during`, `withFloating`, `withSnapRadius` and
  `withChaining` round one choice of a `closest`, a `custom`, a `whenFar` or a `between` also acted on the others: a
  drop could land on a value nobody chose. Round the spec of a `whenFar`, one no longer holds over its background. In a
  `between` it holds while its state is the heaviest, with a `join` while the state weighs anything.
- After a rebase that makes a new spec, `Session.spec` was still the old one.

#### Films and transitions

- Facts told to a `Script.live` together that can't happen each fail with their own reason. They all gave the last one's.
- `Motion.spotlight` dims the rest as far as `dimOpacity` says, down to nothing, and a player interrupted right after a
  scene was shown at once leaves its parts where they are.
- A word that a film's narration never says is a problem, `script/unknown-word`: the clip played at once.
- `Motion.frames` with a rate that is no rate threw. It falls back to 60 a second.
- In a timeline, a clip with a position of its own inside `Motion.all` or `Motion.stagger` was placed as if it had none,
  and what a flash, a circle or a camera's reset acts on depended on the order in which clips were written.
- Of two animations of a mark, the one that starts later wins, in whatever order they are written. One written last and
  played first erased the other.
- **A camera goes on from where the one before it is,** when that one is still on its way or has followed its target. The
  picture jumped. A camera that goes out on a curve that first goes back goes in to twice its zoom at most; the picture
  lost its camera for some frames.
- A step that selects marks (`{ role: "node" }`) finds them in the scene on screen where it starts, also when the shows
  are written in another order than they play in. It took the marks of the show written last.
- **A player cut into (`interrupt`) goes on from what is on screen,** channel by channel, where an animation follows one of
  the same mark. It jumped back to how the mark is drawn, or was added to the first where that one had started after the
  timeline did. A line half drawn is drawn on to its whole length, and a mark half hidden, then revealed, ends whole:
  both stayed as they were at the cut.
- A camera's `reset` that cuts into a player goes home to the whole scene as the frame holds it, unturned. In a `viewport`
  it went to the scene's own size in the frame's corner, and a turned view stayed turned.
- **A timeline given to a player (`append`, `interrupt`) plays as it does alone:** its narration is said from where it
  starts, and its own presets and `reveal` are found. Its words were looked for in the player's narration, and a preset
  only it knew was drawn as the default. One built a step at a time keeps its labels and its named groups, so the player
  tells them. The timeline a player starts with keeps its own presets too where `Motion.register` offers any: those
  took their place.
- `Motion.audit` tells a word no narration says where a label or a group without a name starts on it, as
  `timeline.problems` does; it told a step's and a named group's alone.
- A player at its end plays back once its rate is negative; it stayed where it was.
- A timeline sampled at `NaN` gives its first frame; it showed what steps still hold back. Turns spread by a curve that
  goes below 0 start with their group at the soonest, where they started before it.
- `Motion.passingFlash` and `Motion.circumscribe` drew nothing for a group whose marks sit in groups of its own.
- In a transition a group's transform and opacity jumped to their end on the first frame, and `pinnedPoses` was ignored,
  under less motion too.
- What leaves a picture fades where it was drawn, in front of what it covered. It went under all that stays on the first
  frame, so a card taken off an opaque ground, or out of a kanban column, was gone at once.
- Under less motion a mark that stays in its place took its group's new opacity, clip, effect or blend on the first
  frame. It cross-fades.
- `Transition.reduced` dropped the transition's `contrast`, so a text could pass through the colour of what it stands on.
- In a blend or a drag that gave a line more bends or fewer, a line whose ends changed places ran backwards, with its
  head at its start until it landed. It keeps its direction.
- In a transition, an arrow turned round between parts that stay fades out one way and in the other. Its head slid along
  it.
- `Morph.blend`, `blendInto` and `between` took `splits` and did nothing with it. A whole now turns into its pieces
  there, and they into it, as in a transition, among any number of drawings.
- In a blend, which drawing `anchor` named for the camera changed with the weights, and a mark only one drawing has took
  its colours from another's palette.
- In a film, every scene after a camera move started zoomed in again.
- A staggered `Motion.reveal` or `Motion.hide` says how long it plays: its `durationMs` left the stagger out. What is
  placed by that length moves with it: `Position.percent("self", ...)` and `Motion.stagger(clips, { lagRatio })`.
- A morph grew a hole from a point beside its middle. An open outline drawn back to its start bulged on its way to the
  same outline closed.

#### Agents, the command and pictures

- `Agent.draw` of a type whose `describe` throws gives the drawing without words, as `Diagram.draw` does. It died.
- `Agent.animate` says what is wrong with the diagram it was sent, and is not `ok` where that is an error, as `check` is
  not. It animated what could be kept of it and said nothing of the rest.
- Pictures are not fetched from four more ranges of IPv6 addresses that are not public: `100:0:0:1::/64`, `3fff::/20`,
  `5f00::/16` and `fe00::/9`.
- A rasterizer of your own that opens no sessions is given a video's fonts with every frame.
- **A model sees the picture it asked for.** Through `Agent.toolkit` and AG-UI a PNG reached it as base64 text in its
  next prompt, tens of thousands of characters. It is an image now, as over MCP, and stays one in a chat's later runs
  over AG-UI.
- **A tool says which keys of its request it does not know,** with the nearest name: they were dropped with no word. A
  request that does not read is refused with a problem at each wrong place. An agent was told that `draw`'s `look` holds
  a `palette`; it holds `light` and `dark`. `effect-diagram film` and `render` say it of a film's and a story's file.
- **A tool and the command tell a mistake made at many places once,** at the first, with the others in `related` and
  every fix in `fix`, one patch that applies whole. Fifty nodes with one shape that is none were 55,000 characters for a
  model to read, and are 2,800. An MCP server's instructions say what `related` is.
- `Assets.layerHttp` says what is wrong with the last answer it may follow, where it said only that there were too many
  redirects.
- `Png.write` failed when a fading group was drawn in two runs and one of them was off the canvas.
- **A PNG and a film have the letters of Latin and Cyrillic writing.** `ä`, `ß`, `é`, `ł`, `Ж` and `€` were left out of
  them without a word. The faces `Png.layerWasm` reads hold all 728 characters of Geist, 57 kB each where they were 18 kB.
  A letter they lack, of another script or an emoji, still needs a font of your own (`FontFiles.layer`).
- `guide` with a need matches a word's singular and plural, and a word that a type's two sentences share: "project plan
  with dates" finds `gantt`.
- A picture's request to another host carried trace headers.
- A picture's web address is asked for as it is written. Its query was written anew, which a signed address does not
  survive.
- The command takes a model that is alone in its JSON file for the type that has its keys, and says that type's faults.
  Most were taken for an `info` diagram, because a key that a type does not know is only a warning.
- `guide` with a need lists what every type is for, those that share its words first, and leaves the choice to its
  reader. It named a type, which was often the wrong one. A type's answer gives its example before its schema.
- The command's answers keep on one line what fits on one line. The data is the same.

#### Tests, laws and recordings

- `Testing.snapshot` writes a mark's own pose, and a stroke that keeps its width when zoomed. A stored snapshot with
  one gains it.
- A law run on a type whose own Schema code throws says what was thrown. It said "Result adapter can only return schema
  issues".
- `Testing.geometry` at a tolerance of 0 takes a part that only touches its box or another part as inside or apart. The
  rounding of a sum could make it "reaches 0 px outside".
- A law given both `models` and a `replay` token checks the models. One that draws nothing else checked nothing, and
  passed.
- **Laws that could pass without seeing:** `MorphLaws.contrastNeverBelowLaw` fails on a frame whose text or card has no
  colour to read, and `StoryLaws.storyInheritanceProperty` on a model whose story does not draw; both were passed over. A
  law of plain claims says "does not hold: …" and what it found, where it printed the claim alone. `layoutHonest` fails
  when no model it drew has two parts to give a rule, and `reducedCuts` when no edit it drew changed a drawing. Both are in
  `Testing.laws`, and a type with no parts, or models given (`models`), is not asked for either.
- In a recording, the `ms` of a board's change, of its event log's work and of a law's check no longer jumps when the
  machine's time is set.
- `Testing.snapshot` writes the gradient or pattern a line is drawn in. A stored snapshot with one gains its `def` line.
- A drag's link in a trace is `ed.link: "drag.pointer"`, as other links are named, in place of `drag.link: "pointer"`.

#### For code of your own

- A path with no segment draws nothing, and is reported now, `omitted` at its part. The guide to a type of your own and
  the transit line example made theirs so: their lines are drawn, through `Scene.polyline`.
- A frame drawn by `Visual.surround` is at least as wide as its label.
- A scene brought into a visual (`Visual.fromScene`) keeps its gradients, patterns and effects, and the colours it names
  itself, such as those an author gave a chart: laid beside anything else or given an id, it lost them, and what they
  filled was black. Two scenes that name different gradients or effects alike each keep their own.
- Such a scene's groups are laid with what is in them: one that is scaled, turned about a point or cut to a clip drew its
  marks elsewhere, or not at all. `Scene.translate` and `Scene.move` move the point a pose turns about, and a mark's
  clip.

## 3.0.1 — 2026-12-26

### Fixed

- **A camera that zooms in no longer crashes `Png` and `Frames`, nor cuts off what is faded, clipped, filtered or
  blended.** resvg draws each such mark or group in a layer, and keeps of it only what falls within two canvases of the
  corner of the layer around it. One past that was cut short, or crashed resvg (its WASM threw `unreachable`, its native
  module aborted the process). Layers are now written near the canvas, without what draws nothing on it. Turned near
  45°, a canvas more than twice as wide as high may still lose their edges.
- **Grain on a turned card** is as thick in a PNG or a video as on an upright one, where a card at a right angle had
  almost none; and it no longer repeats early, with a seam, on a card partly off the canvas.
- **An effect on a picture shown whole in its frame (`fit: "contain"`)** is no longer cut off, in an SVG or on a board
  either: its filter's region was worked out from the frame, where a browser takes it from the picture.
- **Every error says what went wrong in its `message`.** 19 of them had an empty one (`PngError`, `LayoutError`,
  `DiagramError`, ...), so an uncaught one printed its name and nothing else. When resvg crashes, `PngError` says so,
  and no longer `recursive use of an object detected`, which was only its clean-up failing after it.

## 3.0.0 — 2026-12-19

Full migration table: [docs/MIGRATING.md, "3.0: one Effect pipeline"](docs/MIGRATING.md#30-one-effect-pipeline).

### Breaking

- **One Effect pipeline for Stage 1:** `Drawing<M, R>` takes `(model, attempt: DrawAttempt)` and returns `Effect<Picture, LayoutError | BudgetExceeded, R>`. `Kernel.Run`, 32-round `blank()`, and double `prepareSync` passes are gone; `Kernel.cooperative`, `Kernel.BudgetExceeded`, and `Kernel.Provisional` replace resumable run handles.
- **One `Visual` and one `Layout.Engine`:** `Visual<"sync" | "async">`, `Visual.compileSync`, `Visual.prepareSync`, `Layout.EffectEngine`, and `Layout.isEffectEngine` are gone. Every layout engine's `run` returns an `Effect`, and `Visual.prepare` / `Visual.compile` wait for async solves directly (while still completing synchronously via `Effect.runSync` when nothing suspends).
- **`Observe.Current` replaces explicit `sink` options** on `CompileOptions`, `Fit.Options`, and `RunOptions`.
- **`Diagram.toVisual`, `Fit.run`, `Fit.boundaries`, and `Motion.visualSignal`** now return `Effect`.
- **`Data.csv` returns `Effect<M, DiagramError>`** directly (no sync twin), bringing `Effect.runSync` / `Effect.runSyncExit` inside `packages/*/src` to zero (enforced by `architecture/runs.test.ts`).
- **`Agent.Refs` `put` and `get` return `Effect`** backed by `effect/Cache` using the calling fiber's `Clock` (with `>=` TTL expiry).
- **`Png.layerWasmPool` runs on `effect/workers` and `effect/rpc`:** its `spawn` option and `Png.Thread` are gone. The pool needs the standard `Worker.WorkerPlatform` and `Worker.Spawner`: `Png.layerWebWorkers` gives Web Workers (Bun, Deno, browsers), and a host's own worker entry (Node's `worker_threads`) launches `Png.layerWorker`. A frame interrupted on a worker leaves the worker to finish it rather than ending it.

### Added & Changed (since 2.0.0)

- **Observability:** `@effect-diagram/doc/Observe` (`FlightRecorder`, `Trace`, `Stats`, `Current`, JSONL/OTLP/DevTools wiring) with direct `drag -> @effect-diagram/doc/Observe` capture while preserving `drag` model isolation.
- **CLI:** opt-in cross-run artifact cache (`--cache-dir`, `ED_CACHE_DIR`, `--no-cache`) over `KeyValueStore.layerFileSystem` and `PartitionedSemaphore`-bounded multi-file `draw`.
- **Performance, concurrency, and stability:** single-flight `Text.layerTables` cache, scoped `Elk` cleanup, `Layout.solveAll` structural dedupe, O(1) `PreparedScene.boxOf`, empty-patch `Patch.apply` memo, Stage-1 hoisting in `Morph`/`Motion`/`Transition` with analytical Bézier evaluation, cached Delaunay mesh and `FiberHandle`-managed render/timer with bounded mailbox in `Drag`, transactional `TxRef` reads and bounded mailbox/outbox in `Board`, stateless regex parsing in `Mermaid` and diagram types, worker-pool lifecycle fixes / cached `Assets.probe` / batched `ResolveImage` / linear `dropUnseen` in `Render`, and bounded MCP `LayerMap` sessions with run-scoped preview refs in `Agent`.
- **Tagged unions told apart through Effect (PAT-04):** the libraries, the CLI, the docs and the examples tell a tagged union's members apart through `Option`/`Result`/`Exit`, `Data.taggedEnum`'s `$is`/`$match`, a hoisted `Match.typeTags` or `Effect.catchTag`, and the `no-raw-tag-check` lint rule holds them to it. Three benchmarked hot loops keep their plain `_tag` checks, each named with its numbers in `.oxlintrc.json`. No public API changes.

## 2.0.0 — 2026-12-17

The rewrite's first release. Full notes:
[docs/MIGRATING.md, "2.0 release notes"](docs/MIGRATING.md#20-release-notes). Moving
from 0.1.0-beta.0, the release before the rewrite, is the rest of that file.

### Breaking, since 0.1.0-beta.2

Each with its replacement in [the first table of "Breaking changes"](docs/MIGRATING.md#since-010-beta2).

- `Board.make(type)(model, options)` is `Board.make(type, model, options)`, and a board's `drag` option is `target`
  (`Diagram.dragTarget(type, { drag })`).
- `Drag.generate` is `Diagram.generate`, and `Drag.Spec<M>` is `Drag.Spec<S, A>`, over any state.
- `BoardView(h, board, features)` from `effect-diagram/ui` is `BoardView.make(board, { plugins })(h)` from
  `effect-diagram/BoardView`, and the features are plugin values (`BoardView.plugins.zoomHud()`, ...).
- `effect-diagram/Stage` (what an actor reads of a page) is `effect-diagram/Page`; `effect-diagram/Stage` is now the
  drag runtime. `effect-diagram/Frame` is `effect-diagram/Viewport`.
- `Motion.between`, `Motion.curve`, `Motion.spring`, `Motion.lerp` and `Motion.mixMarks` moved to
  `effect-diagram/Transition`, `/Curve`, `/Spring` and `/Morph`, with no aliases left.
- `Figure(h, diagram, model, options)` is gone: `Figure(h, forms, options?)` takes the forms the host drew
  (`Diagram.responsive`), and runs no Effect.
- A negative or `NaN` duration given as a number throws `InvalidDuration`, where morph and motion clamped it.
- `Drag.solve` and `Drag.targetOf` fail with `Drag.Unreachable`, not motion's `Script.Unreachable`;
  `@effect-diagram/drag` no longer depends on `@effect-diagram/motion`.
- `BoardView.plugins.copy` needs ES2024's `Promise.withResolvers` (Chrome 119, Firefox 121, Safari 17.4).

### Breaking, since earlier builds of 2.0

Never in a beta, but changed after the first copies of the 2.0 docs
([the second table](docs/MIGRATING.md#since-earlier-builds-of-20)).

- `EcosystemLaws` is on `effect-diagram/testing/Ecosystem`, and `effect-diagram/testing` no longer exports it.
- The command's environment variables are `ED_OTLP_URL`, `ED_DEVTOOLS_URL`, `ED_WORKERS`, `ED_FFMPEG` and
  `ED_LOG_LEVEL` (they were `EFFECT_DIAGRAM_*`).
- `Units.millisUnsafe` checks a number as it checks a string, and throws `InvalidDuration` on a bad one.
- `PreparedVisual.boxOf` answers none for a connector, a callout and what is inside one (it gave an empty box at the
  wrong place); `Scene.boundsOf` gives what they draw.
- A one-letter name has no near name: an edge to a missing `c` beside `a` and `b` is removed by its fix, not
  retargeted to `a`. Among longer names a tie still goes to the first, so read a retarget before applying it.
- A generated value drag (a pie's slice, a sankey's link) refuses a value over 100 times what its collection came
  to at the press.
- `effect-diagram render story.json` films every entry in one frame, the widest entry's width by the tallest's
  height, each centred; its `png` and `rgba` frames are that size too.
- `DragTesting.feel`'s `rateInvariance` compares 60 Hz with 120 Hz where a 60 Hz frame ends.
- All 33 diagram types share one `describe()` builder (`kit/Draw`), normalizing diagram alt-text wording (drawn scenes
  are unchanged).

### Fixed, late in 2.0

- A board's edits made just before its scope closed never reached `Board/EventLog`. Closing the sync's scope now
  writes what is left first; it waits as long as the log's write does.
- `effect-diagram render story.json --to mp4` failed when the story's entries differed in size.
- A look's `metrics.density` was kept and never read. `compact` now draws the look's space (grid, paddings, margins)
  and a graph's default spacing at 0.75×, `airy` at 1.3×; `regular` draws as before, and a layout's own spacing as set.
- `Look.OverrideSchema` dropped an override's `types` on decode, and `--look` refused them: it keeps them now, one
  level deep, as a look's own are.
- An `Align` rule along a layered layout's flow (`x` in a left-to-right drawing) lined up its parts' middles whatever
  its `at` said, and reported nothing. `start` and `end` line up those sides now, and a rule that cannot be met is
  reported as `unmet`.
- `Scene.lint` threw on a colour named as a plain object's method (`toString`, `constructor`): a palette is read by
  its own swatches only.
- `Testing.arbitrary(Packet)` drew fields of up to 1,000,000 bits and rows of up to 4096, so most generated packets
  ran to thousands of rows and one seed of the laws took about 20 s. It now draws a field's `bits` from 1 to 512 and
  `bitsPerRow` from 1 to 128, each range's ends often (so a packet of a few thousand rows still comes up), and most
  packets are a few dozen rows. What `Packet.Model` decodes is unchanged: up to 1,000,000 bits a field, 4096 a row
  and `MAX_ROWS` (10,000) rows, with the same JSON Schema.
- A text fading in or out of a morph (`Morph.blend`, `Transition`) had its contrast guarded at its ramped opacity, so
  below about 0.3 even black missed 4.5:1 and the guard drew it black. It is guarded at the colour it will be seen at
  (its opacity over its presence), and the ramp is left as it is.
- `Motion.audit` flagged a neighbour's text that a camera zoomed onto a subject (a frame of names, zoom over 1) crops
  past the safe area. While so zoomed, and while it eases home, only the subject's text is held to the safe area;
  every text the frame shows is still checked for its size.
- Drawn from a last scene, a layered layout put a node new to it, with no line and no pin, wherever its rank's order
  fell, so a requirement added to a diagram could shift the ones before it. It goes last in its rank now.
- A `Size` rule near float64's top (`7.8e185`, `Number.MAX_VALUE`) hung a graph type's detours. A graph type sizes its
  nodes as every layout does (`Layout.sizes`): each `Size` applies in turn, any target, and a size is kept within
  0..65,536 px; the detour loops are bounded at any size besides.
- In an architecture diagram, an `Align` rule on `start` or `end` mixing a service (48 px icon) and a junction (10 px
  dot centred in a 48 px room) now reports `unmet` instead of missing by 19 px silently.
- `Scene.outline(mark, segments)` caps `segments` at `4096` so huge finite counts cannot hang subdivision.
- Line-end drag start (`Diagram.dragTarget` `heldAfter`) caches a per-list key index weakly and resolves single-op
  field edits without rescanning every edge, cutting 500-node line drag start from ~49 ms to ~2.5 ms.

### Changed, late in 2.0

- Faster, same drawings: `Scene.lint`, `Scene.Index` and overlaps on one packed index and a 1D sweep; a detour's clear
  place found by intervals, not a 4 px scan; Schemas compiled once; a visual drawn once a draw where it was drawn
  twice; graph walks on `effect/Graph`. The docs' 596 example snapshots are unchanged.
- A gantt's days off are counted by a calendar (`Time.calendar`, `Time.dayIndex`), not a day at a time, so a chart
  that ran past the work limit (`gantt/too-much-work`) before is scheduled whole; which days are off is unchanged
  (includes first, then excludes).
- `PreparedVisual.boxOf` answers for an id that a mark lists among its `parts`, as `Scene.ofPart` reads them.
- `Testing.arbitrary` connects a generated document's parts in batches, so a seed may draw other models than it did.
- `Scene.LintOptions` takes `checks` (the checks to run, every one when absent) and `inFrame` (pass over text wholly
  outside the frame); `Motion.audit` runs `small-text` and `outside-safe-area` alone, as it says it does.
- A type's documented defaults are constants beside their fields (`BITS_PER_ROW` from `effect-diagram/types/packet`,
  and nine other types' likewise), and its Mermaid front matter reads each number's range off the field's Schema
  (`kit/Model.bounds`): one range, written once. A look's types are its Schemas' own; `Look.Motion`'s `reveal` is
  `reveal?: Preset`, with no `undefined`.
- A draw's span (`effect-diagram/draw`) says the width it was asked for and the marks it drew, and each model a law
  checks is a span (`effect-diagram/law/model`). `ED_OTLP_URL` and `ED_DEVTOOLS_URL` are read in one place for the
  command, the bench and the tests; the repo's own `effect-diagram dev` (span logs, profiles, `ED_SPAN_LOG`,
  `ED_METRICS`) is not published ([docs/profiling.md](docs/profiling.md)).

### Known in 2.0

- A drop is announced with the label the part had at the press, so a pie slice's new value is not in it.
- A board that had a write refused by the log does not pull other boards' edits under a later sync.

### Added

In full under ["New in 2.0"](docs/MIGRATING.md#new-in-20).

- `effect-diagram/Layers`: the usual services in one `Effect.provide` (`headless`, `render`, `browser`, `test`).
- `effect-diagram/Visual`: graphics that are no diagram, from rows, columns, text and boxes, with refs, connectors,
  frames, and paint-only repaints (`Visual.sameLayout`, `Visual.repaint`).
- `effect-diagram/Story`, `Motion.gen` (each clip yielded with `yield*`, as in `Effect.gen`), `Motion.audit`,
  `Frames.stream` and `effect-diagram/Video`: a diagram at several moments, scripted, audited and filmed through a
  swappable `Video.Encoder` service (with optional `Video.layerFfmpeg`, `Video.layerFfmpegAt`, and
  `Video.layerFfmpegFirst` spawning `ffmpeg` via Effect's `ChildProcessSpawner`, no platform code in the library). A
  story's JSON films through `effect-diagram render story.json`, and through the agent's `animate` verb.
- `effect-diagram/Geometry` (plain 2D geometry primitives: vectors, affine maps, cubic Béziers, paths, boxes, rays, and
  markers), `effect-diagram/Order` (base-62 fractional order keys), and `Diagram.define` / `Diagram.byName`.
- `Drag.target`, `effect-diagram/Stage` and `DragTesting.feel`: a drag over any state, its runtime on a page, and 18
  laws of feel with no browser.
- Boards: `Board.batch`, `bindings`, a camera, `BoardView.make` with plugins, and `effect-diagram/Board/EventLog`.
- `effect-diagram/Solver` (with `Layout.layerBuiltins`, `Layout.route` and `effect-diagram/Elk`) and
  `Png.layerAuto`: the layout solver and the rasterizer as services a program swaps.
- `effect-diagram/AgUi`: the agent's verbs as an AG-UI handler.
- `effect-diagram/Units`, `Scene.unproject`, `Scene.CombinerDefs`, and a `Curve` itself wherever a clip or a signal
  takes a curve.
- The command line: `--watch`, `--otlp[=url]`, and pictures by address through a config's `assets` slot.
