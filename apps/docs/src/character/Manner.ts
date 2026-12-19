/**
 * How the character goes from one state to the next (DESIGN-3 §6, §19): each fact's move as key states and joins,
 * from the state it is in to the one `update` says. It travels by the fact's `by` (`Manner.by`): a roll on a
 * critically damped spring that keeps the velocity it was handed, a hop on an arc under gravity (`Mix.arc`), a zip
 * into a line that snaps back (`Mix.spring`). A grip hops onto a part, a carry rolls what it grips to where it drops,
 * a point reaches, a trace runs along its line, a morph becomes a shape, a split and a merge go to and from pieces,
 * words talk, a reaction bounces, a drawing is built part by part. What it did last is let go first: an arm drawn
 * back, a shape given up. Its face blends on a layer of its own (`Manner.alongside`). Reduced motion is a second
 * manner over the same states and moments: a fade out where it was and in where it lands, and gestures held still.
 */
import * as Manner from "effect-diagram/Manner"
import * as Mix from "effect-diagram/Mix"
import * as Move from "effect-diagram/Move"
import * as Page from "effect-diagram/Page"
import * as Scene from "effect-diagram/Scene"
import type * as Script from "effect-diagram/Script"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Optic from "effect/Optic"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Geo from "./Geometry.ts"
import { BODY, Fact, standOf, type State, State as StateSchema } from "./State.ts"

type Key = Move.Key<State>
type Keys = ReadonlyArray<Key>
type Join = Mix.Join<State>
type Point = Page.Point

const { R } = Geo
const mixer = Mix.fromSchema(StateSchema)
const ease = Mix.join(mixer)
const linear = Mix.join(mixer, "linear")
const easeOut = Mix.join(mixer, "ease-out")
/** A spring into the key from rest, whatever the key before ended with: it rings past the key and settles on it. */
const settle = (frequency: number, damping: number): Join => Mix.spring(mixer, { frequency, damping, carries: false })

/** A key `length` ms after the one before; with none, as long as its join says. */
const key = (state: State, length: number | undefined, join?: Join, name?: string, point?: string): Key =>
  Move.key(state, { length: length === undefined ? undefined : Math.max(0, length), join, name, point })
const clamp = (v: number, minimum: number, maximum: number): number => Number.clamp(v, { minimum, maximum })
const deg = (y: number, x: number): number => (Math.atan2(y, x) * 180) / Math.PI
const shaped = (s: State, body: Partial<State["body"]>): State => ({ ...s, body: { ...s.body, ...body } })
const placed = (s: State, at: Point): State => ({ ...s, at })
const FADE = 150

// THE JOINS ----------------------------------------------------------------------------------------------------------

const pointMixer = Mix.fromSchema(Page.Point)

/** Where a join over the head's point puts it at `share`, and a hundredth of the way on. */
const twoAt = (join: Mix.Join<Point>, from: State, to: State, p: Mix.Progress<State>) =>
  Effect.zipWith(
    join.at(from.at, to.at, { share: p.share, length: p.length, velocity: p.velocity.at }),
    join.at(from.at, to.at, { share: Math.min(1, p.share + 0.01), length: p.length, velocity: p.velocity.at }),
    (a, b) => ({
      a,
      v: { x: (b.x - a.x) / (Duration.toMillis(p.length) / 1e5), y: (b.y - a.y) / (Duration.toMillis(p.length) / 1e5) }
    })
  )

/**
 * A roll: a critically damped spring from the velocity handed in, squashed and looking along its way, turning to
 * `spin`. It takes until it is within 0.8 px of where it goes, and 60 ms more, at most `cap`.
 */
const rolling = (frequency: number, spin: number, cap: number): Join => {
  const spring = Mix.spring(pointMixer, { frequency, damping: 1, within: 0.8 })
  return {
    carries: true,
    length: (from, to) => Move.length(Math.min(cap, Duration.toMillis(spring.length(from.at, to.at).natural) + 60)),
    at: (from, to, p) =>
      p.share >= 1 ? Effect.succeed(to) : Effect.map(twoAt(spring, from, to, p), ({ a, v }) => {
        const base = mixer.mix(from, to, p.share)
        const speed = Math.hypot(v.x, v.y)
        const span = to.at.x - from.at.x
        return shaped(placed(base, a), {
          squash: Math.min(0.16, speed / 5000),
          axis: speed < 1 ? base.body.axis : deg(v.y, v.x),
          look: speed < 1 ? { x: 0, y: 0 } : { x: v.x / speed, y: v.y / speed },
          spin: from.body.spin + (spin - from.body.spin) * (Math.abs(span) < 1 ? p.share : (a.x - from.at.x) / span)
        })
      })
  }
}

