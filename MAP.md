# How effect-diagram is laid out

effect-diagram draws the diagrams Mermaid draws, each kind from a model of its own, in any JavaScript runtime,
and lets a reader drag their parts. It is six packages: the core, three presenters, a PNG writer and a command
line. `README.md` says how to use the core and which package to install for what. This file says what each
package and each folder of the core does, which may import which, and the rules the code keeps. `HISTORY.md` says
when each was decided and the measure that settled it.

## Packages

| Package | Folder | What it is | What it imports |
| --- | --- | --- | --- |
| `effect-diagram` | `packages/effect-diagram` | the core: the models and their types, Mermaid and the data formats, the layouts, the board as data, the drag, the score and a test's helpers | Effect |
| `effect-diagram/ui` | `packages/effect-diagram-ui` | the Effect UI presenter: `Board`, `Still`, `Plane`, `Marks` and `Copy` as components | the core, Effect UI |
| `effect-diagram/png` | `packages/effect-diagram-png` | an SVG drawn as a PNG through resvg, and a host's font read from its files | the core, and resvg, an optional peer it loads at the first PNG |
| `effect-diagram/cli` | `packages/effect-diagram-cli` | the `effect-diagram` command and the `effect-diagram-mcp` server, both answering one contract | the core, the PNG writer, Effect's Bun platform |

The core imports none of the other three: its manifest names none of them, and its lint refuses the frameworks and
the platform they wrap. Each presenter imports the core alone, through its entries such as `effect-diagram/board`,
and the presenter imports neither of the others. Of the four, only the cli imports the PNG writer, and only the cli's source runs
on Bun's platform. Past the core's lint, these rest on each package's manifest.

The presenter holds views and their wiring alone. What a press, a key, a pointer and a frame do is the core's
`Board.update`, and what a board draws is the core's `Board.elements`, so the presenter writes those elements as
Effect UI's and carries out what the core asks. `effect-diagram/ui`'s presenters test holds it to that, with no
browser code and no plain logic of its own but the tables and guards Effect UI asks of a binding, and its board to
the boxes the SVG string draws.

Each package's tests take it by its entries' names, as an app does. A split package's byte budget is a row of the
core's `bench/budgets.json`, measured from a fixture in the split package's own `bench/fixtures`. Beside the four,
`tools/diagram-eval` is the drill: cases, a grader and a paid runner that ask a model to write diagrams through
the cli's tools.

## Folders of the core

The folders of the core's `src` stand in an order, and an import goes down it. `.oxlintrc.imports.json` holds the
order, and `bun run lint` fails an import that goes up it, and two modules that import each other.

| Folders | What is in them | Packages they import |
| --- | --- | --- |
| `model`, `text`, `picture`, `layout`, `scene`, `check`, `draw`, and `index.ts`, the root entry | the core: the model, the words, the drawing, the layouts and the checks | Effect |
| `internal/kit` | what the types draw with: words set and fitted to their room (`Text`), a picture's frame and title (`Frame`), a chart's checks, scales, coordinates, axes, marks and legend, words placed in a slice or a box (`Place`), a chart type from its stages (`Chart`), and the one form that fits itself to its room (`Fit`) | Effect |
| `types` | each type of diagram | Effect |
| `formats`, `drag` | the data formats, and the dragging | Effect |
| `score`, `internal/score` | a diagram in time: a score, its cues and the timeline they resolve to (`Score`, `Cue`), played as a Stream (`Player`) and written from a model (`Derived`); at `./score/review`, a score told cue by cue; at `./score/act`, the kit a character is made from; at `./score/seek`, motion chosen as a drag is; at `./score/scene`, tracks on one stage | Effect |
| `mermaid` | the readers of Mermaid's text | Effect |
| `board`, `browser`, `internal/browser` | the board's entry, `effect-diagram/board`, which gives the core's `draw/Board.ts`, a diagram on a page and what a reader does to it, as data; and what a board does in a browser whichever framework draws it, its room and cards measured, its keys, pointer, zoom and pan heard as the core's events, and its copy as a PNG, given at `effect-diagram/browser`, with `board.css`, published as `effect-diagram/board.css` | Effect |
| `testing` | what a test checks a diagram with, which the package's own tests import from `effect-diagram/testing`: a font of fixed widths, checks on a picture's boxes, random states for a law, and a press counted in drawings | Effect |

A folder imports from its own row and the rows above it, with three exceptions. The readers import nothing of the
score. The board's folders import the core alone, since the board itself is the core's `draw/Board.ts`. And
`testing` imports neither the readers nor the board's folders, and nothing in `src` imports it.

