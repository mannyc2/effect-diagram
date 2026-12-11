/**
 * Each example's sheet, /e/<id>: its drawing and the drawings it adds, its text, its drawing as an image
 * (/e/<id>.svg) and its data as files of their own, the guide that shows it, and the board where it has drags (its
 * type's, or the page's own where it names one) or the island it names under its drawing.
 */
import * as Svg from "effect-diagram/Svg"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import { HtmlServer } from "effect/ui/html"
import * as Character from "../character/pages.ts"
import { drawAlso } from "../draw.ts"
import type { Example } from "../Example.ts"
import * as Board from "../islands/Board.ts"
import * as CurveGuess from "../islands/CurveGuess.ts"
import * as Guess from "../islands/Guess.ts"
import * as Pose from "../islands/Pose.ts"
import * as Timing from "../islands/Timing.ts"
import { exampleMd } from "../markdown.ts"
import { isKey, type Key } from "../types.ts"
import { extension, sheetColumn, SheetPage, type Site } from "../views.ts"
import { type Built, drawingOf, fitOf, nameOf } from "./examples.ts"
import { guideOf, type Guides } from "./guides.ts"
import { Entries, type Island, ownBoardEntry, sheetIslandEntry, typeBoardEntry } from "./islands.ts"
import { emit, once } from "./pages.ts"
import { BuildError, write } from "./site.ts"

/** The islands an example may name (`island`), each starting on first use under its drawing. */
const sheetIslands: Readonly<
  Record<string, { readonly render: (key: string, e: Example) => Effect.Effect<HtmlServer.Rendered<unknown>> }>
> = { Timing }

/** The boards with the page's own drags, by the island an example with `drag` names: each in the board's place. */
const boardIslands: Readonly<
  Record<string, { readonly render: (key: string, props: Board.Props) => Effect.Effect<HtmlServer.Rendered<unknown>> }>
> = { CurveGuess, Guess, Pose }

/** The drawings an example adds under its own, as its sheet draws them: a guide that shows it draws the same. */
export type Also = ReturnType<typeof drawAlso>

/** An island of a sheet's, and the entry that hydrates it. */
interface Placed {
  readonly island: Island
  readonly entry: string
}

/**
 * The board where an example has drags: its type's (`key`), or the page's own (`own`, the island the example names),
 * the only one an example of its own type has.
 */
const board = Effect.fnUntraced(function*(b: Built, key: Key | undefined, own: string | undefined) {
  const props: Board.Props = { model: b.prepared.checked, width: sheetColumn, label: b.example.title }
  const ownBoard = own === undefined ? undefined : boardIslands[own]
  const rendered = yield* (ownBoard === undefined
    ? Board.render("board", b.prepared.diagram, props)
    : ownBoard.render("board", props))
  const island: Island = { key: "board", rendered, props: Board.encodeProps(props) }
  const entry = own !== undefined ? ownBoardEntry(own) : key !== undefined ? typeBoardEntry(key) : undefined
  if (entry === undefined) return yield* new BuildError({ message: `example ${b.example.id}: drags with no board` })
  return { island, entry: yield* (yield* Entries).add(entry) } satisfies Placed
})

/** The island an example names under its drawing, which starts on first use. */
const underDrawing = Effect.fnUntraced(function*(e: Example, name: string) {
  const own = sheetIslands[name]
  if (own === undefined) {
    return yield* new BuildError({ message: `example ${e.id}: no island ${name} under src/islands` })
  }
  const key = String.toLowerCase(name)
  const island: Island = { key, rendered: yield* own.render(key, e), deferred: true }
  const entry = yield* (yield* Entries).add(sheetIslandEntry(name))
  return { island, entry } satisfies Placed
})

const sheet = Effect.fnUntraced(
  function*(site: Site, guides: Guides, built: ReadonlyArray<Built>, b: Built, i: number) {
    const e = b.example
    const drags = e.features.includes("drag")
    const boardKey = drags && isKey(b.key) ? b.key : undefined
    // A board with the page's own drags takes the place of its type's, and of an island under the drawing.
    const ownBoard = drags && e.island !== undefined && boardIslands[e.island] !== undefined ? e.island : undefined
    const island = ownBoard === undefined ? e.island : undefined
    const placed: Array<Placed> = []
    if (boardKey !== undefined || ownBoard !== undefined) placed.push(yield* board(b, boardKey, ownBoard))
    if (island !== undefined) placed.push(yield* underDrawing(e, island))
    yield* write(`e/${e.id}.svg`, Svg.write(b.at[0]!.drawn.scene, { scheme: "auto" }))
    yield* write(`e/${e.id}.${extension[e.format]}`, `${e.text}\n`)
    yield* Effect.forEach(e.data ?? [], (d) => write(`data/${d.file}`, d.text), { concurrency: 1, discard: true })
    const also = drawAlso(e, b.prepared)
    const guide = guideOf(guides, e)
    yield* emit(
      {
        path: `/e/${e.id}`,
        file: `e/${e.id}.html`,
        entries: Array.map(placed, (p) => p.entry),
        mdText: exampleMd({
          example: e,
          name: nameOf(b.key),
          key: b.key,
          guide,
          found: b.prepared.found,
          fit: fitOf(b)
        })
      },
      HtmlServer.renderToHtml(
        SheetPage(site, {
          example: e,
          key: b.key,
          drawing: drawingOf(b),
          also,
          found: b.prepared.found,
          fit: fitOf(b),
          prev: built[i - 1]?.example,
          next: built[i + 1]?.example,
          guide,
          board: boardKey !== undefined || ownBoard !== undefined,
          island
        }),
        {},
        once
      ),
      Array.map(placed, (p) => p.island),
      Character.sheetFacts(e.id, drawingOf(b))
    )
    return [e.id, also] as const
  }
)

/** Every example's sheet, in order: the drawings each adds under its own, by id (a guide that shows it draws them). */
export const sheets = Effect.fn("docs/build/sheets/sheets")(
  function*(site: Site, guides: Guides, built: ReadonlyArray<Built>) {
    const alsos = yield* Effect.forEach(built, (b, i) => sheet(site, guides, built, b, i), { concurrency: 1 })
    return new Map<string, Also>(alsos)
  }
)