/** A hop's flight: across and up and down on an arc under gravity, stretched along its way. */
const flight = (gravity: number): Join => {
  const arc = Mix.arc(gravity)
  return {
    carries: false,
    at: (from, to, p) =>
      p.share >= 1 ?
        Effect.succeed(to) :
        Effect.map(twoAt(arc, from, to, p), ({ a, v }) =>
          shaped(placed(mixer.mix(from, to, p.share), a), {
            squash: 0.18 * Math.sin(Math.PI * p.share),
            axis: deg(v.y, v.x)
          }))
  }
}

/** Alive while it holds `t` ms into a move or a hold: a breath and blinks, its mouth while it talks, pieces bobbing. */
export const alive = (s: State, t: number, phase: number): State => {
  if (s.apart > 0.99) {
    return {
      ...s,
      pieces: Array.map(s.pieces, (p, i) => ({ x: p.x, y: p.y - 1.5 * Math.sin((t / 900 + i / 3) * 2 * Math.PI) }))
    }
  }
  const at = (t + phase * 3100) % 3100
  const blink = at < 60 ? at / 60 : at < 120 ? (120 - at) / 60 : 0
  const still = s.body.length < 0.5 && s.morph < 0.01 && s.path.length === 0
  return shaped(s, {
    blink: Math.max(s.body.blink, blink),
    jaw: s.body.talk > 0 ? 0.25 + 0.35 * Math.abs(Math.sin((t / 1000) * Math.PI * 5)) : s.body.jaw,
    squash: still ? s.body.squash - 0.03 * (1 - Math.cos((t / 2600) * 2 * Math.PI)) : s.body.squash
  })
}

/** A plain blend that keeps the character alive, `offset` ms into its move. */
const living = (offset: number): Join => ({
  carries: false,
  at: (from, to, p) =>
    Effect.map(linear.at(from, to, p), (s) => alive(s, offset + p.share * Duration.toMillis(p.length), 0))
})

// THE WAYS -----------------------------------------------------------------------------------------------------------

/** A roll, to arrive (or, carrying what it grips, to let go where the drop lands): its face turned a whole turn. */
const roll = (u: State, to: State, cap = 1600, name = "arrive", point?: string): Keys => {
  const d = Geo.dist(u.at, to.at)
  const f = d > 400 ? 1.9 : 1.6
  const spin = 2 * Math.PI * Math.round((u.body.spin + (to.at.x - u.at.x) / R) / (2 * Math.PI))
  return [key(to, undefined, rolling(f, spin, cap), name, point)]
}

const hop = (u: State, to: State, slam: boolean, name: string, point?: string): Keys => {
  const d = Geo.dist(u.at, to.at)
  const air = clamp(300 + d * 0.45, 320, slam ? 700 : 1000)
  const lift = clamp(30 + d * 0.2, 30, slam ? 160 : 120)
  const landing = shaped(to, { squash: slam ? -0.5 : -0.32, axis: 90 })
  return [
    key(shaped(u, { squash: -0.25, axis: 90 }), 100, easeOut),
    key(landing, air, flight((8 * lift) / (air / 1000) ** 2), name, point),
    key(to, slam ? 300 : 220, settle(4, 0.45))
  ]
}

/** How far the head goes from one state to the next. */
const apart = (a: State, b: State): number => Geo.dist(a.at, b.at)

/** A zip's stretch into a line: 120 ms, and 0.3 ms more a px, between 150 and 600. */
const zipping = Mix.paced(ease, { distance: apart, speed: 1000 / 0.3, base: 120, least: 150, most: 600 })

const zip = (u: State, to: State): Keys => {
  const d = Geo.dist(u.at, to.at)
  const line = shaped(to, { length: d, axis: deg(to.at.y - u.at.y, to.at.x - u.at.x) })
  return [
    key(line, undefined, zipping),
    key(shaped(line, { length: 0 }), 260, settle(3.2, 0.7), "arrive"),
    key(to, 0)
  ]
}

const moveOf = (from: State, keys: Keys): Move.Move<State> =>
  Array.isReadonlyArrayNonEmpty(keys) ? Move.make(from, keys) : Move.still(from)
const way = (f: (u: State, to: State) => Keys): Manner.Manner<State> => (from, to) =>
  Effect.succeed(moveOf(from, f(from, to)))

/** The ways an arrival travels, by its fact's `by`: a roll unless asked. */
const travel = Manner.by(
  { roll: way(roll), hop: way((u, to) => hop(u, to, false, "touchdown")), zip: way(zip) },
  way(roll)
)

