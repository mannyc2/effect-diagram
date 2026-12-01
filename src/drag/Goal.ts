/**
 * Goals: what a drawing must show, read off its marks as signed pixels, each zero where it is met, so a search can
 * drive them to zero. A drag has one, the grabbed point on the pointer, a `Reach`, and its gap is that reading's
 * error; a page can give it more, which a vary meets beside it. Motion has a moment's goals and no pointer: a part
 * touching a target, a point of a part at a point or at another part, parts in view, a part a share of the room's
 * height. Each reading is a plain function of the picture, so a drag and a moment read their drawings alike.
 *
 * @since 0.1.0
 */
import { Function, Match } from "effect"
import { isBox, nearestOf, runsOf } from "../internal/drag/Outline.ts"
import * as Mark from "../model/Mark.ts"
import type { Box, Picture, Point } from "../model/Mark.ts"

/**
 * What a goal reads in the drawing: a part, by its mark's id or by a name its marks' ids hold as a word (`body` names
 * `parcel.body.top`), or a point or a box of the drawing.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Target = string | Point | Box

/**
 * What a drawing must show: a part drawn on a target, the way `toward` says, to `within` pixels, a pixel by default,
 * and over `bite` pixels of it across that way, as a jaw holds what it bites rather than meeting its corner, the
 * target's own marks never read as the part's (`Touch`); a point of a part, at fractions of its box, on a point or on another part's middle (`Reach`, a drag's
 * own goal); every mark of some parts inside the room, `pad` pixels in (`InView`); and a part's height `of` the room's
 * height, to `within` of it (`Share`). A goal's `weight` says how much a pixel of its miss counts against another's,
 * where both can't be met: a camera keeps him in view before it keeps his size.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Goal = (
  | Readonly<{ _tag: "Touch"; part: string; on: Target; toward?: Point | undefined; bite?: number | undefined; within?: number | undefined }>
  | Readonly<{ _tag: "Reach"; part: string; at: Point | string; anchor?: Point | undefined; within?: number | undefined }>
  | Readonly<{ _tag: "InView"; parts: ReadonlyArray<string>; pad?: number | undefined }>
  | Readonly<{ _tag: "Share"; part: string; of: number; within?: number | undefined }>
) & Readonly<{ weight?: number | undefined }>

/**
 * The room a drawing is shown in, which `InView` and `Share` read: the picture's own size where none is given.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Room = Readonly<{ width: number; height: number }>

/**
 * A goal read off a drawing: by its place among the goals, how far the drawing misses it, in pixels, how far it may,
 * whether it is met, and what was read, in words.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Reading = Readonly<{ goal: number; error: number; within: number; met: boolean; what: string }>

/**
 * One goal read off a drawing with its residuals, the signed pixels a search drives to zero, as many as `countOf` says
 * wherever the part is drawn.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Read = Readonly<{ residuals: ReadonlyArray<number>; error: number; within: number; what: string }>

/** What a part not drawn misses by, in each residual: far, so a search moves away from it. */
const NOT_DRAWN = 1e4

const tenth = (value: number): string => (Math.round(value * 10) / 10).toFixed(1)

const wordOf = (name: string): RegExp => new RegExp(`(^|[.\\-:/@])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[.\\-:/@])`)

/**
 * The marks of a part: each whose id holds its name as a word, between the start, the end, `.`, `-`, `:`, `/` and `@`.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const marksOf: {
  (part: string): (picture: Picture) => ReadonlyArray<Mark.Mark>
  (picture: Picture, part: string): ReadonlyArray<Mark.Mark>
} = /* @__PURE__ */ Function.dual(2, (picture: Picture, part: string): ReadonlyArray<Mark.Mark> => {
  const word = wordOf(part)
  return picture.marks.filter((mark) => word.test(mark.id))
})

/**
 * A mark's outline as drawn: its points, curves cut short, its turn and scale applied.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const outline = (mark: Mark.Mark): ReadonlyArray<Point> => runsOf(mark).flat()

const boxOfPoints = (points: ReadonlyArray<Point>): Box | undefined => {
  if (points.length === 0) return undefined
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const p of points) {
    if (p.x < x0) x0 = p.x
    if (p.y < y0) y0 = p.y
    if (p.x > x1) x1 = p.x
    if (p.y > y1) y1 = p.y
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

/**
 * The box a part is drawn in, its outline's, or none where nothing draws it.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const boxOf: {
  (part: string): (picture: Picture) => Box | undefined
  (picture: Picture, part: string): Box | undefined
} = /* @__PURE__ */ Function.dual(2, (picture: Picture, part: string): Box | undefined => boxOfPoints(marksOf(picture, part).flatMap(outline)))

/**
 * Where a mark puts a point held at these fractions of its own box, before its turn and scale: a drag's grab.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const pointIn: {
  (anchor: Point): (mark: Mark.Mark) => Point
  (mark: Mark.Mark, anchor: Point): Point
} = /* @__PURE__ */ Function.dual(2, (mark: Mark.Mark, anchor: Point): Point => {
  const box = Mark.shapeBox(mark.shape)
  return Mark.place(mark, { x: box.x + box.width * anchor.x, y: box.y + box.height * anchor.y })
})

