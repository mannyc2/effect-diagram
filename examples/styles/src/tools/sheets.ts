/**
 * Every built-in type's guide example, each drawn once, and the contact sheets they are looked at on. A sheet is one
 * scene with the drawings placed in it, so a look put on it (`Scene.repaint`) lays its paper and its dots over all of
 * them at once, and a sheet is one picture to write.
 */
import * as Diagram from "effect-diagram/Diagram"
import * as Scene from "effect-diagram/Scene"
import * as Shape from "effect-diagram/Shape"
import * as Types from "effect-diagram/Types"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Order from "effect/Order"

/** A type's guide example, as drawn in the look around it. */
export interface Example {
  readonly type: Types.Folder
  readonly scene: Scene.Scene
}

/** The guide example of each of these types, in the look around it (`Look.Current`). */
export const examples = (types: ReadonlyArray<Types.Folder>) =>
  Effect.forEach(types, (type) => {
    const { mermaid: { diagram } }: Types.Entry = Types.byFolder[type]
    return Effect.map(Diagram.draw(diagram, diagram.guide.example), ({ scene }): Example => ({ type, scene }))
  }, { concurrency: 1 })

/** A sheet's width, the room round each drawing, and the line its name stands on, in px. */
const WIDTH = 1800
const GAP = 48
const NAME = 40

/** The most drawings a sheet holds, and the tallest it grows with more than one row. */
const MOST = 9
const TALLEST = 1700

/** A drawing where it stands in its row, smaller only where a sheet is too narrow for it. */
interface Stood extends Example {
  readonly x: number
  readonly scale: number
}
interface Row {
  readonly height: number
  readonly end: number
  readonly stood: ReadonlyArray<Stood>
}

/** One more drawing in the first row with room for it, or in a row of its own. */
const stand = (rows: ReadonlyArray<Row>, { scene, type }: Example): ReadonlyArray<Row> => {
  const scale = Math.min(1, (WIDTH - 2 * GAP) / scene.width)
  const width = scene.width * scale
  const at = Option.getOrElse(Array.findFirstIndex(rows, (row) => row.end + width + GAP <= WIDTH), () => -1)
  const row = rows[at] ?? { height: scene.height * scale, end: GAP, stood: [] }
  const longer = { ...row, end: row.end + width + GAP, stood: [...row.stood, { type, scene, x: row.end, scale }] }
  return at < 0 ? [...rows, longer] : Array.map(rows, (r, i) => (i === at ? longer : r))
}

const heightOf = (rows: ReadonlyArray<Row>): number =>
  Array.reduce(rows, GAP, (height, row) => height + NAME + row.height + GAP)

const countOf = (rows: ReadonlyArray<Row>): number => Array.reduce(rows, 0, (count, row) => count + row.stood.length)

/** Rows as sheets, in order: the next one goes on the last sheet while it has room. */
const paged = (rows: ReadonlyArray<Row>): ReadonlyArray<ReadonlyArray<Row>> =>
  Array.reduce(rows, Array.empty<ReadonlyArray<Row>>(), (sheets, row) => {
    const longer = [...(sheets.at(-1) ?? []), row]
    return sheets.length > 0 && heightOf(longer) <= TALLEST && countOf(longer) <= MOST
      ? [...sheets.slice(0, -1), longer]
      : [...sheets, [row]]
  })

const sheet = (rows: ReadonlyArray<Row>) => {
  const placed = Array.flatMap(rows, (row, i) => {
    const y = heightOf(rows.slice(0, i))
    return Array.map(row.stood, (one) => ({ ...one, y }))
  })
  const names = Shape.scene({ width: WIDTH, height: heightOf(rows) }, (brush) => {
    const own = brush.part("names")
    for (const { type, x, y } of placed) own.words(type, type, [x, y], { size: 20, strong: true })
  })
  return Effect.map(
    names,
    (blank) =>
      Array.reduce(
        placed,
        blank,
        (on, { scale, scene, type, x, y }) =>
          Scene.place(on, scene, { id: type, transform: [scale, 0, 0, scale, x, y + NAME] })
      )
  )
}

/**
 * The examples on as few sheets as show them at their own size, each with its name: the tallest first, so that a row's
 * drawings are of a height. The same examples always stand in the same places, whatever look they are put in.
 */
export const sheets = (all: ReadonlyArray<Example>) => {
  const tallestFirst = Order.mapInput(Order.flip(Order.Number), ({ scene }: Example) => scene.height)
  const rows = Array.reduce<Example, ReadonlyArray<Row>>(Array.sort(all, tallestFirst), [], stand)
  return Effect.forEach(paged(rows), sheet, { concurrency: 1 })
}