// THE ACTS -----------------------------------------------------------------------------------------------------------

/** A point: up to where it reaches from, then the body stretched into an arrow, its tip on the part. */
const point = (u: State, to: State): Keys => {
  const stand = { ...to, at: standOf(to), body: BODY }
  const d = Geo.dist(u.at, stand.at)
  return [...(d < 0.5 ? [] : roll(u, stand, d > 150 ? 800 : 500)), key(to, 260, ease, "contact")]
}

/** A stroke along a line: at 450 px a second, between 300 ms and 2 s. */
const stroking = Mix.paced(ease, {
  distance: (_, b) => Math.max(1, Scene.length(Scene.cubicOutline([{ points: b.path, closed: false }]))),
  speed: 450,
  least: 300,
  most: 2000
})

/** A trace: to the line's start, then along it as a stroke that leaves a trail, the trail fading as it ends. */
const trace = (u: State, to: State): Keys => {
  if (!Geo.isOutline(to.path)) return [key(to, 400, ease)]
  const o = Scene.cubicOutline([{ points: to.path, closed: false }])
  const length = Math.max(1, Scene.length(o))
  const p0 = Scene.pointAt(o, { share: 0 }).point
  const on = { ...to, at: p0, head: 0.002, tail: 0, trail: 1, body: { ...to.body, thinning: 0.55 } }
  const span = Math.min(1, (3.6 * R) / length)
  return [
    ...(Geo.dist(u.at, p0) < 2 ? [] : zip(u, placed(u, p0))),
    key(on, 0),
    key({ ...on, at: to.at, head: 1, tail: 1 - span }, undefined, stroking, "lit"),
    key(to, 220, ease)
  ]
}

/** A morph into a shape: 300 ms, and 0.4 ms more a px to the shape's middle, between 350 and 900. */
const morphing = Mix.paced(ease, {
  distance: (a, b) => Geo.dist(a.at, Geo.outlineCentre(Scene.cubicOutline([{ points: b.shape, closed: true }]))),
  speed: 1000 / 0.4,
  base: 300,
  least: 350,
  most: 900
})

/** A morph: the body becomes the part's shape on the way to it. */
const become = (u: State, to: State): Keys => [
  key({ ...u, shape: to.shape, morph: 0 }, 0),
  key(to, undefined, morphing, "become")
]

const farthest = (from: Point, ps: ReadonlyArray<Point>): number =>
  Array.reduce(ps, 0, (m, p) => Math.max(m, Geo.dist(from, p)))

/** Pieces flying apart: 400 ms, and 0.5 ms more a px to the farthest, between 500 and 1200. */
const splitting = Mix.paced(ease, {
  distance: (a, b) => farthest(a.at, b.pieces),
  speed: 2000,
  base: 400,
  least: 500,
  most: 1200
})

const split = (u: State, to: State): Keys => [
  key({ ...u, pieces: to.pieces, apart: 0 }, 0),
  key(to, undefined, splitting, "apart")
]

/** Pieces gathering: 400 ms, and 0.5 ms more a px from the farthest, between 500 and 900. */
const gathering = Mix.paced(ease, {
  distance: (a, b) => farthest(b.at, a.pieces),
  speed: 2000,
  base: 400,
  least: 500,
  most: 900
})

/** A merge: the pieces gather where it ends, small, and the body swells back. */
const merge = (u: State, to: State): Keys => [
  key(
    { ...shaped(to, { radius: 0.35 * R }), pieces: u.pieces, apart: 0 },
    u.apart > 0 ? undefined : 0,
    gathering,
    "gather"
  ),
  key(to, 260, settle(3.4, 0.55), "whole")
]

/** Words: the mouth moving for most of the time they are read in, then still. */
const say = (to: State, text: string): Keys => {
  const length = Math.min(7000, 900 + 45 * text.length)
  const talking = shaped(to, { talk: 1 })
  return [
    key(talking, 80, living(0)),
    key(talking, 0.7 * length - 160, living(80)),
    key(to, 80, living(0.7 * length - 80)),
    key(to, 0.3 * length, living(0.7 * length))
  ]
}

const bounce = (to: State, squash: number, dy = 0): State =>
  shaped(placed(to, { x: to.at.x, y: to.at.y + dy }), { squash, axis: 90 })

