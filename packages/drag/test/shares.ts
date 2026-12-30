/**
 * The shares a `Drag.between` weighs its states by, read off the join it hands them to: a dot blended between places,
 * each guessed where it is drawn. And two ways to work shares out that know nothing of triangles.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"

type Point = Scene.Point
export type Shares = ReadonlyArray<number>
export type Interpolation = "delaunay" | "natural-neighbor"

/** A dot at a place: one of the blend's by its number, or (-1) one a join made. */
interface Dot {
  readonly n: number
  readonly at: Point
}

/** The dot drawn, 10 × 10 about its place. */
const drawn = ({ at }: Dot): Scene.Scene => ({
  ...Scene.empty(400, 300),
  marks: [{ _tag: "Rect", id: "dot", part: "dot", role: "node", x: at.x - 5, y: at.y - 5, width: 10, height: 10 }]
})

/**
 * How much of each place a blend of them shows with the pointer at each of `points` in turn, in the places' order. The
 * drag first rests among them till every place has come in. `guesses` says where a place is expected, if not where it is.
 */
export const sharesAt = (
  places: ReadonlyArray<Point>,
  points: ReadonlyArray<Point>,
  options?: { readonly interpolation?: Interpolation | undefined; readonly guesses?: ReadonlyArray<Point> }
): Effect.Effect<ReadonlyArray<Shares>> =>
  Effect.scoped(Effect.gen(function*() {
    let told: ReadonlyArray<readonly [Dot, number]> = []
    const target = Drag.target<Dot>({
      render: drawn,
      specAt: () =>
        Drag.between(
          Array.map(places, (at, n) => Drag.state<Dot>({ n, at }, { guess: options?.guesses?.[n] ?? at })),
          {
            interpolation: options?.interpolation,
            join: (_, weighted) => {
              told = weighted
              return { n: -1, at: { x: 395, y: 295 } }
            }
          }
        ),
      keyOf: (dot) => `${dot.n}`
    })
    const from = { x: 390, y: 5 }
    const s = yield* Drag.start(target, {
      state: { n: -2, at: from },
      scene: drawn({ n: -2, at: from }),
      part: "dot",
      pointer: Drag.sample(from, 0, 0)
    })
    yield* s.awaitSettled
    const middle = {
      x: Number.sumAll(Array.map(places, (p) => p.x)) / places.length,
      y: Number.sumAll(Array.map(places, (p) => p.y)) / places.length
    }
    let seq = 0
    const shown = (to: Point) =>
      Effect.gen(function*() {
        seq++
        yield* s.move(Drag.sample(to, seq, 16 * seq))
        yield* s.awaitSettled
        yield* s.latest
        return Array.map(places, (_, n) => Number.sumAll(Array.map(told, ([dot, share]) => (dot.n === n ? share : 0))))
      })
    // Twelve samples at rest are 192 ms, past the 120 a render takes to come in.
    yield* Effect.forEach(Array.replicate(middle, 12), shown, { concurrency: 1, discard: true })
    return yield* Effect.forEach(points, shown, { concurrency: 1 })
  }))

/** The point some shares of places make. */
export const mixOf = (places: ReadonlyArray<Point>, shares: Shares): Point => ({
  x: Number.sumAll(Array.map(places, (p, i) => p.x * (shares[i] ?? 0))),
  y: Number.sumAll(Array.map(places, (p, i) => p.y * (shares[i] ?? 0)))
})

/** The most any share differs between two. */
export const apart = (a: Shares, b: Shares): number =>
  Array.reduce(a, 0, (most, x, i) => Math.max(most, Math.abs(x - (b[i] ?? 0))))

/** The part of a polygon nearer `a` than `b`. */
const nearer = (polygon: ReadonlyArray<Point>, a: Point, b: Point): ReadonlyArray<Point> => {
  const off = (q: Point) => (q.x - a.x) ** 2 + (q.y - a.y) ** 2 - (q.x - b.x) ** 2 - (q.y - b.y) ** 2
  return Array.flatMap(polygon, (u, i) => {
    const v = polygon[(i + 1) % polygon.length] ?? u
    const du = off(u)
    const dv = off(v)
    const cut = du / (du - dv)
    const crossing = du > 0 === dv > 0 ? [] : [{ x: u.x + cut * (v.x - u.x), y: u.y + cut * (v.y - u.y) }]
    return du > 0 ? crossing : [u, ...crossing]
  })
}

const areaOf = (polygon: ReadonlyArray<Point>): number =>
  Math.abs(Number.sumAll(Array.map(polygon, (u, i) => {
    const v = polygon[(i + 1) % polygon.length] ?? u
    return (u.x * v.y - u.y * v.x) / 2
  })))

/** Sibson's shares by their definition: of the ground nearest the point were it a place too, how much was each place's. */
export const sibson = (places: ReadonlyArray<Point>, p: Point): Shares => {
  const far = 1e5
  const box = [{ x: -far, y: -far }, { x: far, y: -far }, { x: far, y: far }, { x: -far, y: far }]
  const cell = Array.reduce(places, box, (left: ReadonlyArray<Point>, q) => nearer(left, p, q))
  const whole = areaOf(cell)
  return Array.map(
    places,
    (k) =>
      areaOf(Array.reduce(places, cell, (left: ReadonlyArray<Point>, q) => (q === k ? left : nearer(left, k, q)))) /
      whole
  )
}
