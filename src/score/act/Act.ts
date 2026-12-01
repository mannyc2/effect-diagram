/**
 * An act as data: what a figure's move does to a page, as plain JSON a page, a test and an agent decode the same
 * way. Each touch of the move (`Touched`), how each thing it touches moves (`TargetPose`), and the short-lived marks it
 * leaves (`Accent`), with what reads them: a pose's point and CSS transform, the poses a frame at a time, and moves
 * played one after another. A move is a pure function of its own time, in seconds, so any frame is had by seeking.
 *
 * @since 0.1.0
 */
import { Function, Number as Num, Predicate, Schema } from "effect"
import { Box as BoxSchema, Point as PointSchema } from "../../internal/score/Schemas.ts"
import type * as Mark from "../../model/Mark.ts"
import type { Box, Point } from "../../model/Mark.ts"
import * as Time from "./Time.ts"

/**
 * How a thing a move touches moves at a time, as a page's element takes it: moved by `dx` and `dy`, scaled by `sx`
 * and `sy`, and turned `rotate` degrees clockwise, each about `origin`, a point of the scene. As CSS writes it:
 * `transform-origin: origin; transform: translate(dx, dy) rotate(rotate) scale(sx, sy)`.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const TargetPose = Schema.Struct({
  t: Schema.Finite.annotate({ description: "When, in seconds" }),
  target: Schema.String.annotate({ description: "The id of what moves" }),
  dx: Schema.Finite,
  dy: Schema.Finite,
  sx: Schema.Finite,
  sy: Schema.Finite,
  rotate: Schema.Finite.annotate({ description: "Degrees, clockwise" }),
  origin: PointSchema
}).annotate({ title: "TargetPose", description: "How a thing a move touches moves at a time" })

/**
 * How a thing a move touches moves at a time.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type TargetPose = typeof TargetPose.Type

/**
 * A thing at rest at a time: not moved, scaled or turned.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const rest = (target: string, t: number, origin: Point): TargetPose => ({ t, target, dx: 0, dy: 0, sx: 1, sy: 1, rotate: 0, origin })

/**
 * Where a point of a thing is once it is posed.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const posed = (pose: TargetPose, point: Point): Point => {
  const q = { x: (point.x - pose.origin.x) * pose.sx, y: (point.y - pose.origin.y) * pose.sy }
  const r = (pose.rotate * Math.PI) / 180
  const [c, s] = [Math.cos(r), Math.sin(r)]
  return { x: pose.origin.x + q.x * c - q.y * s + pose.dx, y: pose.origin.y + q.x * s + q.y * c + pose.dy }
}

/**
 * A pose as CSS writes it on the element: its `transform-origin` and its `transform`.
 *
 * @stability unstable
 * @category conversions
 * @since 0.1.0
 */
export const css = (pose: TargetPose): Readonly<{ transformOrigin: string; transform: string }> => ({
  transformOrigin: `${pose.origin.x}px ${pose.origin.y}px`,
  transform: `translate(${pose.dx}px, ${pose.dy}px) rotate(${pose.rotate}deg) scale(${pose.sx}, ${pose.sy})`
})

/** Whether a pose leaves its thing where it is. */
const still = (pose: TargetPose): boolean => pose.dx === 0 && pose.dy === 0 && pose.sx === 1 && pose.sy === 1 && pose.rotate === 0

/** A mark posed: its shape scaled each way about the pose's origin and moved, and turned about the origin where the move takes it. */
const poseMark = (mark: Mark.Mark, pose: TargetPose): Mark.Mark => {
  const at = (x: number, y: number): Point => ({ x: pose.origin.x + (x - pose.origin.x) * pose.sx + pose.dx, y: pose.origin.y + (y - pose.origin.y) * pose.sy + pose.dy })
  const boxed = <S extends Box>(shape: S): S => {
    const a = at(shape.x, shape.y)
    const b = at(shape.x + shape.width, shape.y + shape.height)
    return { ...shape, x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) }
  }
  const shape = ((): Mark.Shape => {
    const s = mark.shape
    switch (s.type) {
      case "box": {
        const box = boxed(s)
        return s.radius === undefined ? box : { ...box, radius: s.radius * Math.min(Math.abs(pose.sx), Math.abs(pose.sy)) }
      }
      case "text":
        return boxed(s)
      case "ellipse": {
        const c = at(s.cx, s.cy)
        return { ...s, cx: c.x, cy: c.y, rx: s.rx * Math.abs(pose.sx), ry: s.ry * Math.abs(pose.sy) }
      }
      case "path":
        return {
          ...s,
          segments: s.segments.map((segment): Mark.Segment => {
            switch (segment[0]) {
              case "Z":
                return segment
              case "C": {
                const [, x1, y1, x2, y2, x, y] = segment
                const [p1, p2, p] = [at(x1, y1), at(x2, y2), at(x, y)]
                return ["C", p1.x, p1.y, p2.x, p2.y, p.x, p.y]
              }
              default: {
                const p = at(segment[1], segment[2])
                return [segment[0], p.x, p.y]
              }
            }
          })
        }
    }
  })()
  const pivot = { x: pose.origin.x + pose.dx, y: pose.origin.y + pose.dy }
  const own = mark.turn === undefined ? undefined : { ...mark.turn, ...at(mark.turn.x, mark.turn.y) }
  const turn = pose.rotate === 0 ? own : own === undefined ? { angle: pose.rotate, ...pivot } : { ...own, angle: own.angle + pose.rotate }
  return {
    ...mark,
    shape,
    ...(turn === undefined ? {} : { turn }),
    ...(mark.scale === undefined ? {} : { scale: { ...mark.scale, ...at(mark.scale.x, mark.scale.y) } })
  }
}

