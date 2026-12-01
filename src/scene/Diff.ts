/**
 * What changed from one drawing to the next, read from a motion's plan: what came, what went, what moved and how
 * far, and what changed in place, in words and as one picture of both. A review of an edit to a diagram reads it,
 * so an agent sees that its edit moved only what it meant.
 *
 * @since 0.1.0
 */
import { Function, Match } from "effect"
import { type Box, overlaps } from "../internal/model/Geometry.ts"
import { FADED } from "../internal/model/Pin.ts"
import * as Mark from "../model/Mark.ts"
import type { Picture } from "../model/Mark.ts"
import * as Motion from "../picture/Motion.ts"

/**
 * A mark that moved, by how far both sides of its box went each way, in whole pixels: to the left and up where
 * they're less than 0.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Moved = Readonly<{ id: string; right: number; down: number }>

/**
 * Each mark that changed, by its id, in the order it's drawn.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Changes = Readonly<{
  came: ReadonlyArray<string>
  went: ReadonlyArray<string>
  moved: ReadonlyArray<Moved>
  /** Changed where it was, such as its tone, its words or its size, or moved by less than half a pixel. */
  changed: ReadonlyArray<string>
}>

/**
 * What a diff reads from two pictures: their marks matched by id, as a motion's plan matches them, its time no part of it.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const plan: {
  (to: Picture): (from: Picture) => Motion.Plan
  (from: Picture, to: Picture): Motion.Plan
} = /* @__PURE__ */ Function.dual(2, (from: Picture, to: Picture): Motion.Plan => Motion.plan(from, to, { duration: 0, easing: "linear" }))

/** How far a box's two sides went one way, in whole pixels: its left and right, or its top and bottom. */
type Sides = readonly [start: number, end: number]

type Entry = Readonly<{ kind: keyof Changes; id: string; right: number; down: number; across: Sides; along: Sides }>

/** A distance to the nearest pixel: 0 for less than half a pixel either way, where Math.round gives -0 going back. */
const pixels = (by: number): number => Math.round(by) || 0

/**
 * How far a box went one way, from how far its two sides went: as far as both went, so a box that grew or
 * shrank, from one side or about its middle, went nowhere, and one that moved and grew went as far as the side
 * that went less.
 */
const shift = ([start, end]: Sides): number => (Math.sign(start) === Math.sign(end) ? Math.sign(start) * Math.min(Math.abs(start), Math.abs(end)) : 0)

const STILL: Sides = [0, 0]

/**
 * A mark as a reader sees it: with no `of` and no `joins`, the places in the diagram it's drawn from, which a
 * node written elsewhere in the list renumbers.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const seen = ({ joins: _joins, ...mark }: Mark.Mark): Mark.Mark => ({ ...mark, of: [] })

/** Whether a mark looks the same in both. */
const looksSame = (from: Mark.Mark, to: Mark.Mark): boolean => Motion.same(seen(from), seen(to))

/** What a track's mark did, or nothing where it looks the same in both. */
const entryOf = (track: Motion.Track): ReadonlyArray<Entry> =>
  Match.value(track).pipe(
    Match.discriminatorsExhaustive("kind")({
      enters: ({ to }): ReadonlyArray<Entry> => [{ kind: "came", id: to.id, right: 0, down: 0, across: STILL, along: STILL }],
      leaves: ({ from }): ReadonlyArray<Entry> => [{ kind: "went", id: from.id, right: 0, down: 0, across: STILL, along: STILL }],
      stays: (stay): ReadonlyArray<Entry> => {
        if (!stay.isChanged || looksSame(stay.from, stay.to)) return []
        const from = Mark.bounds(stay.from)
        const to = Mark.bounds(stay.to)
        const across: Sides = [pixels(to.x - from.x), pixels(to.x + to.width - from.x - from.width)]
        const along: Sides = [pixels(to.y - from.y), pixels(to.y + to.height - from.y - from.height)]
        const right = shift(across)
        const down = shift(along)
        return [{ kind: right === 0 && down === 0 ? "changed" : "moved", id: stay.to.id, right, down, across, along }]
      }
    })
  )

/** The ids of the parts a mark is one of the own marks of: `edge` and `edge:a>b` for `edge:a>b:arrow`. */
const partsOf = (id: string): ReadonlyArray<string> => {
  const names = id.split(":")
  return names.slice(1).map((_, index) => names.slice(0, index + 1).join(":"))
}

const isRedrawn = (entry: Entry): boolean => entry.kind === "moved" || entry.kind === "changed"

const isBetween = (by: number, [start, end]: Sides): boolean => by >= Math.min(start, end) && by <= Math.max(start, end)

/**
 * Whether a part's own mark changed as the part did: it came or went with the part, or, where both were drawn
 * again, it went no further either way than the part's sides went, as a line's arrowhead and words ride on it
 * when it stretches. One that went further, or another way, did something of its own.
 */
const isAsPart = (mark: Entry, part: Entry): boolean =>
  isRedrawn(mark) && isRedrawn(part) ? isBetween(mark.right, part.across) && isBetween(mark.down, part.along) : mark.kind === part.kind

