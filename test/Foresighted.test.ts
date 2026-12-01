/**
 * A run of states laid out once (`Flowchart.foresighted`), as a video builds a diagram up part by part: the union of
 * the states placed once, each state's cards, frames and words where the union put them, and its lines run again for
 * it alone, so no part shown moves and no line goes round a part not yet shown.
 */
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Mark, type Picture } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Flowchart } from "effect-diagram/types"

/** The buildup demo's six states: each adds two lines to the one before, as a narrator brings them in. */
const STEPS: ReadonlyArray<ReadonlyArray<string>> = [
  ["shipper[Shipper] --> software[Software]", "software --> label[Label]"],
  ["label --> parcel[Parcel]", "parcel --> plant[Plant]"],
  ["software --> account[Account]", "account --> paid[Paid]"],
  ["plant --> carrier[Carrier]", "carrier --> door[Delivered]"],
  ["plant --> check[Weighed]", "paid --> check"],
  ["check --> billed[Billed]", "billed --> account"]
]

const STATES: ReadonlyArray<Flowchart.Model> = STEPS.map((_, at) =>
  Result.getOrThrow(Mermaid.Flowchart.decode(["flowchart LR", ...STEPS.slice(0, at + 1).flat().map((line) => `  ${line}`)].join("\n"))))

const ROOM = 1040

const ONCE = Flowchart.foresighted(STATES)

/** Each state laid out once, with the others. */
const LAID = STATES.map((state) => Flowchart.type.draw(state, { room: ROOM, algorithm: ONCE }))

/** Each state drawn from nothing, as the type draws it. */
const ALONE = STATES.map((state) => Flowchart.type.draw(state, { room: ROOM }))

const at = <A>(list: ReadonlyArray<A>, index: number): A => {
  const item = list[index < 0 ? list.length + index : index]
  if (item === undefined) throw new Error(`Nothing at ${index}`)
  return item
}

/** Every mark of a picture but its lines and their heads, by its id, with its shape: its cards, frames and words. */
const parts = (picture: Picture.Picture): ReadonlyMap<string, string> =>
  new Map(picture.marks.filter((mark) => mark.role !== "line" && mark.role !== "arrow").map((mark) => [mark.id, JSON.stringify(mark.shape)]))

/** Each node's card and each group's frame, by its id, with its shape: what a placement holds. */
const cards = (picture: Picture.Picture): ReadonlyArray<readonly [string, string]> =>
  [...parts(picture)].filter(([id]) => picture.marks.some((mark) => mark.id === id && (mark.role === "node" || mark.role === "frame")))

/** The parts a state shows that the state after it draws elsewhere, by the later state's place and the part's id. */
const moved = (pictures: ReadonlyArray<Picture.Picture>): ReadonlyArray<string> =>
  pictures.slice(1).flatMap((picture, index) => {
    const before = parts(at(pictures, index))
    return [...parts(picture)].flatMap(([id, shape]) => (before.has(id) && before.get(id) !== shape ? [`${index + 1} ${id}`] : []))
  })

const boundsOf = (picture: Picture.Picture, id: string): Mark.Box => {
  const mark = picture.marks.find((each) => each.id === id)
  if (mark === undefined) throw new Error(`No mark ${id}`)
  return Mark.bounds(mark)
}

/** Whether the line runs inside the box around the two cards it joins, to a pixel. */
const runsBetween = (picture: Picture.Picture, line: string, from: string, to: string): boolean => {
  const [box, a, b] = [line, from, to].map((id) => boundsOf(picture, id)) as [Mark.Box, Mark.Box, Mark.Box]
  const left = Math.min(a.x, b.x) - 1
  const top = Math.min(a.y, b.y) - 1
  return box.x >= left && box.y >= top && box.x + box.width <= Math.max(a.x + a.width, b.x + b.width) + 1 && box.y + box.height <= Math.max(a.y + a.height, b.y + b.height) + 1
}

describe("Flowchart.foresighted", () => {
  it("keeps each part shown where it was: no card, frame or word of one state is drawn elsewhere in the next", () => {
    expect(moved(LAID)).toEqual([])
    // Drawn from nothing, a part that arrives moves the parts before it: Label, when Account comes in under it.
    expect(moved(ALONE)).toContain("2 node:label")
  })

  it("places each state's parts where the union of the states puts them: the last, which holds them all, as it's drawn alone", () => {
    const last = parts(at(ALONE, -1))
    expect(parts(at(LAID, -1))).toEqual(last)
    for (const picture of LAID) for (const [id, shape] of parts(picture)) expect([id, shape]).toEqual([id, last.get(id)])
  })

  it("runs each state's lines again for it alone: Software's line to Account runs between the two, where the last state's drawing runs it round the plant's row", () => {
    const between = (picture: Picture.Picture): boolean => runsBetween(picture, "edge:software>account", "node:software", "node:account")
    expect([between(at(LAID, 2)), between(at(ALONE, -1))]).toEqual([true, false])
  })

  it("draws each line of each state, and only its own", () => {
    const lines = (picture: Picture.Picture): ReadonlyArray<string> => picture.marks.flatMap((mark) => (mark.role === "line" ? [mark.id] : []))
    for (const [index, picture] of LAID.entries()) {
      expect(lines(picture).length).toBe(at(STATES, index).edges.length)
      expect(lines(picture)).toEqual(lines(at(ALONE, index)))
    }
  })

  it("places a state that holds a part none of the states does by its own layout, as it's drawn alone", () => {
    const early = Flowchart.foresighted(STATES.slice(0, 2))
    expect(parts(Flowchart.type.draw(at(STATES, -1), { room: ROOM, algorithm: early }))).toEqual(parts(at(ALONE, -1)))
  })

  it("places as it draws, for a drag's probe: each card where the state's drawing puts it", () => {
    for (const [index, state] of STATES.entries()) {
      const placed = Flowchart.type.place?.(state, { room: ROOM, algorithm: ONCE })
      expect(placed === undefined ? [] : cards(placed)).toEqual(cards(at(LAID, index)))
    }
  })
})
