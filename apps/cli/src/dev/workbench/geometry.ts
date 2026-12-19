/**
 * The geometry the workbench draws over a pass: how its boxes differ from the pass before it, or one run's last pass
 * from another's (`Observe.geometryDiff`), and the boxes gathered into a bounding-box tree.
 *
 * Both are kept within a budget (`within`), so a run of many large passes stays a page: the first passes that fit are
 * held, and how many were left out is counted.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

/** The most moved, added and removed boxes a report holds of one diff, each: the farthest moved first. */
export const DIFF_BOXES = 200

/** The most boxes the diffs of a report hold in all. */
export const DIFFS = 20_000

/** The most bounds the trees of a report hold in all. */
export const BOUNDS = 20_000

/** The most boxes, or smaller bounds, one bound of a tree holds. */
export const FANOUT = 8

/** The longest prefix of `items` whose costs sum to `most` at most. */
export const within = <A>(items: ReadonlyArray<A>, most: number, cost: (item: A) => number): ReadonlyArray<A> => {
  let spent = 0
  return Array.takeWhile(items, (item) => {
    spent += cost(item)
    return spent <= most
  })
}

/** The pass a run's drawing ends with: the last of a draw's own (`draw/pass`, `draw/paint`), else the last there is. */
export const finalFrame = (frames: ReadonlyArray<Observe.PassFrame>): Observe.PassFrame | undefined =>
  Option.getOrElse(Array.findLast(frames, (f) => String.startsWith(f.stage, "draw/")), () => frames[frames.length - 1])

// ── Diffs ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A geometry diff as the page draws it: `Observe.GeometryDiff` with the boxes added and removed, to draw them, and
 * without its JSON Patch. Each list is cut to `DIFF_BOXES`; `more` counts the boxes left out.
 */
export const VisualDiff = Schema.Struct({
  moved: Schema.Array(Observe.MovedBox),
  added: Schema.Array(Observe.Box),
  removed: Schema.Array(Observe.Box),
  unchangedCount: Schema.Int,
  maxDeltaPx: Schema.Finite,
  summary: Schema.String,
  more: Schema.Int
})
export type VisualDiff = typeof VisualDiff.Type

/** One side of a diff: the pass compared. */
export const DiffSide = Schema.Struct({ run: Schema.String, seq: Schema.Int, stage: Schema.String, pass: Schema.Int })

/** A pass compared with the one before it, by their entries' numbers. */
export const PassDiff = Schema.Struct({ from: Schema.Int, to: Schema.Int, diff: VisualDiff })
export type PassDiff = typeof PassDiff.Type

/** The last passes of two runs compared: the sides, and the second's boxes, which the diff is drawn over. */
export const RunDiff = Schema.Struct({
  before: DiffSide,
  after: DiffSide,
  boxes: Schema.Array(Observe.Box),
  diff: VisualDiff
})

/** Every diff of a report: pass to pass, how many passes have one the report left out, and run to run when there are two. */
export const GeometryDiffs = Schema.Struct({
  passes: Schema.Array(PassDiff),
  more: Schema.Int,
  against: Schema.optionalKey(RunDiff)
})
export type GeometryDiffs = typeof GeometryDiffs.Type

const farthest = Order.flip(
  Order.mapInput(
    Order.Number,
    (m: Observe.MovedBox) => Math.max(m.distance, Math.abs(m.dw), Math.abs(m.dh))
  )
)

/** How `after`'s boxes differ from `before`'s, as the page draws it. */
export const visualDiff = (before: ReadonlyArray<Observe.Box>, after: ReadonlyArray<Observe.Box>): VisualDiff => {
  const diff = Observe.geometryDiff(before, after)
  const boxesNamed = (boxes: ReadonlyArray<Observe.Box>, ids: ReadonlyArray<string>) => {
    if (ids.length === 0) return []
    const byId = new Map(Array.map(boxes, (b) => [b.id, b] as const))
    return Array.flatMap(Array.take(ids, DIFF_BOXES), (id) => Array.fromNullishOr(byId.get(id)))
  }
  const moved = Array.take(Array.sort(diff.moved, farthest), DIFF_BOXES)
  const added = boxesNamed(after, diff.added)
  const removed = boxesNamed(before, diff.removed)
  return {
    moved,
    added,
    removed,
    unchangedCount: diff.unchangedCount,
    maxDeltaPx: diff.maxDeltaPx,
    summary: diff.summary,
    more: diff.moved.length + diff.added.length + diff.removed.length - moved.length - added.length - removed.length
  }
}

/**
 * Each pass with the one it is compared with: the last of its stage in its span, else the pass just before it, when the
 * two place a box in common (a draw's fitted scene and its painted one). A pass that has neither is compared with none.
 */
const compared = (
  frames: ReadonlyArray<Observe.PassFrame>
): ReadonlyArray<readonly [Observe.PassFrame, Observe.PassFrame]> => {
  const last = new Map<string, Observe.PassFrame>()
  return Array.flatMap(frames, (frame, i) => {
    const key = `${frame.span ?? ""}|${frame.stage}`
    const same = last.get(key)
    last.set(key, frame)
    const before = same ?? frames[i - 1]
    if (before === undefined) return []
    if (same !== undefined) return [[same, frame] as const]
    const ids = new Set(Array.map(before.boxes, (b) => b.id))
    return Array.some(frame.boxes, (b) => ids.has(b.id)) ? [[before, frame] as const] : []
  })
}