const react = (to: State, kind: "cheer" | "shrug" | "nod" | "bonk"): Keys => {
  switch (kind) {
    case "cheer":
      return [key(bounce(to, 0.2, -34), 281, ease), key(to, 281, ease), key(to, 338, living(562))]
    case "shrug":
      return [key(bounce(to, -0.08), 400, ease), key(to, 400, ease)]
    case "nod":
      return [
        key(bounce(to, -0.15), 175, ease),
        key(to, 175, ease),
        key(bounce(to, -0.15), 175, ease),
        key(to, 175, ease)
      ]
    case "bonk":
      return [key(bounce(to, -0.5), 0), key(to, 1000, settle(3.6, 0.3))]
  }
}

/** An edit lands with a nod: the page changes at its lowest point, `apply`. */
const edit = (to: State): Keys => [
  key(bounce(to, -0.15), 130, ease),
  key(to, 130, ease, "apply"),
  key(bounce(to, -0.15), 220, ease),
  key(to, 220, ease)
]

/** A look: the eyes turn, the body leaning toward a part. */
const look = (to: State, lean: boolean): Keys => [
  key(lean ? shaped(to, { squash: 0.07, axis: deg(to.body.look.y, to.body.look.x) }) : to, 250, ease),
  key(to, 150, ease)
]

/**
 * A drawing built part by part (R-CHAR-30, 31), its layout holding still: to its first part, then each in reading
 * order, a node landed on and an edge run along; each one's moment `shown <part>` is when the page shows it. A long
 * drawing goes faster, to fit its budget.
 */
const build = (u: State, to: State, f: Extract<Fact, { readonly _tag: "Drew" }>) =>
  Effect.gen(function*() {
    const snapshot = yield* Geo.now
    const shapes = yield* Effect.forEach(f.parts, (p) => Geo.part(snapshot, p), { concurrency: 1 })
    const lengths = Array.map(shapes, (s) =>
      Geo.isLine(s) ? 120 + Math.min(900, Scene.length(Geo.outlineOf(s)) / 0.6) : 460)
    const k = Math.min(1, f.budget / Math.max(1, Number.sumAll(lengths)))
    const first = shapes[0]
    const begin = first === undefined ? u.at : Geo.seat(first.box)
    const parts = Array.flatMap(shapes, (s, i): Keys => {
      const name = `shown ${f.parts[i] ?? ""}`
      const length = lengths[i] ?? 0
      if (!Geo.isLine(s)) {
        const at = placed(u, Geo.seat(s.box))
        return [
          key(shaped(at, { squash: -0.12, axis: 90 }), 70 * k, ease),
          key(at, 70 * k, ease),
          key(at, (length - 140) * k, living(0), name)
        ]
      }
      const o = Geo.outlineOf(s)
      const p0 = Scene.pointAt(o, { share: 0 }).point
      const p1 = Scene.pointAt(o, { share: 1 }).point
      const on = { ...placed(u, p0), path: o.contours[0]?.points ?? [], trail: 1 }
      return [
        key(placed(u, p0), 120 * k, ease),
        key(on, 0),
        key({ ...on, at: p1, head: 1, tail: 1 }, (length - 120) * k, ease, name),
        key(placed(u, p1), 0)
      ]
    })
    return [
      ...(first === undefined ? [] : roll(u, placed(u, begin), 600)),
      key(placed(u, begin), 0, undefined, "begin"),
      ...parts,
      key(to, 200, ease)
    ]
  })

const acts = (
  u: State,
  to: State,
  act: Fact,
  room: Manner.Room
): Effect.Effect<Keys, Script.ScriptError, Page.Page> =>
  Fact.match(act, {
    Arrived: () => Effect.map(travel(u, to, room), (m): Keys => m.keys),
    Pressed: () => Effect.succeed(hop(u, to, true, "contact")),
    Held: () => Effect.succeed(hop(u, to, false, "grip", "grip")),
    Dropped: () => Effect.succeed(roll(u, to, 2400, "release", "grip")),
    Posed: (p) => Effect.succeed(p.name === "look" ? look(to, p.toward !== undefined) : [key(to, 200, ease)]),
    Hovered: () => Effect.succeed(point(u, to)),
    Traced: () => Effect.succeed(trace(u, to)),
    Became: () => Effect.succeed(become(u, to)),
    Split: () => Effect.succeed(split(u, to)),
    Merged: () => Effect.succeed(merge(u, to)),
    Said: (s) => Effect.succeed(say(to, s.text)),
    Waited: (w) => Effect.succeed([key(to, w.ms, living(0))]),
    Reacted: (r) => Effect.succeed(react(to, r.kind)),
    Drew: (d) => build(u, to, d),
    Edited: () => Effect.succeed(edit(to))
  })

