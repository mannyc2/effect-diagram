/**
 * The docs character as a diagram type (DESIGN-3 §4, §19): its state a Schema (`State.ts`), drawn by `Shapes`, moved
 * on a clock by the facts it takes. `update` says what each fact makes true on the page it reads; its manner
 * (`Manner.ts`) how it gets there, in full motion or reduced; its idle what moves while it holds; `align` which
 * moment of a move a fact's time names. `Diagram.actor` makes the actor a script or a live line moves.
 */
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import type * as Page from "effect-diagram/Page"
import * as Patch from "effect-diagram/Patch"
import * as Scene from "effect-diagram/Scene"
import * as Script from "effect-diagram/Script"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Option from "effect/Option"
import * as Random from "effect/Random"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Geo from "./Geometry.ts"
import { alive, manner } from "./Manner.ts"
import * as Posing from "./Posing.ts"
import * as PosingV1 from "./PosingV1.ts"
import type { Mood } from "./Rig.ts"
import * as Shapes from "./Shapes.ts"
import { Fact, laid, MoodName, rest, start, State, upright, withMood } from "./State.ts"

export { Fact, start, State } from "./State.ts"

/** The shortest reach of a point: the arrowhead (1.7 r) and a little line, so the tip can land on the part. */
const REACH = 1.7 * Geo.R + 12

/** A point at a box: from where it stands, rolling up to 150 px off first when far, or backing off when too close. */
const pointing = (u: State, box: Page.Box): State => {
  const q0 = Geo.nearest(box, u.at)
  const d0 = Geo.dist(u.at, q0)
  const away = (len: number): Page.Point =>
    d0 < 0.5
      ? { x: q0.x, y: q0.y - len }
      : { x: q0.x + ((u.at.x - q0.x) / d0) * len, y: q0.y + ((u.at.y - q0.y) / d0) * len }
  const stand = d0 > 220 ? away(150) : d0 < REACH ? away(REACH) : u.at
  const q = Geo.nearest(box, stand)
  const d = Math.max(1, Geo.dist(stand, q))
  const dir = { x: (q.x - stand.x) / d, y: (q.y - stand.y) / d }
  const length = Math.max(0, d - 1.7 * Geo.R)
  return {
    ...u,
    at: { x: stand.x + dir.x * length, y: stand.y + dir.y * length },
    body: { ...u.body, length, axis: (Math.atan2(dir.y, dir.x) * 180) / Math.PI, arrow: 1, look: dir }
  }
}

const isMood = Schema.is(MoodName)
const MOODS: Readonly<Record<"cheer" | "shrug" | "bonk", Mood>> = { cheer: "happy", shrug: "unsure", bonk: "oops" }

/** Where a part leaves the character: at a line's end, else on the part. */
const endOf = (shape: Page.Shape): Page.Point =>
  Geo.isLine(shape) ? Scene.pointAt(Geo.outlineOf(shape), { share: 1 }).point : Geo.seat(shape.box)