/**
 * A part's point at fractions of it: the mark with the part's id, held as a drag holds it, at fractions of its own
 * box; or, where no mark has that id, the box the marks naming it as a word are drawn in, at fractions of that. None
 * where nothing draws it.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const pointOf: {
  (part: string, anchor: Point): (picture: Picture) => Point | undefined
  (picture: Picture, part: string, anchor: Point): Point | undefined
} = /* @__PURE__ */ Function.dual(3, (picture: Picture, part: string, anchor: Point): Point | undefined => {
  const mark = picture.marks.find((each) => each.id === part)
  if (mark !== undefined) return pointIn(mark, anchor)
  const box = boxOf(picture, part)
  return box === undefined ? undefined : { x: box.x + box.width * anchor.x, y: box.y + box.height * anchor.y }
})

const MIDDLE: Point = { x: 0.5, y: 0.5 }

/**
 * A point against where it should be: Reach's reading, two residuals, across and down, and the distance. A drag's gap
 * is this reading of its grabbed point against the pointer.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const reach = (point: Point, at: Point, within = 1): Read => {
  const [dx, dy] = [point.x - at.x, point.y - at.y]
  const error = Math.hypot(dx, dy)
  return { residuals: [dx, dy], error, within, what: `${tenth(error)} px from ${tenth(at.x)}, ${tenth(at.y)}` }
}

/**
 * A touch the way it goes: how far short of the target's near side the part's furthest point is, how far beside it,
 * and how much less than `bite` of the target's span across the part covers.
 */
const touchAlong = (points: ReadonlyArray<Point>, target: Box, toward: Point, within: number, bite: number): Readonly<{ gap: number; beside: number; slack: number }> => {
  const length = Math.hypot(toward.x, toward.y) || 1
  const [ux, uy] = [toward.x / length, toward.y / length]
  const along = (p: Point): number => p.x * ux + p.y * uy
  const across = (p: Point): number => -p.x * uy + p.y * ux
  const corners = [{ x: target.x, y: target.y }, { x: target.x + target.width, y: target.y }, { x: target.x, y: target.y + target.height }, { x: target.x + target.width, y: target.y + target.height }]
  const near = Math.min(...corners.map(along))
  const [lo, hi] = [Math.min(...corners.map(across)) - within, Math.max(...corners.map(across)) + within]
  const spans = points.map(across)
  // How much of the target the part covers across, less than nothing by how far apart they are, so a search has a
  // slope to follow from beside it.
  const covered = Math.min(hi - within, Math.max(...spans)) - Math.max(lo + within, Math.min(...spans))
  const slack = bite <= 0 ? 0 : Math.max(0, Math.min(bite, hi - lo - 2 * within) - covered)
  let best: Point | undefined
  let furthest: Point | undefined
  for (const p of points) {
    if (furthest === undefined || along(p) > along(furthest)) furthest = p
    if (across(p) >= lo && across(p) <= hi && (best === undefined || along(p) > along(best))) best = p
  }
  if (best !== undefined) return { gap: near - along(best), beside: 0, slack }
  if (furthest === undefined) return { gap: NOT_DRAWN, beside: NOT_DRAWN, slack }
  const side = across(furthest)
  return { gap: near - along(furthest), beside: side < lo ? lo - side : side - hi, slack }
}

