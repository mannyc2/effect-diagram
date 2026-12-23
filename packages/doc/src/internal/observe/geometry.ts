/**
 * How the boxes move: from one pass to the next of its stage (`passFrames`, for the scrubber), and between any two
 * drawings or passes (`geometryDiff`, for a visual diff of two runs).
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import { isPassSnapshot } from "./cases.ts"
import { Box, type Entry, Route } from "./types.ts"

/** A box's move from one pass to the next. */
export const Moved = /*#__PURE__*/ Schema.Struct({
  id: Schema.String,
  dx: Schema.Finite,
  dy: Schema.Finite,
  dw: Schema.Finite,
  dh: Schema.Finite
})
export type Moved = typeof Moved.Type

/**
 * A box moved or resized, as a visual diff draws it: its id, the part it draws, where it was and is, the change in its
 * corner and its size, and how far its corner went (`distance`), in pixels.
 */
export const MovedBox = /*#__PURE__*/ Schema.Struct({
  id: Schema.String,
  part: /*#__PURE__*/ Schema.optionalKey(Schema.String),
  before: Box,
  after: Box,
  dx: Schema.Finite,
  dy: Schema.Finite,
  dw: Schema.Finite,
  dh: Schema.Finite,
  distance: Schema.Finite
})
export type MovedBox = typeof MovedBox.Type

/**
 * How one set of boxes differs from another: those moved or resized, the ids added and removed, how many stayed as
 * they were, the most any coordinate or size changed, all that in a line, and the JSON Patch from one to the other.
 */
export const GeometryDiff = /*#__PURE__*/ Schema.Struct({
  moved: /*#__PURE__*/ Schema.Array(MovedBox),
  added: /*#__PURE__*/ Schema.Array(Schema.String),
  removed: /*#__PURE__*/ Schema.Array(Schema.String),
  unchangedCount: Schema.Int,
  maxDeltaPx: Schema.Finite,
  summary: Schema.String,
  patch: /*#__PURE__*/ Schema.Array(Schema.Json)
})
export type GeometryDiff = typeof GeometryDiff.Type

/** Boxes to compare: a list, or what holds one (a `PassSnapshot` event, a `PassFrame`). */
export type GeometrySource = ReadonlyArray<Box> | { readonly boxes: ReadonlyArray<Box> }

/** Boxes by id, the form `geometryDiff`'s patch is taken over. */
const Geometry = /*#__PURE__*/ Schema.Record(Schema.String, Box)

const geometryDiffer = /*#__PURE__*/ Schema.toDifferJsonPatch(Geometry)

/** Up to this a coordinate has not moved, its change the noise of doubles: a thousandth of a pixel. */
const STILL = 0.001

const boxesOf = (from: GeometrySource): ReadonlyArray<Box> => "boxes" in from ? from.boxes : from

/** Boxes by id: a `Map`, so an id an object has already (`toString`, `constructor`, `__proto__`) is a box's like any. */
const byId = (boxes: ReadonlyArray<Box>): Map<string, Box> => new Map(Array.map(boxes, (box) => [box.id, box] as const))

/** Boxes by id as the patch is taken over: each its own property, `__proto__` too (`Record.fromEntries`). */
const geometryOf = (boxes: ReadonlyMap<string, Box>): Record<string, Box> => Record.fromEntries(boxes)

/** The most a move changes a coordinate or a size by. */
const most = (d: Moved): number => Math.max(Math.abs(d.dx), Math.abs(d.dy), Math.abs(d.dw), Math.abs(d.dh))

/** A box's move, or none when it stayed (`STILL`). */
const moveOf = (was: Box, box: Box): Moved | undefined => {
  const d = { id: box.id, dx: box.x - was.x, dy: box.y - was.y, dw: box.w - was.w, dh: box.h - was.h }
  return most(d) > STILL ? d : undefined
}

/**
 * How `after`'s boxes differ from `before`'s, each a list of boxes or a pass that holds one: every box moved or resized
 * by more than a thousandth of a pixel, with where it was and is, the ids added and removed, and the JSON Patch
 * (`Schema.toDifferJsonPatch`) from one to the other, which is exact: it also has what `moved` takes for noise.
 */
export const geometryDiff = (before: GeometrySource, after: GeometrySource): GeometryDiff => {
  const from = byId(boxesOf(before))
  const to = byId(boxesOf(after))
  const moved: Array<MovedBox> = []
  const added: Array<string> = []
  let maxDeltaPx = 0
  for (const box of to.values()) {
    const was = from.get(box.id)
    if (was === undefined) {
      added.push(box.id)
      continue
    }
    const move = moveOf(was, box)
    if (move === undefined) continue
    const part = box.part ?? was.part
    maxDeltaPx = Math.max(maxDeltaPx, most(move))
    moved.push({
      ...move,
      ...(part === undefined ? {} : { part }),
      before: was,
      after: box,
      distance: Math.hypot(move.dx, move.dy)
    })
  }
  const removed = Array.filter(Array.fromIterable(from.keys()), (id) => !to.has(id))
  const unchangedCount = to.size - moved.length - added.length
  return {
    moved,
    added,
    removed,
    unchangedCount,
    maxDeltaPx,
    summary: `${moved.length} moved${moved.length === 0 ? "" : ` (up to ${Number.round(maxDeltaPx, 3)} px)`}, ` +
      `${added.length} added, ${removed.length} removed, ${unchangedCount} unchanged`,
    patch: geometryDiffer.diff(geometryOf(from), geometryOf(to))
  }
}

/** A pass as the scrubber shows it: the pass, its boxes and routes, and each box's move from the last pass of its stage. */
export const PassFrame = /*#__PURE__*/ Schema.Struct({
  seq: Schema.Int,
  at: Schema.Finite,
  span: /*#__PURE__*/ Schema.optionalKey(Schema.String),
  stage: Schema.String,
  pass: Schema.Int,
  boxes: /*#__PURE__*/ Schema.Array(Box),
  routes: /*#__PURE__*/ Schema.Array(Route),
  moved: /*#__PURE__*/ Schema.Array(Moved)
})
export type PassFrame = typeof PassFrame.Type

/** The moves of the boxes two passes both have. */
const movesOf = (before: ReadonlyArray<Box>, after: ReadonlyArray<Box>): ReadonlyArray<Moved> => {
  const from = byId(before)
  const moves: Array<Moved> = []
  for (const box of byId(after).values()) {
    const was = from.get(box.id)
    const move = was === undefined ? undefined : moveOf(was, box)
    if (move !== undefined) moves.push(move)
  }
  return moves
}

/** Every pass snapshot a recording holds, in order, each with its boxes' moves from the last pass of its stage. */
export const passFrames = (entries: ReadonlyArray<Entry>): ReadonlyArray<PassFrame> => {
  const last = new Map<string, ReadonlyArray<Box>>()
  return Array.flatMap(entries, (entry): ReadonlyArray<PassFrame> => {
    const e = entry.event
    if (!isPassSnapshot(e)) return []
    const key = `${entry.span ?? ""}|${e.stage}`
    const before = last.get(key)
    last.set(key, e.boxes)
    return [{
      seq: entry.seq,
      at: entry.at,
      ...(entry.span === undefined ? {} : { span: entry.span }),
      stage: e.stage,
      pass: e.pass,
      boxes: e.boxes,
      routes: e.routes ?? [],
      moved: before === undefined ? [] : movesOf(before, e.boxes)
    }]
  })
}