/**
 * Each mark that changed, a part's own marks under the part's where they changed as it did: a node and its label
 * that came are the node, a line's arrowhead that moved with its far end is the line, and a label that moved where
 * its node didn't is the label.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const changes = (plan: Motion.Plan): Changes => {
  const entries = plan.tracks.flatMap(entryOf)
  const byId = new Map(entries.map((entry) => [entry.id, entry]))
  const kept = entries.filter((entry) =>
    !partsOf(entry.id).some((id) => {
      const part = byId.get(id)
      return part !== undefined && isAsPart(entry, part)
    })
  )
  const ids = (kind: keyof Changes) => kept.filter((entry) => entry.kind === kind).map((entry) => entry.id)
  return { came: ids("came"), went: ids("went"), moved: kept.filter((entry) => entry.kind === "moved").map(({ id, right, down }) => ({ id, right, down })), changed: ids("changed") }
}

const line = (name: string, items: ReadonlyArray<string>, between: string): ReadonlyArray<string> => (items.length === 0 ? [] : [`${name}: ${items.join(between)}.`])

/** The fewest marks that moved the same way that the words count, in place of naming each. */
const COUNTED = 5

/** How far a mark moved, in words: `120 right and 40 down`. */
const wayOf = ({ right, down }: Moved): string =>
  [right > 0 ? `${right} right` : right < 0 ? `${-right} left` : "", down > 0 ? `${down} down` : down < 0 ? `${-down} up` : ""].filter((way) => way !== "").join(" and ")

/**
 * The moves in words, in the order drawn: marks that moved the same way, five or more, counted where the first of
 * them is, `41 marks 120 right`, as a node put higher in a long chain moves every node under it; each other mark by
 * its id. `changes` names every one.
 */
const movesOf = (moved: ReadonlyArray<Moved>): ReadonlyArray<string> => {
  const counts = new Map<string, number>()
  for (const each of moved) counts.set(wayOf(each), (counts.get(wayOf(each)) ?? 0) + 1)
  const counted = new Set<string>()
  return moved.flatMap((each) => {
    const way = wayOf(each)
    const count = counts.get(way) ?? 0
    if (count < COUNTED) return [`${each.id} ${way}`]
    if (counted.has(way)) return []
    counted.add(way)
    return [`${count} marks ${way}`]
  })
}

/**
 * The changes in words, a line for each kind there is: `Moved: node:queue 120 right and 40 down.`
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const words = (plan: Motion.Plan): string => {
  const { came, went, moved, changed } = changes(plan)
  const said = [...line("Came", came, ", "), ...line("Went", went, ", "), ...line("Moved", movesOf(moved), "; "), ...line("Changed", changed, ", ")]
  return said.length === 0 ? "Nothing changed." : said.join("\n")
}

const isPainted = (tone: Mark.Tone | "none" | undefined): boolean => tone !== undefined && tone !== "none"

/** A mark in a tone: its outline, or its fill where it has no outline, such as an arrowhead's, and its words. */
const toned = (mark: Mark.Mark, tone: Mark.Tone): Mark.Mark => ({ ...mark, ...(isPainted(mark.stroke) ? { stroke: tone } : isPainted(mark.fill) ? { fill: tone } : {}), ink: tone })

/**
 * A mark that went, where it was: a red outline, dashed where it had an outline of its own and solid around a
 * mark drawn by its fill, such as an arrowhead, too small for dashes. It's hollow, so what came in its place shows
 * through it, and has no words where they would sit on words of the new drawing, as an id renamed in place puts
 * the old words on the new. The words of the changes still name it.
 */
const wentFrom = (mark: Mark.Mark, words: ReadonlyArray<Box>): Mark.Mark => {
  const red: Mark.Mark = { ...mark, stroke: "series-4", fill: "none", ink: "series-4", dash: isPainted(mark.stroke) ? "dashed" : undefined }
  const box = Mark.bounds(mark)
  return red.words !== undefined && words.some((other) => overlaps(other, box)) ? { ...red, words: undefined } : red
}

/**
 * Both drawings as one, as large as the larger each way: where each mark that moved or changed its shape was,
 * such as a line whose end moved, faded as the board fades what is behind and numbered `was:node:queue`, under the
 * rest; then the new drawing, with what came in green; then what went, where it was, in red and dashed, so a line
 * that came along the same path shows in its gaps.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const picture = (plan: Motion.Plan): Picture => {
  const was = plan.tracks.flatMap((track) => (track.kind === "stays" && !Motion.same(track.from.shape, track.to.shape) ? [{ ...Mark.fade(toned(track.from, "muted"), FADED), id: `was:${track.from.id}` }] : []))
  const came = new Set(plan.tracks.flatMap((track) => (track.kind === "enters" ? [track.to.id] : [])))
  const marks = plan.to.marks.map((mark) => (came.has(mark.id) ? toned(mark, "series-3") : mark))
  const words = plan.to.marks.flatMap((mark) => (mark.words === undefined ? [] : [Mark.bounds(mark)]))
  const went = plan.tracks.flatMap((track) => (track.kind === "leaves" ? [wentFrom(track.from, words)] : []))
  return { ...plan.to, width: Math.max(plan.from.width, plan.to.width), height: Math.max(plan.from.height, plan.to.height), marks: [...was, ...marks, ...went] }
}