/**
 * A picture with the things a move touches posed, as a page's elements take `css`: each mark whose thing `targetOf`
 * names, its own id when left out, scaled each way about its pose's origin, moved, and turned about the origin where
 * the move takes it. A box stays a box and an ellipse an ellipse; a path's points go through the scale and the move;
 * words keep their size inside their posed box. A mark of a thing with no pose, or one at rest, is left as it is.
 * Data-first, or in a pipe from the picture.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const pose: {
  (poses: ReadonlyArray<TargetPose>, targetOf?: (mark: Mark.Mark) => string | undefined): (picture: Mark.Picture) => Mark.Picture
  (picture: Mark.Picture, poses: ReadonlyArray<TargetPose>, targetOf?: (mark: Mark.Mark) => string | undefined): Mark.Picture
} = /* @__PURE__ */ Function.dual(
  (args) => Predicate.hasProperty(args[0], "marks"),
  (picture: Mark.Picture, poses: ReadonlyArray<TargetPose>, targetOf: (mark: Mark.Mark) => string | undefined = (mark) => mark.id): Mark.Picture => {
    const byTarget = new Map(poses.filter((each) => !still(each)).map((each) => [each.target, each]))
    if (byTarget.size === 0) return picture
    return {
      ...picture,
      marks: picture.marks.map((mark) => {
        const target = targetOf(mark)
        const found = target === undefined ? undefined : byTarget.get(target)
        return found === undefined ? mark : poseMark(mark, found)
      })
    }
  }
)

/**
 * A touch of a move: when, in seconds; the part of the figure that touches, by the name its rig gives it; what it
 * touches, by its id; the point it touches, in the scene; what the touch is, as `land` or `press`; the way the part
 * leans to it; and the key a page is sent, where it types.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Touched = Schema.Struct({
  t: Schema.Finite.annotate({ description: "When, in seconds" }),
  by: Schema.String.annotate({ description: "The part that touches, by its rig's name" }),
  target: Schema.String.annotate({ description: "What it touches, by its id" }),
  at: PointSchema.annotate({ description: "The point it touches, in the scene" }),
  kind: Schema.String.annotate({ description: "What the touch is, as land or press" }),
  toward: Schema.optional(PointSchema.annotate({ description: "The way the part leans to it" })),
  key: Schema.optional(Schema.String.annotate({ description: "The key a page is sent, where it types" }))
}).annotate({ title: "Touched", description: "A touch of a move" })

/**
 * A touch of a move.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Touched = typeof Touched.Type

/**
 * What an accent is: an impact's `burst`; `dust` thrown up; `speed` lines behind what moves fast; a `word` such as
 * THUMP; a `postmark` ring where a slam lands; `ink`, a tick, a cross or words typed; or a `select`ed box lit up.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Kind = Schema.Literals(["burst", "dust", "speed", "word", "postmark", "ink", "select"]).annotate({ title: "Kind", description: "What an accent is" })

/**
 * What an accent is.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Kind = typeof Kind.Type

/**
 * A short-lived mark of the scene, as each style draws its own: its kind, where, how long it has lived of its `life`
 * in seconds, how big in the scene's pixels, the way it points in radians from the scene's right turning down, its
 * words and its box.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Accent = Schema.Struct({
  kind: Kind,
  at: PointSchema,
  age: Schema.Finite,
  life: Schema.Finite,
  size: Schema.Finite,
  angle: Schema.optional(Schema.Finite),
  text: Schema.optional(Schema.String),
  box: Schema.optional(BoxSchema)
}).annotate({ title: "Accent", description: "A short-lived mark of the scene" })

/**
 * A short-lived mark of the scene.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Accent = typeof Accent.Type

/**
 * An accent in a move's plan: when it starts, in place of its age.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Spark = Readonly<{ kind: Kind; t: number; life: number; at: Point; size: number; angle?: number | undefined; text?: string | undefined; box?: Box | undefined }>

/**
 * The sparks alive at a time, each an accent with its age.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const alive = (sparks: ReadonlyArray<Spark>, t: number): ReadonlyArray<Accent> =>
  sparks.flatMap(({ t: start, ...spark }): ReadonlyArray<Accent> => (t < start || t >= start + spark.life ? [] : [{ ...spark, age: t - start }]))

/**
 * How a style draws each kind of accent: its marks, under an id, from the accent and its share of its life, 0 to 1.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Drawers = Readonly<Record<Kind, (accent: Accent, id: string, p: number) => ReadonlyArray<Mark.Mark>>>

/**
 * Accents drawn by a style's drawers, each under `prefix.index`, its place in the list; only those `keep` takes, so a
 * scene draws words over its figure and the rest under it with the same ids.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const draw = (accents: ReadonlyArray<Accent>, drawers: Drawers, prefix: string, keep: (accent: Accent) => boolean = () => true): ReadonlyArray<Mark.Mark> =>
  accents.flatMap((accent, index) => (keep(accent) ? drawers[accent.kind](accent, `${prefix}.${index}`, accent.life <= 0 ? 1 : Math.min(1, accent.age / accent.life)) : []))

/**
 * Where a figure stands in the scene: the point its anchor is on, and its size there.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Place = Readonly<{ x: number; y: number; scale: number }>

/**
 * A frame of a move: its time; the figure's model; where it stands; the floor under it, where it stands on one; how
 * each thing it touches moves; the accents alive; and how far the whole picture is shaken. A body adds its own,
 * such as what it holds.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Frame<M> = Readonly<{ t: number; model: M; place: Place; floor: number | undefined; targets: ReadonlyArray<TargetPose>; accents: ReadonlyArray<Accent>; shake: Point }>

/**
 * A move: its name and the verb it acts; how long it is and when its main touch is, in seconds; every touch; where it
 * starts and ends; the poses its targets keep once it is over, and the marks it leaves; and its frame at any time,
 * its first before 0 and its last past its length. A body's frames and touches may say more, as `F` and `C`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Move<M, F extends Frame<M> = Frame<M>, C extends Touched = Touched> = Readonly<{
  name: string
  verb: string
  length: number
  contact: number
  contacts: ReadonlyArray<C>
  start: Place
  end: Place
  after: ReadonlyArray<TargetPose>
  marks: ReadonlyArray<Accent>
  at: (t: number) => F
}>

/**
 * Every pose of every target over a move, one per frame at `fps`, as a page's elements take them.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const track = <M, F extends Frame<M>, C extends Touched>(move: Move<M, F, C>, fps = 30): ReadonlyArray<TargetPose> =>
  Array.from({ length: Math.round(move.length * fps) + 1 }, (_, i) => move.at(i / fps).targets).flat()

/** A share of the way, eased in and out. */
const smooth = (x: number): number => {
  const p = Num.clamp(x, { minimum: 0, maximum: 1 })
  return p * p * (3 - 2 * p)
}