/** What each fact makes true, on the page as it is read. */
export const update = (s: State, fact: Fact): Effect.Effect<State, Script.ScriptError, Page.Page> =>
  Effect.gen(function*() {
    const snapshot = yield* Geo.now
    const part = (name: string) => Geo.part(snapshot, name)
    const parts = (names: ReadonlyArray<string>) => Effect.forEach(names, part, { concurrency: 1 })
    const u: State = { ...rest(s), act: fact }
    const sat = (name: string) => Effect.map(part(name), (p): State => ({ ...u, at: Geo.seat(p.box) }))
    return yield* Fact.match(fact, {
      Arrived: (f) => sat(f.on),
      Pressed: (f) => sat(f.part),
      Held: (f) => sat(f.part),
      Dropped: (f) => sat(Geo.dropKey(f.part, f.into ?? "")),
      Posed: (f): Effect.Effect<State, Script.ScriptError> =>
        isMood(f.name)
          ? Effect.succeed(withMood(u, f.name))
          : f.name !== "look"
          ? Option.match(Record.get(u.poses, f.name), {
            onNone: () => Effect.fail(new Script.UnknownPose({ pose: f.name })),
            onSome: (pose) => Effect.succeed(laid(u, pose))
          })
          : f.toward === undefined
          ? Effect.succeed({ ...u, body: { ...u.body, look: { x: 0, y: 0.35 } } })
          : Effect.map(part(f.toward), (p) => {
            const c = Geo.centre(p.box)
            const d = Math.max(1e-6, Geo.dist(u.at, c))
            return { ...u, body: { ...u.body, look: { x: (c.x - u.at.x) / d, y: (c.y - u.at.y) / d } } }
          }),
      Hovered: (f) => Effect.map(part(f.part), (p) => pointing(upright(u), p.box)),
      Traced: (f) =>
        Effect.map(part(f.part), (p): State => {
          const o = Geo.outlineOf(p)
          return {
            ...upright(u),
            at: Scene.pointAt(o, { share: 1 }).point,
            path: o.contours[0]?.points ?? [],
            head: 1,
            tail: 1,
            trail: 0
          }
        }),
      Became: (f) =>
        Effect.map(part(f.part), (p): State => ({
          ...upright(u),
          at: Geo.seat(p.box),
          shape: Shapes.resample(Geo.outlineOf(p)),
          morph: 1
        })),
      Split: (f) =>
        Effect.map(parts(f.parts), (ps): State => ({
          ...u,
          pieces: Array.map(ps, (p) => Geo.outlineCentre(Geo.outlineOf(p))),
          apart: 1
        })),
      Merged: (f) =>
        f.on === undefined
          ? Effect.succeed<State>({ ...u, pieces: [], apart: 0 })
          : Effect.map(sat(f.on), (m): State => ({ ...m, pieces: [], apart: 0 })),
      Said: (f) => Effect.succeed<State>({ ...(f.mood === undefined ? u : withMood(u, f.mood)), words: f.text }),
      Waited: () => Effect.succeed<State>({ ...s, words: "", act: fact }),
      Reacted: (f) => Effect.succeed(f.kind === "nod" ? u : withMood(u, MOODS[f.kind])),
      Drew: (f) =>
        Effect.map(parts(f.parts), (ps): State => ({
          ...u,
          at: Option.match(Array.last(ps), { onNone: () => u.at, onSome: endOf })
        })),
      Edited: () => Effect.succeed(u)
    })
  })

const MOMENTS: Partial<Record<Fact["_tag"], string>> = {
  Pressed: "contact",
  Held: "grip",
  Dropped: "release",
  Hovered: "contact",
  Became: "become",
  Split: "apart",
  Drew: "begin",
  Edited: "apply"
}

/**
 * Which moment of its move a fact's time names, and the moment its check is made at: a press or a point's contact,
 * a grip, a release, a hop's touchdown, a morph's, a split's, a build's start on its first part, an edit's lowest
 * point; else its end.
 */
export const align = (f: Fact): Option.Option<string> =>
  f._tag === "Arrived"
    ? f.by === "hop" ? Option.some("touchdown") : Option.none()
    : Option.fromNullishOr(MOMENTS[f._tag])

/** What moves while it holds: a breath and blinks (their phase drawn from the hold's seed), pieces bobbing. */
export const idle = (s: State, time: Duration.Duration): Effect.Effect<State> =>
  Effect.map(Random.next, (phase) => alive(s, Duration.toMillis(time), phase))

/**
 * The character's drawing as a diagram type: its Schema, drawn in document px, in its own paint, its body and face
 * named as parts a board poses with its own drags (`Posing.ts`, DESIGN-3 §10).
 */
const Drawn = State.pipe(Diagram.make({
  name: "docs-character",
  drawing: (s: State) => Kernel.done(Posing.drawn(s)),
  draws: ["fill", "stroke", "strokeWidth", "dash"],
  drag: Posing.drag((model, patch) => dropped(model, patch)),
  dragV1: PosingV1.drag((model, patch) => dropped(model, patch)),
  guide: {
    use: "The docs site's character: a blob that tours a page.",
    avoid: "Anything that is not the docs site's own character.",
    example: start({ x: 0, y: 0, width: 1280, height: 800 })
  }
}))

/** A drop's state: its patch on the state it was dragged from, checked by the Schema. */
const dropped = (model: State, patch: Patch.Patch): Option.Option<State> =>
  Result.getSuccess(Patch.apply(Drawn)(model, patch))

/** Its one named point: where it grips what it holds, under its body. */
const points = (s: State) => Effect.succeed(HashMap.make(["grip", { x: s.at.x, y: s.at.y + Geo.HOLD }]))

const motion = (reduced: boolean) => ({ facts: Fact, update, manner: manner(reduced), idle, align, points })

/**
 * The character as a diagram type that moves by its manner: so a board's `between` blends its states by its join
 * (`Diagram.dragTargetV1`), and a face half way between two faces is a face.
 */
export const Character = Drawn.pipe(Diagram.moving(motion(false)))

/** The actor in full motion, and reduced: the same facts, states and moments, each move a fade in reduced. */
export const actors = {
  full: Diagram.actor(Character),
  reduced: Diagram.actor(Drawn.pipe(Diagram.moving(motion(true))))
}