const costOf = ({ diff }: PassDiff): number => 1 + diff.moved.length + diff.added.length + diff.removed.length

const sideOf = (run: string, f: Observe.PassFrame): typeof DiffSide.Type => ({
  run,
  seq: f.seq,
  stage: f.stage,
  pass: f.pass
})

/** The diffs of a run's passes, and, beside a second run, of the last pass of each when both have one. */
export const geometryDiffs = (
  run: string,
  frames: ReadonlyArray<Observe.PassFrame>,
  final: Observe.PassFrame | undefined,
  against: { readonly run: string; readonly final: Observe.PassFrame | undefined } | undefined
): GeometryDiffs => {
  const pairs = compared(frames)
  const all = Array.map(pairs, ([from, to]): PassDiff => ({
    from: from.seq,
    to: to.seq,
    diff: visualDiff(from.boxes, to.boxes)
  }))
  const passes = within(all, DIFFS, costOf)
  const other = against?.final
  return {
    passes,
    more: all.length - passes.length,
    ...(final === undefined || against === undefined || other === undefined ? {} : {
      against: {
        before: sideOf(run, final),
        after: sideOf(against.run, other),
        boxes: other.boxes,
        diff: visualDiff(final.boxes, other.boxes)
      }
    })
  }
}

// ── Bounds ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A bound of a tree: how far it is under the root, whether it holds boxes or smaller bounds, how many, and where it is. */
export const Bound = Schema.Struct({
  level: Schema.Int,
  leaf: Schema.Boolean,
  count: Schema.Int,
  x: Schema.Finite,
  y: Schema.Finite,
  w: Schema.Finite,
  h: Schema.Finite
})
export type Bound = typeof Bound.Type

/** A pass's tree, by its entry's number: its levels, and its bounds from the root down. */
export const RtreeBounds = Schema.Struct({ seq: Schema.Int, levels: Schema.Int, bounds: Schema.Array(Bound) })
export type RtreeBounds = typeof RtreeBounds.Type

interface Rect {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

const middleX = Order.mapInput(Order.Number, (r: Rect) => r.x + r.w / 2)
const middleY = Order.mapInput(Order.Number, (r: Rect) => r.y + r.h / 2)

/** The least rectangle that holds every one of `rects`. */
const around = (rects: ReadonlyArray<Rect>): Rect => {
  const x = Array.reduce(rects, Infinity, (least, r) => Math.min(least, r.x))
  const y = Array.reduce(rects, Infinity, (least, r) => Math.min(least, r.y))
  const right = Array.reduce(rects, -Infinity, (most, r) => Math.max(most, r.x + r.w))
  const bottom = Array.reduce(rects, -Infinity, (most, r) => Math.max(most, r.y + r.h))
  return { x, y, w: right - x, h: bottom - y }
}

/**
 * One level of a tree packed sort-tile-recursive: the rectangles cut into columns by their middles, each column into
 * groups of `FANOUT` down it.
 */
const packed = (rects: ReadonlyArray<Rect>): ReadonlyArray<Array.NonEmptyReadonlyArray<Rect>> => {
  const columns = Math.ceil(Math.sqrt(Math.ceil(rects.length / FANOUT)))
  return Array.flatMap(
    Array.chunksOf(Array.sort(rects, middleX), Math.max(1, columns * FANOUT)),
    (column) => Array.chunksOf(Array.sort(column, middleY), FANOUT)
  )
}

/**
 * A pass's boxes as an R-tree packed sort-tile-recursive (Leutenegger, 1997), its bounds alone: what a spatial index
 * over the pass would prune by, so crowded and overlapping places show. It is made here, not read from the run.
 */
export const boundsOf = (frame: Observe.PassFrame): RtreeBounds => {
  const levels: Array<ReadonlyArray<Rect & { readonly count: number }>> = []
  let rects: ReadonlyArray<Rect> = frame.boxes
  while (rects.length > 0 && (levels.length === 0 || rects.length > 1)) {
    const level = Array.map(packed(rects), (group) => ({ ...around(group), count: group.length }))
    levels.push(level)
    rects = level
  }
  const bounds = Array.flatMap(
    Array.reverse(levels),
    (level, i) =>
      Array.map(level, ({ count, h, w, x, y }): Bound => ({
        level: i,
        leaf: i === levels.length - 1,
        count,
        x,
        y,
        w,
        h
      }))
  )
  return { seq: frame.seq, levels: levels.length, bounds }
}

/** The tree of each pass that places a box, the first passes whose bounds fit `BOUNDS`. */
export const rtreeBounds = (frames: ReadonlyArray<Observe.PassFrame>): ReadonlyArray<RtreeBounds> =>
  within(Array.map(Array.filter(frames, (f) => f.boxes.length > 0), boundsOf), BOUNDS, (t) => t.bounds.length)