// LETTING GO, AND REDUCED --------------------------------------------------------------------------------------------

/** What it did last, let go: words dropped, an arm drawn back, a shape given up, a line left. */
const unwind = (from: State, all: boolean): { readonly keys: Keys; readonly state: State } => {
  const keys: Array<Key> = []
  let s = from
  const then = (next: State, length = 0, join?: Join): void => {
    s = next
    keys.push(key(next, length, join))
  }
  if (s.words !== "") then({ ...s, words: "" })
  if (all && (s.body.length > 0.5 || s.body.arrow > 0.01)) {
    then(shaped(placed(s, standOf(s)), { length: 0, arrow: 0, look: { x: 0, y: 0 } }), 420, settle(3, 0.45))
  }
  if (all && s.morph > 0.001) {
    then({ ...s, morph: 0 }, 300, settle(3, 0.6))
    then({ ...s, shape: [] })
  }
  if (all && s.path.length > 0) then({ ...s, path: [], head: 0, tail: 0, trail: 0 })
  return { keys, state: s }
}

/** The moments a move arrives at: where a reduced move shows the character again. */
const ARRIVALS = new Set(["arrive", "touchdown", "contact", "grip", "release", "become", "apart", "whole", "lit"])

/** A key's state held still where the move ends: only its words, its mouth and its eyes move. */
const calm = (s: State, to: State): State => ({
  ...to,
  words: s.words,
  body: { ...to.body, talk: s.body.talk, jaw: s.body.jaw, look: s.body.look }
})

type Mark = { readonly time: number; readonly state: State; readonly name?: string | undefined }

/**
 * A move reduced: every moment at its time, the character fading out where it was, hidden, and fading in where it
 * arrives by the arrival's time, then held still. A gesture arrives where it starts.
 */
const fade = (from: State, to: State, keys: Keys, arrive: number): Keys => {
  const ends: Array<number> = []
  for (const k of keys) ends.push((ends.at(-1) ?? 0) + Duration.toMillis(k.length.natural))
  const at = ends[arrive] ?? ends.at(-1) ?? 0
  const f = Math.min(FADE, at / 2)
  const target = calm(keys[arrive]?.state ?? to, to)
  const seen = (s: State, opacity: number): State => shaped(s, { opacity: s.body.opacity * clamp(opacity, 0, 1) })
  const shown = (time: number): State =>
    time < at - f
      ? seen(from, 1 - time / f)
      : seen(target, Option.getOrElse(Number.divide(time - at + f, f), () => 1))
  const turns: ReadonlyArray<Mark> = at > 0
    ? [
      { time: f, state: seen(from, 0) },
      { time: at - f, state: seen(from, 0) },
      { time: at - f, state: seen(target, 0) },
      { time: at, state: target }
    ]
    : []
  const own = Array.map(keys, (k, i): Mark => {
    const time = ends[i] ?? 0
    return { time, state: time > at ? calm(k.state, to) : shown(time), name: Option.getOrUndefined(k.name) }
  })
  const marks = Array.sort([...turns, ...own], Order.mapInput(Number.Order, (m: Mark) => m.time))
  return Array.map(
    marks,
    (m, i) => Move.key(m.state, { length: Math.max(0, m.time - (marks[i - 1]?.time ?? 0)), join: linear, name: m.name })
  )
}

/** Whether a fact is a wait: the character holds where it is. */
const isWaited = /*#__PURE__*/ Fact.isAnyOf(["Waited"])

/** The character's moves, in full motion or reduced, with its face on a layer of its own. */
export const manner = (reduced: boolean): Manner.Manner<State> =>
  Manner.alongside(
    (from, to, room) =>
      Effect.gen(function*() {
        const act = to.act
        const back = unwind(from, act === undefined || !isWaited(act))
        const own = act === undefined ? [key(to, 400, ease)] : yield* acts(back.state, to, act, room)
        const keys: Keys = [key(from, 0, undefined, "leave"), ...back.keys, ...own]
        if (!reduced) return moveOf(from, keys)
        const named = Array.findLastIndex(keys, (k) => Option.exists(k.name, (n) => ARRIVALS.has(n)))
        const moved = Geo.dist(back.state.at, to.at) > 0.5 || back.state.apart !== to.apart
        const arrive = Option.getOrElse(named, () => (moved ? keys.length - 1 : back.keys.length))
        // Faded over the move as made, every key at the length its join says.
        return moveOf(from, fade(from, to, moveOf(from, keys).keys, arrive))
      }),
    Optic.id<State>().key("face"),
    { name: "face" }
  )