Outside `src/internal/` are the modules an entry point gives, and the modules they re-export. Every other module is
under `src/internal/`, in a folder named for the one it is part of: a placed graph's scene is
`src/internal/scene/Scene.ts`, and the types' layout options are `src/internal/types/Layout.ts`. It keeps its
folder's place in the order and its rule. `internal/browser` is the board's and `internal/kit` the types', and they
are the only folders with no other half.

The tests take the package as an app does, by its entries' names, so a module under `src/internal/` is tested
through the API that uses it. `test/entries.test.ts` fails a test that loads a module inside `src` by any path, and
lets a test read one as text. `bench`, `examples` and `scripts` may import by path.

The core's folders stand in an order of their own, and each imports its own and the ones before it:

1. `model`: what a diagram, a picture and a problem are, as data, with a point, a box and a curve.
2. `text`: words measured and laid out with no DOM, in `Measure` and `Label`, the font a host draws in, read from
   Effect's Context as `Font.Current`, and a diagram said in words, in `Describe`.
3. `picture`: a picture's marks worked with: node outlines, line ends, blends (`Motion`), contact sheets, the one
   description of each mark every presenter builds from (`Paint`), what a reader lit (`Paint.lit`), the SVG string
   and a walk through a diagram's steps as one animated SVG (`Svg`), an SVG file read back as a picture
   (`SvgReader`), the box of a picture a still or a board shows (`View`), colours worked out with no browser
   (`Colour`), and `Sanitize`, which keeps a source's styles and addresses to what a page allows.
4. `layout`: where a graph's boxes, lines, frames and route go: the flow, which a diagram without a layout gets,
   the columns, pinned and along layouts, what they share (`Layout`), the rail a phone reads, and the layered
   engine, `internal/layout/layered`. That engine follows Pele 1.13.0's layered layout and its compoundLayout, MIT,
   with Pele's licence in `test/corpus/LICENSE-pele`.
5. `scene`: a placed graph as one picture of marks, and what changed between two (`Diff`).
6. `check`: what is wrong with a graph and with its drawing, each problem with its fix.
7. `draw`: the algorithms as values and the rule for which one draws (`Algorithm`), each graph algorithm a module
   of its own (`internal/draw/graph`), the layered algorithm at its own entry (`Layered`), the four functions any
   type of diagram is (`Type`), a text read and drawn through the formats a caller provides (`Format`), the limits a
   host sets (`Limits`), forms by room (`Form`), and the drawer that draws a figure with a host's choices, read from
   a context once (`Drawer`).

Beside `src`: `lint` holds the oxlint rule `effect-diagram/check-make`, `fonts` the Geist files the width table is
made from, `examples` the diagrams the tests and the bench draw, with round 2's six shared figures in
`examples/frameworks/figures.ts`, `bench` the measures below, and `scripts` the package's own tools, such as the
writers of the type and grammar tables and the stylesheet's tones, and the lint gate. A published copy ships
`examples` and `lint`, which `./examples` and `./lint` name.

## Pieces the rest stands on

1. **A scene of marks.** A drawing is a list of marks, each with an id that names it across two drawings, a role,
   and the path to the part of the model it draws (`model/Mark.ts`), and the data row it draws where it draws one.
   Every type draws into it, every presenter reads it, and `lerp` is all a tween or a drag's preview needs.
2. **Text measured before layout.** `Measure` gives a string's width with no DOM, from a table of widths made from
   a font file, a host's font's own (`Font.Current`), or the sizes the board measured, and `Label` lays out one
   label from it.
3. **A type is a model, and a reader is apart from it.** A type is four pure functions over its model: its title,
   a check, a draw and a describe (`draw/Type.ts`). A reader is a codec from some text to a model, and a Mermaid
   grammar is one as a Schema (`Mermaid.codec`). No type knows its readers, and the core imports none.
4. **A drag is data.** `Drag` takes any state and any pure draw from it to a picture, and a spec for each part a
   reader can drag that names the states the drag may reach, never a pointer position. Its step is pure. A drag
   is one of the kinds a board allows (`Drag.of(type)`), and a part held is plain data in the board's Model.
5. **A problem reaches its author where they are.** A programmer's mistake shows in the type checker through
   `make`, in the linter through `effect-diagram/check-make`, and in the build through the cli's
   `effect-diagram check`. A person typing and an agent get the problem list, each problem with its fix, and a fix
   that is one edit is one JSON Patch operation on the model.