/**
 * Moves one after another as one: each starts where the last ended in time, its touches moved to the sequence's time,
 * its first `blend` seconds eased in from the last's final model by `mix`; each target keeps the pose the move that
 * last left it posed gave it until a later move poses it again, and a move posing it on its last frame lets it go
 * unless that move keeps it; and the marks each leaves stay after it.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const seq = <M, F extends Frame<M>, C extends Touched>(moves: readonly [Move<M, F, C>, ...ReadonlyArray<Move<M, F, C>>], mix: (a: M, b: M, p: number) => M, blend = 0.1): Move<M, F, C> => {
  const starts = moves.map((_, index) => moves.slice(0, index).reduce((sum, move) => sum + move.length, 0))
  const total = moves.reduce((sum, move) => sum + move.length, 0)
  const first = moves[0]
  // What each target is left in before each move: a move that poses a target on its last frame lets it go, unless it
  // keeps it in its `after`.
  const left = moves.reduce<ReadonlyArray<ReadonlyMap<string, TargetPose>>>((each, move) => {
    const kept = new Map(each[each.length - 1])
    for (const pose of move.at(move.length).targets) kept.delete(pose.target)
    for (const pose of move.after) kept.set(pose.target, pose)
    return [...each, kept]
  }, [new Map()])
  const keptBefore = (index: number, t: number): ReadonlyArray<TargetPose> => [...(left[index]?.values() ?? [])].map((pose) => ({ ...pose, t }))
  const at = (raw: number): F => {
    const t = Num.clamp(raw, { minimum: 0, maximum: total })
    const index = starts.reduce((found, start, at) => (start <= t ? at : found), 0)
    const move = moves[index] ?? first
    const local = Time.snap(t - (starts[index] ?? 0), move.contacts.map((contact) => contact.t))
    const frame = move.at(local)
    const own = new Set(frame.targets.map((pose) => pose.target))
    const previous = moves[index - 1]
    const model = previous === undefined || local >= blend ? frame.model : mix(previous.at(previous.length).model, frame.model, smooth(local / blend))
    const targets = [...keptBefore(index, t).filter((pose) => !own.has(pose.target)), ...frame.targets.map((pose) => ({ ...pose, t }))]
    return { ...frame, t, model, targets, accents: [...moves.slice(0, index).flatMap((each) => each.marks), ...frame.accents] }
  }
  return {
    name: moves.map((move) => move.name).join(" + "),
    verb: "sequence",
    length: total,
    contact: first.contact,
    contacts: moves.flatMap((move, index) => move.contacts.map((contact) => ({ ...contact, t: contact.t + (starts[index] ?? 0) }))),
    start: first.start,
    end: (moves[moves.length - 1] ?? first).end,
    after: keptBefore(moves.length, total),
    marks: moves.flatMap((move) => move.marks),
    at
  }
}
