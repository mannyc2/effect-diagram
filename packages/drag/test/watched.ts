/**
 * What a feel law does with the pointer, seen from the drag it drives: `Drag.during` is told where the pointer is at
 * each preview it changes, so a law's way shows, on the screen. In px of the screen, at the feel's defaults.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as DragTesting from "@effect-diagram/drag/DragTesting"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { CARD, drawn, HOME, LAMP, type Place, tray } from "./places.ts"

export type Point = Scene.Point

/** For a point a law should have gone to and did not: near nothing. */
export const NOWHERE: Point = { x: Number.NaN, y: Number.NaN }

export interface Sample {
  readonly at: Point
  readonly seq: number
  readonly match: string
}

export interface Watched {
  /** Where the card was pressed. */
  readonly press: Point
  /** Each session's samples past the press's tremor, in order. */
  readonly runs: ReadonlyArray<ReadonlyArray<Sample>>
  readonly checked: number
}

/** A law run on the card dragged from `state` by `spec`, the lamp given a drag of its own by `lamp`. */
export const watch = (
  law: DragTesting.Law,
  zoom: number,
  spec: () => Drag.Spec<Place>,
  options?: { readonly state?: Place; readonly lamp?: Drag.Spec<Place> }
): Effect.Effect<Watched> =>
  Effect.gen(function*() {
    const state = options?.state ?? HOME
    const runs: Array<Array<Sample>> = []
    let press: Point | undefined
    const onScreen = (p: Point): Point => ({ x: p.x * zoom, y: p.y * zoom })
    const target = tray((_, _scene, part, at) => {
      if (part === LAMP) return options?.lamp ?? Drag.closest([])
      if (part !== CARD) return Drag.closest([])
      press ??= onScreen(at)
      return Drag.during(spec(), (scene, { matchId, pointer, pointerSeq }) => {
        const last = runs.at(-1)?.at(-1)
        const sample = { at: onScreen(pointer), seq: pointerSeq, match: matchId }
        if (last === undefined || pointerSeq < last.seq) runs.push([sample])
        else if (pointerSeq > last.seq) runs.at(-1)?.push(sample)
        return scene
      })
    })
    const [result] = yield* DragTesting.feel(target, [{ state, scene: drawn(state) }], {
      laws: [law],
      zoomLevels: [zoom]
    })
    return { press: press ?? { x: 0, y: 0 }, runs, checked: result?.checked ?? -1 }
  })

export const far = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y)

/** The point `d` px from `a` toward `b`. */
export const toward = (a: Point, b: Point, d: number): Point => ({
  x: a.x + ((b.x - a.x) * d) / far(a, b),
  y: a.y + ((b.y - a.y) * d) / far(a, b)
})

export const middle = (points: ReadonlyArray<Point>): Point => ({
  x: Array.reduce(points, 0, (sum, p) => sum + p.x) / points.length,
  y: Array.reduce(points, 0, (sum, p) => sum + p.y) / points.length
})

/** Where the pressed point is, on the screen, at each of some places: as far from the press as the place from the start. */
export const anchorsOf = (
  { press }: Watched,
  places: ReadonlyArray<Place>,
  zoom: number,
  from = HOME
): ReadonlyArray<Point> =>
  Array.map(places, ({ x, y }) => ({ x: press.x + (x - from.x) * zoom, y: press.y + (y - from.y) * zoom }))

/** How far each sample is from the one before it. */
export const steps = (run: ReadonlyArray<Sample>): ReadonlyArray<number> =>
  Array.map(Array.window(run, 2), ([a, b]) => far(a.at, b.at))

/** How many samples a run ends with where its last is. */
export const stillFor = (run: ReadonlyArray<Sample>): number => {
  const end = run.at(-1)
  return end === undefined ? 0 : Array.takeWhile(Array.reverse(run), (s) => far(s.at, end.at) < 1e-9).length
}

/** The first of a run's samples at a point; -1 for none. */
export const whereAt = (run: ReadonlyArray<Sample>, p: Point): number =>
  Option.getOrElse(Array.findFirstIndex(run, (s) => far(s.at, p) < 1e-6), () => -1)

/** Where a run stays: each stretch of `least` samples or more within half a px of its first, and how many. */
export const stays = (
  run: ReadonlyArray<Sample>,
  least: number
): ReadonlyArray<{ readonly at: Point; readonly samples: ReadonlyArray<Sample> }> => {
  const out: Array<Array<Sample>> = []
  for (const sample of run) {
    const group = out.at(-1)
    const first = group?.[0]
    if (group !== undefined && first !== undefined && far(sample.at, first.at) < 0.5) group.push(sample)
    else out.push([sample])
  }
  return Array.flatMap(
    out,
    (samples) => samples[0] === undefined || samples.length < least ? [] : [{ at: samples[0].at, samples }]
  )
}

/** The points a run turns at, its last among them. */
export const turns = (press: Point, run: ReadonlyArray<Sample>): ReadonlyArray<Point> => {
  const way = Array.dedupeAdjacentWith([press, ...Array.map(run, (s) => s.at)], (a, b) => far(a, b) < 1e-9)
  return Array.filter(Array.drop(way, 1), (b, i) => {
    const a = way[i] ?? b
    const c = way[i + 2]
    // Straight on, the two parts add up to the whole.
    return c === undefined || far(a, b) + far(b, c) - far(a, c) > 1e-6
  })
}