6. **Presenters, and where Effect's platform goes.** The scene is the contract a presenter reads: every presenter
   and the SVG string build from one description of each mark (`picture/Paint.ts`). A board's state and how it
   changes are the core's (`draw/Board.ts`), given at an entry of its own, `./board`, so the root's drawing loads
   none of it. What a board does in a browser is `internal/browser`'s, and each presenter, a package of its own,
   holds its views and their wiring. The core takes nothing from Effect's platform. The platform belongs at the
   edges: `effect-diagram/png` asks for a file system to find its fonts, and `effect-diagram/cli` runs the
   command and the MCP server on Bun's.
7. **What is a pure function, and what isn't.** Everything that computes returns a value, a `Result` or an
   `Option`, never an `Effect`. What can't be pure reaches the core as data: the sizes a page measured, the
   pointer and the time as events, and files at the command line. A host's choices, such as its font, are
   References in Effect's Context, which `Drawer.make` reads once into a drawer whose draws run no Effect.
8. **Parts are named once, by the model's Schema.** Each record a reader can point at carries `Part.named` on its
   Schema, and `Part.fromSchema` reads each part's fields and joins from there, once per type (`model/Part.ts`).
   A mark falls in the instance whose path is the longest start of its `of`. One selector picks parts, not marks
   (`model/Selector.ts`), and a rule is a selector and the channels it sets (`model/Rule.ts`). What a figure adds to
   its type, its layout options, rules, guides, named selections and each part's sort, is one Schema, a look
   (`model/Look.ts`), merged by one reducer. A figure is a look and its type as one plain record
   (`draw/Figure.ts`), drawn in five stages: the parts, the rules, the layout, the look and the paint
   (`internal/draw/Stages.ts`). A model read from data decodes strictly, so a key the Schema doesn't name is a
   problem with the record's keys listed (`Problem.fromIssue`). A range a number is held to is one constant
   (`internal/types/Ranges.ts`) that the Schema checks, the type's check and its Mermaid reader say, and a drag
   slides within.

## Performance

Performance is eight measures, each with a budget and a fixed input. A budget moves only by a decision, never by
a commit that misses it, and `HISTORY.md` says the rules for moving one. `bench/budgets.json` and
`bench/ui/elements.json` hold the numbers. Bytes, the heap, HTML and
elements gate in `bun run ready`, and press targets are a check of
the scene. The times are `bun run bench`, run by hand before and after a change to layout or drag (rule 12).

| # | Measure | Budget | Measured on |
| --- | --- | --- | --- |
| 1 | Layout time | a median at most twice the plan's figure for a quiet machine, which is 2 ms at 20 nodes, 5 ms at 50 and 15 ms at 200 | the fixed random graphs |
| 2 | Worst input | every stress input under 1 second | dense, deep and wide graphs made to be slow |
| 3 | A drag | a start under 50 ms at 100 candidates, a step under 2 ms, a frame under 16 ms on a phone | `bench/drag.ts` for the start and the step. `bench/frames.ts` for the frame: a scripted drag in a real browser, the CPU slowed four times |
| 4 | Bytes a page loads | set per entry point from its measure, the static board under 20 kB | each entry point, minified, with Effect and Effect UI outside |
| 5 | Layout shift and first paint | no shift for a diagram known at build | Lighthouse on a page with a board |
| 6 | Type check and lint | a 50-node `make` adds under 100 ms to `tsc` | `tsc --extendedDiagnostics` on a fixed file |
| 7 | HTML and elements per board | set from its first measure, and under 1.3 times one form | each example rendered to a string, in bytes and elements |
| 8 | Press targets | none under 24 by 24 pixels, the least Lighthouse's `target-size` audit accepts | the marks' check and the scene's, with no browser |

### Rules that keep the budgets reachable

1. **A page loads what it does.** Entry points follow use: the core, the board, the types, Mermaid's grammars,
   the data formats, dragging, the score's parts and the layered algorithm, and each presenter and tool is a
   package of its own. The board draws what its type draws and imports no layout, so a page that lays a flow out
   in the browser loads the flowchart's type beside it.
2. **A static diagram is drawn at build.** With the font table its sizes are known, so the build makes the
   picture, and the page ships it as data with a still, whose type is a `draw` that gives it back
   (`bench/ui/fixtures/still.ts`). No layout, check, reader or Schema reaches it, and it's
   drawn the same in every room. The still still measures its cards, and such a picture takes no notice of their
   sizes.
