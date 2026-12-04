# The docs

`apps/docs` is the library's site: every example drawn, a page for each of the 33 types, the plain guide and a
playground. It is an app like any other. It imports `effect-diagram/<entry>`, never the package's internals (oxlint
holds it to that), and Effect UI renders every page.

```sh
bun run docs:build                 # apps/docs/dist, from the repository root
bun apps/docs/src/serve.ts         # dist at http://localhost:4321
bun run test --project docs        # every example, the guide's code, the pages
bun apps/docs/scripts/facts.ts     # the repository's own facts, again, into examples/data
```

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

- `look`: a look over the standard one, as `Look.override` reads it (the CLI's `--look`); every drawing uses it.
- `code`: `code("<id>.ts")`, a file under `examples/code` that uses what the example is about (a morph, the CLI, an
  agent's session). The sheet shows it whole, and `test/code.test.ts` runs it: add the example's check there.
- `diagram`: a type of the example's own, when its first type is `custom` (`Diagram.make` in its code file); the
  text is that type's JSON, and the sheet links the plain guide's section on making a type.
- `also`: more drawings under the first, each with a caption: the same text drawn by another type (`diagram`, a
  type's `Diagram.network` drawing before it has one of its own), another text in the example's format (`text`,
  the model after an edit), in one scheme (`scheme`), or at one width (`width`). One at a width drawn `near`
  starts from the last scene at that width (`DrawOptions.previous`): the one drawn near before it, else the
  example's own drawing.
- `island`: an island under the drawing, by its module's name under `src/islands` (`Timing`, which times layout in
  the reader's browser): it renders from the example and starts on first use, and `build.ts` lists the names. With
  `drag`, it names a board with the page's own drags, in the board's place (`Guess`, drag-quadrant-guess's).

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

`test/guide.test.ts` runs the plain guide's code and checks its prose against what the code returns.
`test/pages.test.ts` renders the guide and the type pages, decodes their documents and finds every anchor on the page.
`test/search.test.ts` covers the gallery's search, and `test/alt.test.ts` its cards' alt text.
`test/room.test.ts` covers the room's morph on the flowchart's forms.
The character's tests are below.

## The pages

| Route       | What it is                                                                                |
| ----------- | ----------------------------------------------------------------------------------------- |
| `/`         | The gallery: search with `type:` `from:` `feature:` `level:` `is:`, and every planned row |
| `/e/<id>`   | An example: its drawing, its exact text, its data, where it comes from, what was found    |
| `/t/<type>` | A type: what it draws, its parts, its Mermaid, its forms at 390 and 1440, its codes       |
| `/g/plain`  | The plain guide                                                                           |
| `/play`     | Text in, the drawing and its problems out, as you type                                    |

Each route has a `.md` twin (`/e/<id>.md`), and `/llms.txt` lists them.

Guides and type pages are page documents (`src/Page.ts`): blocks with ids, which step 14's JSON Patch edits. A
drawing's marks carry `data-mark`, so `<block>#<part>` points at a part of a drawing. A guide's code block names the
file it shows (`runs`), and the tests run that file, so the code on the page is code that runs.

## What hydrates

Pages render once, on the server, and ship no script of their own: every drawing is SVG. Four things hydrate: the
gallery's search, the playground, a type page's room slider and a board (an example with `drag`, drawn at the sheet's
960 px column). Each renders as its own root inside its place on the page (`data-island`). Its entry is bundled with
the `production` condition, so Effect UI's development code never ships.

A board hydrates at once, its state in a script beside it. The other three start on first use (`src/islands/load.ts`):
the page loads a loader of under 1 KB, and the island's code and its state (a file the place names in `data-state`)
load when a reader first focuses or presses one of its controls, or at once when the URL asks for what it shows
(`/?q=...`, `/play?text=...`). Until then the page is the server's HTML, its links working; what a reader types or
slides meanwhile is kept. The room's forms are drawn at build time, so it ships no drawing code, and the playground
loads a type's reader when a text first names that type (`src/readers.ts`). Each group of entries is bundled on its
own (the boards together, each first-use island alone), so no island's chunks split the boards'.

The room cuts from form to form until its slider first moves. Then it loads the morph (`src/islands/RoomMorph.ts`,
plain DOM, bundled on its own as `assets/room-morph.js`) and the page's forms (a JSON file the build writes, each
scene without its description), and from then on each change of form plays for 200 ms: `Motion.between` the scene on
screen and the form due, each frame written by `Svg.write` over the hidden forms. A reader who asks for less motion
keeps the cut, and loads none of it; so does a page whose one-liner has one form.

## The character

A page with a file under `tours/` (`index`, `play`, `g-<guide>`, `t-<type>`, `e-<example>`) gets the character: an
inline script imports `/assets/character.js` after the page is idle, and the chunk fetches the page's cast,
`/c/<page>.json`, which the build writes after checking the tours against the page. A tour file holds one to three
tours (`src/character/Script.ts`: a title, words the ask box matches, a clock, and up to 12 steps of 13 kinds) and
the edits they make (`src/character/Document.ts`: JSON Patch under `/blocks`, at most 20 operations). A step names
what it plays on by anchor: a block id, `<block>#<part>` for a part of a drawing, or `ui:search`, `ui:play`,
`ui:play-out`, `ui:dock`, `ui:undo`. The build fails on a tour that does not decode, names an anchor the page lacks,
lasts past 30 s, or makes an edit that leaves no page or adds a diagram the library rejects; each problem names the
closest anchor.

`test/character.test.ts` covers the parts, `test/tours.test.ts` plays every tour on a test layout (each step arrives
within 2 px, stills repeat byte for byte, full and reduced motion end alike), `test/frames.test.ts` plays every tour
in happy-dom and records what each frame changes on the page, `test/cost.test.ts` computes every frame of every tour
as the painter does, and `test/imports.test.ts` keeps the app on the package's exports, with no model SDK. What a
frame costs is a time, so the release run judges it, as it judges every time row: `bun bench/release.ts --only
character` runs `scripts/frame.ts` against `character.frame` in `bench/budgets.json`.

## Bytes

Each page has a row in `bench/budgets.json` under `docs.pages`, which `bun run bytes` checks. A page's bytes are its
HTML, `site.css` and the scripts it loads (each entry and its static imports), gzipped at level 6 and summed; fonts
and thumbnails are not counted, nor an island's code and state that load on its first use (`dist/pages.json` lists
that code as the page's `later`, and the gate searches it for Effect UI's development code all the same). A new
page's row is its first measurement plus 10%: `bun run bytes --docs-rows` writes it, and lowers a row its page beats
to the same figure. A row falls freely, and rises only through a FRICTION.md entry with the measurement. The scripts no
page loads up front have their own rows under `docs.chunks`: the character's chunk, after idle, and the room's morph,
on first use. The build bundles each on its own, the character with its own copy of Effect and the morph with the
little of the library it needs. Bundled with the pages' entries, the character would split the chunks the islands
share and add to every island page's first load, and the morph would split the room's and put a preload map in the
loader every type page loads.