/**
 * How many residuals a goal's reading gives, wherever its part is drawn: what a search sizes the list it drives to
 * zero by.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const countOf = (goal: Goal): number =>
  Match.valueTags(goal, {
    Touch: (touch) => (touch.toward === undefined ? 1 : 3),
    Reach: () => 2,
    InView: () => 4,
    Share: () => 1
  })

const unread = (goal: Goal, within: number, what: string): Read => ({ residuals: Array.from({ length: countOf(goal) }, () => NOT_DRAWN), error: Infinity, within, what })

/**
 * One goal read off a drawing, with its residuals. A part nothing draws misses by infinitely much.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const readOne = (goal: Goal, picture: Picture, room: Room = picture): Read =>
  Match.valueTags(goal, {
    Touch: (touch) => {
      const within = touch.within ?? 1
      // A part never holds the marks it touches: a target whose id has the part's name as a word, as a knob
      // `design:body.w` has `body`, isn't read as the part.
      const on = typeof touch.on === "string" ? marksOf(picture, touch.on) : []
      const marks = marksOf(picture, touch.part).filter((mark) => !on.includes(mark))
      const target = typeof touch.on === "string" ? boxOf(picture, touch.on) : touch.on
      const named = typeof touch.on === "string" ? touch.on : isBox(touch.on) ? `${tenth(touch.on.x)}, ${tenth(touch.on.y)}, ${tenth(touch.on.width)} by ${tenth(touch.on.height)}` : `${tenth(touch.on.x)}, ${tenth(touch.on.y)}`
      if (marks.length === 0) return unread(touch, within, `nothing draws ${touch.part}`)
      if (target === undefined) return unread(touch, within, `nothing draws ${named}`)
      if (touch.toward !== undefined) {
        const box = isBox(target) ? target : { ...target, width: 0, height: 0 }
        const { gap, beside, slack } = touchAlong(marks.flatMap(outline), box, touch.toward, within, touch.bite ?? 0)
        const error = Math.max(Math.abs(gap), beside, slack)
        const way = gap > 0 ? "short of" : "through"
        const bites = slack > 0 ? ` and ${tenth(slack)} px short of biting it` : beside > 0 ? ` and ${tenth(beside)} px beside it` : ""
        return { residuals: [gap, beside, slack], error, within, what: `${touch.part} is ${tenth(Math.abs(gap))} px ${way} ${named}${bites}` }
      }
      let near = Infinity
      for (const mark of marks) near = Math.min(near, nearestOf(mark, target)?.distance ?? Infinity)
      return Number.isFinite(near) ? { residuals: [near], error: near, within, what: `${touch.part} is ${tenth(near)} px from ${named}` } : unread(touch, within, `nothing draws ${touch.part}`)
    },
    Reach: (reachGoal) => {
      const within = reachGoal.within ?? 1
      const point = pointOf(picture, reachGoal.part, reachGoal.anchor ?? MIDDLE)
      if (point === undefined) return unread(reachGoal, within, `nothing draws ${reachGoal.part}`)
      const at = typeof reachGoal.at === "string" ? pointOf(picture, reachGoal.at, MIDDLE) : reachGoal.at
      if (at === undefined) return unread(reachGoal, within, `nothing draws ${reachGoal.at}`)
      const read = reach(point, at, within)
      return { ...read, what: `${reachGoal.part} is ${typeof reachGoal.at === "string" ? `${tenth(read.error)} px from ${reachGoal.at}` : read.what}` }
    },
    InView: (view) => {
      const pad = view.pad ?? 0
      const box = boxOfPoints(view.parts.flatMap((part) => marksOf(picture, part).flatMap(outline)))
      if (box === undefined) return { residuals: [0, 0, 0, 0], error: 0, within: 0.5, what: `nothing draws ${view.parts.join(", ")}` }
      const out = [Math.max(0, pad - box.x), Math.max(0, box.x + box.width - (room.width - pad)), Math.max(0, pad - box.y), Math.max(0, box.y + box.height - (room.height - pad))]
      const error = Math.max(...out)
      return { residuals: out, error, within: 0.5, what: error <= 0.5 ? `${view.parts.join(", ")} in view` : `${view.parts.join(", ")} ${tenth(error)} px out of view` }
    },
    Share: (share) => {
      const within = (share.within ?? 0.05) * room.height
      const box = boxOf(picture, share.part)
      if (box === undefined) return unread(share, within, `nothing draws ${share.part}`)
      const off = box.height - share.of * room.height
      const past = Math.abs(off) <= within ? 0 : off - Math.sign(off) * within
      return { residuals: [past], error: Math.abs(off), within, what: `${share.part} is ${(box.height / room.height).toFixed(2)} of the room's height` }
    }
  })

/**
 * Each goal read off a drawing, in the room it is shown in: the picture's own size where none is given.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const read = (goals: ReadonlyArray<Goal>, picture: Picture, room: Room = picture): ReadonlyArray<Reading> =>
  goals.map((goal, index) => {
    const each = readOne(goal, picture, room)
    return { goal: index, error: each.error, within: each.within, met: each.error <= each.within + 1e-9, what: each.what }
  })

/**
 * Goals' residuals off a drawing, each weighed by its goal's weight: the list a search drives to zero. Undefined where
 * a part a goal reads isn't drawn.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const residualsOf = (goals: ReadonlyArray<Goal>, picture: Picture, room: Room = picture): ReadonlyArray<number> | undefined => {
  const out: Array<number> = []
  for (const goal of goals) {
    const each = readOne(goal, picture, room)
    if (!Number.isFinite(each.error)) return undefined
    for (const residual of each.residuals) out.push(residual * (goal.weight ?? 1))
  }
  return out
}

/**
 * Goals read off a drawing and weighed as one: each reading, how far they are missed past their limits in all (`miss`),
 * their errors in all (`error`), each times its goal's weight, a part not drawn counted as 10,000 px, and the number a
 * search keeps the least of (`score`): the miss, with a thousandth of the error to choose between states that meet
 * the goals alike.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Score = Readonly<{ readings: ReadonlyArray<Reading>; miss: number; error: number; score: number }>

/**
 * Goals read off a drawing and weighed as one, in the room it is shown in: the picture's own size where none is given.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const scoreOf = (goals: ReadonlyArray<Goal>, picture: Picture, room: Room = picture): Score => {
  const readings = read(goals, picture, room)
  const weightOf = (index: number): number => goals[index]?.weight ?? 1
  const miss = readings.reduce((sum, each) => sum + weightOf(each.goal) * Math.max(0, each.error - each.within), 0)
  const error = readings.reduce((sum, each) => sum + weightOf(each.goal) * (Number.isFinite(each.error) ? each.error : NOT_DRAWN), 0)
  return { readings, miss, error, score: miss + 1e-3 * error }
}