3. **A Schema is a page's only where it decodes.** A type's Schema is its `Model`, beside its functions, and the
   package has no side effects, so a page that only draws drops it: each kind's grammar, which Mermaid's `lazy`
   loads, holds its type and no Schema (`test/bytes.test.ts`), and only the type table, the data formats and the
   tools that read every type load them.
4. **Every search has a cap.** A layout stops at a set number of rounds, so a large graph costs some quality and
   never the page.
5. **Plain loops inside, pure outside.** A hot path uses arrays and counters it owns, and returns a value. No
   caller can tell.
6. **A probe is cheaper than a drawing.** A candidate is placed, not routed, and only the winner is drawn. Target
   points are found once, at the press. A type gives its placement without paint (`Type.place`), which a board's
   drag reads at the board's room. A press on a node of the hundred-node flowchart places 185 states and draws
   none (`test/BoardDrag.test.ts`). On Nov 24 that took 36 to 39 ms on gpu (`bench/drag.ts`), where drawing 184
   took 287.
7. **One step a frame.** Pointer moves between two frames fold into the last one.
8. **A change is played a message a frame.** One Motion plan, a Schema, says what moves, and each presenter draws
   `Motion.frame` at each of the screen's frames. A drag's drop works 2 to 5 ms a frame that way. The board's
   Model holds the change playing, a drop's, a walk's step or the page's own (`Board.play`), and each `Frame` it
   asks for moves it on, so one loop plays every motion. On a board of 150 cards a frame's view and patch took
   9 to 12 ms on a Mac once each card and line found its mark in a map by id. `bench/frames.ts` is the trial for a
   drag.
9. **Coordinates are rounded**, to a tenth of a pixel, so a scene and an SVG string stay short.
10. **One copy of each card, until the board knows its room.** Before it has measured, a board draws its type's
    drawing with no room, one form with each card once, which is what a prerendered page ships (measure 7). Once
    it knows its room it draws the form for that room, and a copy of each card out of sight at its box's width,
    which it measures so its type draws the box at least that tall.
11. **A target's size is a problem in the drawing.** The marks' check reports a pressable mark under the least
    size, or two too close, as an error. The drawing's check (`src/internal/check/DrawingCheck.ts`) reports a box
    or a flow's label the diagram sizes under it as a warning, at the field that mends it, so `Format.render`
    still draws it. The command line's `check` fails on the error, and on the warning with `--strict`.
12. **No gate rests on one timed run.** Bytes, elements, target sizes and shift don't move with the machine, so
    they gate alone. A time or a score gates on a median.

### What else is watched

- **Time to run a module.** Each Schema is built when its module loads. Rule 3 removes it from pages.
- **Memory in a drag.** The candidates' scenes are held until the release, then let go. The bench's heap measure
  draws a thousand times and checks the heap comes back.
- **The test suite.** Each property test draws a hundred random diagrams, so a faster layout shortens them too.

## Decisions

`HISTORY.md` gives each with what it weighed and when.

1. **Pele's code is ported, not depended on.** Each ported file, a Mermaid reader or the layered engine, keeps
   Pele's copyright notice, and the licence is in `test/corpus/LICENSE-pele`. A port stands only where a reader
   written here couldn't be shorter and lighter, as the state type's is. Since Nov 28 no package depends on Pele,
   not even as the tests' oracle.
2. **Parity goes to all 33 of Mermaid's types.**
3. **The flow is the default graph algorithm, and layered is a second one.** Layered is held to the same checks,
   at its own entry point, `effect-diagram/layered`, so a page that draws flows loads none of it.
   `bench/compare-layered.md` weighs the two on checks, crossings and time over the corpus. The user's eye on
   kace's own flows is the fourth test, which no bench gives.
4. **`lane/diagram` landed first**, on main as 7ff775fe on Nov 10.
5. **Dragging came before flowchart depth**, as its own lane.
6. **A repo and an npm package of its own**, which the user asked for on Dec 1: one package, `effect-diagram`, with
   the presenter, the PNG writer and the command line as its subpaths. Until it's published, these packages are its
   source.
7. **Effect's platform goes at the edges only.** The core stays synchronous functions over data, which is what
   lets it run anywhere and inside a page's update.
8. **Effect UI is the one presenter**, since Dec 1. The board is data in the core with no framework in it, so a
   presenter for another framework would be a package that writes `Board.elements` and carries out what
   `Board.update` asks, with every rule still the core's.
