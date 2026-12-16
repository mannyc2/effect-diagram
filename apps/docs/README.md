# The docs

`apps/docs` is the library's site: every example drawn, a page for each of the 33 types, the guides and a playground.
It is an app like any other. It imports `effect-diagram/<entry>`, never the package's internals (oxlint
holds it to that), and Effect UI renders every page.

```sh
bun run docs:build                 # apps/docs/dist, from the repository root
bun apps/docs/src/serve.ts         # dist at http://localhost:4321
bun apps/docs/src/serve.ts --watch # the same, built first and again on every save
bun run test --project docs        # every example, the guides' code, the pages
bun apps/docs/scripts/facts.ts     # the repository's own facts, again, into examples/data
```

`--watch` keeps the preview fresh (`src/watch.ts`, spec 07 §2.4). The build is a layer kept in Effect's `LayerRef`:
it is made as the preview starts and again whenever a file under `guides`, `examples`, `src`, `tours` or `scripts`
changes, in a process of its own so every module is read anew. A request reads the build through the `LayerRef`, so
it waits for a build under way and never sees a page half-written; a build that fails answers every page with what it
said, until the next change. The browser is not told: reload the page. A change to the library under `packages/` is
not watched; save a file of the docs to build again.

## Add an example

One file per example in `examples/`, named for its id. Its default export is `Example.make({ ... })`:

```ts
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson("corpus.json", Schema.Struct({ corpus: Schema.Array(Schema.Struct({ ... })) }))

export default Example.make({
  id: "pie-corpus-by-type", // the file's name; its sheet is /e/pie-corpus-by-type
  title: "Mermaid's documented examples, by type",
  types: ["pie"], // the type it draws comes first
  features: ["mermaid"], // from Example.features
  level: 1, // 1 a one-liner, 2 a real case, 3 a showpiece
  source: { from: "own", cite: "...", command: "bun apps/docs/scripts/facts.ts" },
  story: "What the reader sees, and why it matters, in a sentence or two.",
  format: "mermaid", // or "yaml", "json", "lines"
  text: "...", // exactly what is drawn, shown, downloaded and opened in the playground
  data: [data] // the files in examples/data it was written from
})
```

The metadata is a Schema value (`Example.Meta`), and the gallery, its search and the tests all read it. A field that
does not decode throws when the file loads, naming the example.

Five optional fields serve the feature examples (catalog §B):

- `look`: a look over the standard one, as `Look.OverrideSchema` reads it (the CLI's `--look`); every drawing uses it.
- `code`: `code("<id>.ts")`, a file under `examples/code` that uses what the example is about (a morph, the CLI, an
  agent's session). The sheet shows it whole, and its concern's file in `test/code` runs it (`test/code/concerns.ts`
  says which file holds which ids): add the example's check there.
- `diagram`: a type of the example's own, when its first type is `custom` (`Diagram.make` in its code file); the
  text is that type's JSON, and the sheet links the guide to making one (`/guides/own-type`).
- `also`: more drawings under the first, each with a caption: the same text drawn by another type (`diagram`, a
  type's `Diagram.network` drawing before it has one of its own), another text in the example's format (`text`,
  the model after an edit), in one scheme (`scheme`), or at one width (`width`). One at a width drawn `near`
  starts from the last scene at that width (`DrawOptions.previous`): the one drawn near before it, else the
  example's own drawing.
- `island`: an island under the drawing, by its module's name under `src/islands` (`Timing`, which times layout in
  the reader's browser): it renders from the example and starts on first use, and `src/build/sheets.ts` lists the
  names. With `drag`, it names a board with the page's own drags, in the board's place (`Guess`,
  drag-quadrant-guess's).

Data files are JSON, CSV or text (`data("bart-yellow-line.csv")`); a dataset fetched from the web is committed with
where and when it was read, and nothing is fetched again.

- **Real data only.** A specification, a public dataset, Mermaid's documentation, or this repository's own facts
  (`examples/data/*.json`, which `scripts/facts.ts` writes, each with the commit it read). Data is committed: nothing
  is fetched when the site builds or the tests run.
- **The text comes from the data.** Write it from the data in the file, and throw when the data changes shape (a
  stage with no label, a code in no group) rather than draw something stale.
- **It re-forms at 390 px** in the default look: no example scrolls. An example that means to show a problem, such as
  an overlap the library reports, names its code in `problems`. Reading, checking and drawing must then raise exactly
  those codes (errors and warnings; notes such as `form-changed` are the narrow form at work).
- **Plain words.** No eyebrow labels, no dots before labels, and no copy that describes the interface.

## The tests

`test/examples.test.ts` makes each example a test. It reads; it raises exactly its `problems`; and its scene at 390
and 1440 px matches `test/snapshots/<id>.<width>.txt`. A snapshot is `Testing.snapshot`'s text of the scene: each
colour token in light and in dark, then every mark with its geometry, words and paint, so one file per width covers
both schemes. The SVG of each scheme is written too, and must paint that scheme's canvas and hold no script.

A new example writes its two snapshots on its first run: read them as you would code. After a change that moves
drawings, `bun run test --project docs -u` writes them again, and the diff shows what moved.

`test/guides.test.ts` checks that each guide shows its files whole, runs them and checks the prose against what they
return (`test/guidePrograms.test.ts` and `test/guideGoal4.test.ts` run the larger programs, each expected value worked by
hand beside it), follows
every link a guide makes, and finds every example of a feature shown by one guide, but those
`guides/index.ts` leaves on their sheets (`sheetsOnly`). `test/pages.test.ts` renders the guides, with the examples
they show, and the type pages, decodes their documents and finds every anchor on the page.
`test/search.test.ts` covers the old gallery's search, and `test/alt.test.ts` its cards' alt text.
`test/room.test.ts` covers the room's morph on the flowchart's forms.
`test/homePage.test.ts` covers the homepage: its hero, the plate and its tabs, the room and its slider's range, the
install read from the package's README, the cards and the heading that links every example, and the `.md` twin.
`test/design.test.ts` holds the design system to its contract (below), and `test/examplesPage.test.ts` the examples'
pages: their areas, which hold every type once, their tabs, /examples with every example, the drawing an area shows
large, the types' sections, each heading linking to the type's page, their cards' links, and the `.md` twins.
The character's tests are below.

## The pages

| Route          | What it is                                                                                         |
| -------------- | -------------------------------------------------------------------------------------------------- |
| `/`            | The homepage: an example beside its Mermaid, a drawing in a room, the install, an example per area |
| `/gallery`     | The old gallery: search with `type:` `from:` `feature:` `level:` `is:`, and every planned row      |
| `/examples`    | Every example by type, under tabs to the eight areas, each a page (`/examples/<area>`)             |
| `/e/<id>`      | An example's sheet: its drawing, its exact text, its data, where it comes from, what was found     |
| `/t/<type>`    | A type: what it draws, its parts, its Mermaid, its forms at 390 and 1440, its codes                |
| `/guides`      | Every guide on a card, under its group                                                             |
| `/guides/<id>` | A guide: how to do one thing, with the examples that show it and the code they run                 |
| `/play`        | Text in, the drawing and its problems out, as you type                                             |
| `/design`      | The design system (below): internal, with no `.md` twin                                            |

Each route but /design's has a `.md` twin (`/e/<id>.md`), and `/llms.txt` lists them.

The site is being rebuilt from the design system, a page at a time: the examples, the homepage and the guides are. The
33 types fall in seven areas (`src/areas.ts`), and the custom types make an eighth. /examples shows them all, and each
area has a page of its own, under tabs that link all nine and land at the tabs (`#examples`), so changing areas keeps
the reader's place. An area's page draws one of its examples large; then, as on /examples, each type has a section: its
icon and name, which link to the type's page, what it is for, and its examples on cards. Only the examples of a type are
on these pages: the examples of a feature (themes, drag, motion, the CLI and the rest) are in the guides. A card opens
its example in the playground (`/play?example=<id>`), never its sheet; the sheets stay until the guides hold what only
they show (the boards an example with `drag` draws, the timing island, and the character's tours of seven of them), and
links that went to a sheet will go to its area's page.

The homepage (`src/homePage.ts`) puts one example of a type on a plate under the title, its drawing first and its
Mermaid one press away; then a drawing in a room the reader narrows (`Room`), which changes form at each of its edges;
the install and the first drawing, word for word as the package's README and `bench/fixtures/first-drawing.ts`
have them; and each area's featured example on a card, but the plate's area's and the custom types', under a heading
that links /examples. The examples it names are in `homePage.ts`, and the build fails if one is not an example of a
type. The old gallery has moved to `/gallery`, which no page links, with its search, its planned rows and its tour; it
is the one list that still names the examples left on their sheets.

The guides are a module each under `guides/`, in four groups (Start, Drawing, Checking, Going further), and
`guides/index.ts` lists them in order. /guides puts each on a card under its group. A guide's page
(`src/guidesPage.ts`) sets the list of every guide on the left, the guide in the middle and the list of its sections
on the right where there is room; on a phone the list of guides follows the guide. A guide shows one of the catalog's
examples by its id (a `shows` block) as its sheet draws it, in its look, with the drawings it adds (all, none, or the
first few: `also`) and the code it runs. Each example of a feature is shown by one guide, which its sheet links, but
the eight `sheetsOnly` names in `guides/index.ts`: the character's, its page edit and the live timing, which show
what only their sheets have. The build fails on an example of a feature no guide shows, or one two guides show. A
drawing taller than 1200 px shows 900 px of its height and scrolls inside its plate, so the guide goes on past it.

Guides and type pages are page documents (`src/Page.ts`): blocks with ids, which step 14's JSON Patch edits. A
drawing's marks carry `data-mark`, so `<block>#<part>` points at a part of a drawing. A guide's code block names the
file it shows (`runs`), and the tests run that file, so the code on the page is code that runs.

## The design system

The pages being redesigned (the examples, the homepage and the guides so far) are built from `src/ui`: the foundations
(`tokens.ts`: colours in both schemes, type, space, corners, shadows, motion), a ground stylesheet (`base.css`, which
styles elements and no class), and a component per module, each beside its own stylesheet (`Button.ts`, `Button.css`).
The build writes them, in that order, into `assets/ui.css`; the pages built from them load it instead of `site.css`,
which the other pages keep until they are rebuilt. They share `src/shell.ts`: the head, and the footer's sentence on
the build.

`/design` presents it, as its own documentation: the foundations, drawn with the custom properties themselves, then
a page for each component (`/design/<name>`) that draws it in every value of every variant, its examples and its
props. No link leads there, and its pages ask not to be indexed. A component that holds a page's landmarks (`Page`,
`Navbar`, `Footer`) is drawn as a page of its own in a frame (`/design/frames/`), and again at a phone's width.

A component is a view function of `h` and its props, and a `spec` made with `define` (`src/ui/Design.ts`):

```ts
export const spec = define<ButtonProps>()({
  name: "Button",
  group: "Primitives",
  summary: "An action, or a link drawn as one.",
  variants: { variant: ["primary", "quiet", "ghost"], size: ["md", "sm"] },
  data: ["icon"],
  props: { label: { type: "string", about: "What it does, in words: the label is its name." } /* and the rest */ },
  demo: (h, choice) => Button(h, { label: "Open in the playground", href: "/play", ...choice })
})
```

A variant is a prop whose values are a finite set (string literals or a boolean), and its values go in a data
attribute (`data-variant="quiet"`), never in a class. The type check refuses a spec whose `variants` leave a value
out; a finite prop that is content rather than a look (a button's icon, a card's type) is named in `data` instead.
Drawings that use a real example come from `src/ui/samples.ts`, which draws a few examples the first time a page asks.

`test/design.test.ts` holds the rest:

- Every module in `src/ui` (but `Design.ts`, `registry.ts`, `tokens.ts`, `glyphs.ts` and `samples.ts`) has a spec
  in `src/ui/registry.ts` and a stylesheet of its own. A component /design does not show cannot be added.
- A stylesheet styles only its component's classes: each selector starts with `.<name>` (the kebab case of the
  component's name) and every class in it is `<name>` or `<name>-*`. A composite never styles its children's
  classes; it gives the child a variant.
- A stylesheet writes no colour: every colour is a foundation's custom property, and any other `var()` is a
  foundation's or the component's own (`--<name>-*`).
- Every colour that carries words keeps 4.5:1, and every colour that marks a control 3:1, on every surface in both
  schemes. `canvas`, the ground under a drawing on a card or a plate, is the library's own canvas.
- Every value of every variant draws differently.
- Nothing the docs have banned is drawn: no `·` or `•` between bits of metadata, no words set in capitals.

The build checks one more thing: every class a page on `ui.css` writes is one it styles, or the library's (`ed-*`).

`Masonry` lays cards in columns with no holes. CSS does it where the browser has `display: grid-lanes`; elsewhere
`src/islands/masonry.ts` (plain DOM, loaded by a page that has one) spans each card over one-pixel rows, and the grid
puts it in the shortest column. `CardGrid` sets cards in rows instead, in their order, where the order is the
point (the guides, under their group).

`DocsLayout` sets a reading page beside its section's list (`SideNav`) and, where there is room for a third column,
the list of the page's own sections (`Toc`). `Article` sets a page document's blocks, each an `ArticleBlock` that keeps
its id; a block that holds a drawing stands apart from the text around it. `Figure`'s `most` cuts a tall drawing to a
height, and the rest scrolls inside its plate.

`Room` puts a drawing in a box the reader narrows with a slider, from a phone's width to the drawing's widest form.
`src/islands/roomWidth.ts` (plain DOM, loaded by a page that has one) sets the box's width as the slider moves. The
slider shows only while the box has room to cross one of the drawing's edges, where it takes another form, and the
box's edge is drawn only while the slider shows: with no script, or on a phone, the room is a plate like any other.

The navigation bar stays at the top of the page, so `base.css` lands a link to a part of a page (a type's
`#<type>`, a card's `#<id>`, the tabs' `#examples`) clear of it.

## What hydrates

Pages render once, on the server, and ship no script of their own: every drawing is SVG. Four things hydrate: the old
gallery's search, the playground, a type page's room slider and a board (an example with `drag`, drawn at the sheet's
960 px column). Each renders as its own root inside its place on the page (`data-island`). Its entry is bundled with the
`production` condition, so Effect UI's development code never ships.

A board hydrates at once, its state in a script beside it. The other three start on first use (`src/islands/load.ts`):
the page loads a loader of under 1 KB, and the island's code and its state (a file the place names in `data-state`) load
when a reader first focuses or presses one of its controls, or at once when the URL asks for what it shows
(`/gallery?q=...`, `/play?text=...`). Until then the page is the server's HTML, its links working; what a reader types
or slides meanwhile is kept. The room's forms are drawn at build time, so it ships no drawing code, and the playground
loads a type's reader when a text first names that type (`src/readers.ts`). Each group of entries is bundled on its own
(the boards together, each first-use island alone), so no island's chunks split the boards'.

The pages built from the design system hydrate nothing: what moves on them is plain DOM, with no Effect. On the
examples' pages only `src/islands/masonry.ts` runs, where CSS cannot place the cards; the tabs are links. A guide runs
it only where it shows an example's added drawings, and a guide's drawings are SVG in the page. The homepage
runs it too, and `src/islands/roomWidth.ts` for its room; the plate's tabs are radio buttons and CSS. The drawing an
area shows large is SVG in the page: the library's forms, which switch by the width they are given, and the drawing at
720 and 1160 px where that comes out at least a quarter wider than the form it would stand in for. A card's drawing is
an image of its SVG (`/e/<id>.svg`), loaded as it nears the screen; an image cannot use the page's fonts, so it draws
its words in the system's sans-serif. A card links the playground by the example's id, and the playground's loader
fetches the text (`src/islands/playExample.ts`) before it reads the address.

A room, a type page's or the homepage's, cuts from form to form until its slider first moves. Then it loads the morph
(`src/islands/RoomMorph.ts`, plain DOM, bundled on its own as `assets/room-morph.js`) and the page's forms (a JSON file
the build writes, each scene without its description), and from then on each change of form plays for 200 ms:
`Transition.between` the scene on screen and the form due, each frame written by `Svg.write` over the hidden forms. A reader
who asks for less motion keeps the cut, and loads none of it; so does a page whose one-liner has one form.

## The character

A page with a file under `tours/` (`gallery`, `play`, `guides-<guide>`, `t-<type>`, `e-<example>`) gets the
character: an inline script imports `/assets/character.js` after the page is idle, and the chunk fetches the page's
cast, `/c/<page>.json`, which the build writes after checking the tours against the page. A tour file is named for its
page's path, as the chunk names the cast it fetches (`src/character/castKey.ts`: `/guides/own-type` is
`guides-own-type`), and the build fails on a page whose tours are for another path. A tour file holds one to three
tours (`src/character/Script.ts`: a title, words the ask box matches, a clock, and up to 12 steps of 13 kinds) and
the edits they make (`src/character/Document.ts`: JSON Patch under `/blocks`, at most 20 operations). A step names
what it plays on by anchor: a block id, `<block>#<part>` for a part of a drawing, or `ui:search`, `ui:play`,
`ui:play-out`, `ui:dock`, `ui:undo`. The build fails on a tour that does not decode, names an anchor the page lacks,
lasts past 30 s, or makes an edit that leaves no page or adds a diagram the library rejects; each problem names the
closest anchor.

`test/character.test.ts` covers the parts, `test/tours.test.ts` plays every tour on a test layout (each step arrives
within 2 px, stills repeat byte for byte, full and reduced motion end alike), `test/frames.ts` (run by the four
`test/frames-*.test.ts`) plays every tour in happy-dom and records what each frame changes on the page,
`test/cost.test.ts` computes every frame of every tour as the painter does, and `test/imports.test.ts` keeps the app on
the package's exports, with no model SDK. What a frame costs is a time, so the release run judges it, as it judges
every time row: `bun bench/release.ts --only character` runs `scripts/frame.ts` against `character.frame` in
`bench/budgets.json`.

## Bytes

The build writes each page's files and bytes to `dist/pages.json` and prints the average. A page's bytes are its HTML,
its stylesheet (`site.css`, or `ui.css` on the pages built from the design system) and the scripts it loads (each entry
and its static imports), gzipped at level 6 and summed; fonts and thumbnails are not counted, nor an island's code and
state that load on its first use. They are measured, not gated: there are no byte budgets. The scripts no page loads up
front are the character's chunk, after idle, and the room's morph, on first use. The build bundles each on its own, the
character with its own copy of Effect and the morph with the little of the library it needs. Bundled with the pages'
entries, the character would split the chunks the islands share and add to every island page's first load, and the
morph would split the room's and put a preload map in the loader every type page loads.
