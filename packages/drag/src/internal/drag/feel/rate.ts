/**
 * The rate a continuous drag's frames are held to (spec 04 §4.1 items 3 and 5): how much the listed renders change per
 * screen px of the pointer, at most, any two of them over the distance between their anchors. A mark moves by its box's
 * move and, between two listed renders, by the move of any point of its outline where both draw it of the same contours
 * and points (a box's edge is its outermost point and moves no faster than its fastest point, but a join moving each
 * point straight may move it unevenly, and two renders keep a box it changes between them). It fades by its opacity's
 * change, a whole fade counted as the scene's diagonal. A text two listed renders draw in other words or another face
 * is crossfaded from one to the other, a whole fade of it shown. A frame outruns the rate where some mark moves more
 * than twice what the listed renders move over the pointer's move, and half a px, or fades more than twice what they
 * move or fade: a fade explains no move, and words changing explain a text's fade alone. Plain.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import type { Ctx } from "./context.ts"
import { screenAnchors } from "./look.ts"
import { boxMove, type Drawn, drawnOf, hyp, type Point } from "./space.ts"

/** How much the listed renders change per screen px of the pointer, at most. */
export interface Rate {
  /** Any mark's move: its box's, or a point's of its outline. */
  readonly moves: number
  /** Any mark's fade, a whole fade counted as the scene's diagonal. */
  readonly fades: number
  /** A text's fade, where two listed renders draw it in other words or another face. */
  readonly words: number
}

/** A drawing as a rate is read against it: its marks as drawn, by id, and its texts, by id. */
export interface Frame {
  readonly drawn: ReadonlyMap<string, Drawn>
  readonly texts: ReadonlyMap<string, Scene.Text>
}

/** A scene as a rate is read against it. */
export const frameOf = (scene: Scene.Scene): Frame => {
  const texts = new Map<string, Scene.Text>()
  for (const m of scene.marks) if (m._tag === "Text") texts.set(m.id, m)
  return { drawn: drawnOf(scene), texts }
}

/** An outline as drawn: each contour's points through the mark's whole map, flat (`x0, y0, x1, y1, …`). */
type Points = ReadonlyArray<ReadonlyArray<number>>

/** A mark's outline through its whole map (its transform, its pose, its groups' and the camera's), as drawn. */
const pointsOf = (scene: Scene.Scene, mark: Scene.Mark): Points => {
  const [a, b, c, d, e, f] = Scene.worldTransform(scene, mark)
  return Array.map(Scene.outline(mark).contours, (contour) => {
    const out: Array<number> = []
    for (let i = 0; i + 1 < contour.points.length; i += 2) {
      const [x, y] = [contour.points[i] ?? 0, contour.points[i + 1] ?? 0]
      out.push(a * x + c * y + e, b * x + d * y + f)
    }
    return out
  })
}

/**
 * The most any point of an outline moves from one drawing to the other, along either axis (as a box's edges move):
 * none where the two are not made alike, of other contours or other numbers of points.
 */
const pointsMove = (p: Points, q: Points): Option.Option<number> => {
  if (p.length !== q.length) return Option.none()
  let most = 0
  for (let k = 0; k < p.length; k++) {
    const [a, b] = [p[k] ?? [], q[k] ?? []]
    if (a.length !== b.length) return Option.none()
    for (let i = 0; i < a.length; i++) most = Math.max(most, Math.abs((a[i] ?? 0) - (b[i] ?? 0)))
  }
  return Option.some(most)
}

/** A listed render as a rate is read off it: where the pointer finds it on the screen, its frame, and its outlines. */
interface Listing {
  readonly at: Point
  readonly frame: Frame
  readonly points: ReadonlyMap<string, Points>
}

/** A render the pointer finds at `at`, as a rate is read off it. */
const listingOf = (at: Point, scene: Scene.Scene): Listing => {
  const points = new Map<string, Points>()
  for (const m of scene.marks) points.set(m.id, pointsOf(scene, m))
  return { at, frame: frameOf(scene), points }
}

/** The most any point of a mark two listings draw alike moves, in screen px at `zoom`. */
const pointsChange = (a: Listing, b: Listing, zoom: number): number => {
  let most = 0
  for (const [id, p] of a.points) {
    const q = b.points.get(id)
    if (q !== undefined) most = Math.max(most, Option.getOrElse(pointsMove(p, q), () => 0) * zoom)
  }
  return most
}

/** Whether two texts draw the same words in the same face: their lines, and their font but for its size. */
const sameWords = (a: Scene.Text, b: Scene.Text): boolean =>
  a.font.family === b.font.family && (a.font.weight ?? 400) === (b.font.weight ?? 400) &&
  (a.font.style ?? "normal") === (b.font.style ?? "normal") && a.font.src === b.font.src &&
  a.lines.length === b.lines.length && Array.every(a.lines, (line, i) => line === b.lines[i])

/** The most a text two frames draw in other words or another face shows in either, a whole fade counted as `fade`. */
const wordsChange = (a: Frame, b: Frame, fade: number): number => {
  let most = 0
  for (const [id, text] of a.texts) {
    const other = b.texts.get(id)
    if (other === undefined || sameWords(text, other)) continue
    most = Math.max(most, (a.drawn.get(id)?.opacity ?? 0) * fade, (b.drawn.get(id)?.opacity ?? 0) * fade)
  }
  return most
}

/** Two rates as one: the larger of each. */
const larger = (a: Rate, b: Rate): Rate => ({
  moves: Math.max(a.moves, b.moves),
  fades: Math.max(a.fades, b.fades),
  words: Math.max(a.words, b.words)
})

/** How a mark changes from one frame to another: its box's move in screen px, and its fade, a whole one as `fade` px. */
const changeOf = (p: Drawn | undefined, q: Drawn | undefined, zoom: number, fade: number) => ({
  move: p === undefined || q === undefined ? 0 : boxMove(p.box, q.box) * zoom,
  fade: Math.abs((p?.opacity ?? 0) - (q?.opacity ?? 0)) * fade
})

/** Each mark two frames draw, by id, either drawing it: one lacks a mark the other draws, faded out there. */
const idsOf = (a: Frame, b: Frame): ReadonlyArray<string> => [
  ...a.drawn.keys(),
  ...Array.filter([...b.drawn.keys()], (id) => !a.drawn.has(id))
]

/** The most any mark two frames draw moves, by its box, and the most any fades, a whole fade counted as `fade` px. */
const changesOf = (
  a: Frame,
  b: Frame,
  zoom: number,
  fade: number
): { readonly moves: number; readonly fades: number } =>
  Array.reduce(idsOf(a, b), { moves: 0, fades: 0 }, (most, id) => {
    const change = changeOf(a.drawn.get(id), b.drawn.get(id), zoom, fade)
    return { moves: Math.max(most.moves, change.move), fades: Math.max(most.fades, change.fade) }
  })

/**
 * What some listed renders change per screen px of the pointer, at most: over every two whose anchors lie a px or
 * more apart, the most any mark moves, by its box or its points, the most any fades, and the most a text whose words
 * change shows. None with fewer than two such.
 */
const rateAmong = <S, A, R, E>(ctx: Ctx<S, A, R, E>, states: ReadonlyArray<Listing>): Option.Option<Rate> => {
  let most = Option.none<Rate>()
  for (let i = 0; i < states.length; i++) {
    const a = states[i]
    for (const b of states.slice(i + 1)) {
      const d = a === undefined ? 0 : hyp(a.at, b.at)
      if (a === undefined || d < 1) continue
      const changes = changesOf(a.frame, b.frame, ctx.zoom, ctx.diag)
      const rate = {
        moves: Math.max(changes.moves, pointsChange(a, b, ctx.zoom)) / d,
        fades: changes.fades / d,
        words: wordsChange(a.frame, b.frame, ctx.diag) / d
      }
      most = Option.some(Option.match(most, { onNone: () => rate, onSome: (r) => larger(r, rate) }))
    }
  }
  return most
}

/** What the listed states change per screen px of the pointer, at most (`rateAmong`). */
export const rateOf = <S, A, R, E>(ctx: Ctx<S, A, R, E>): Option.Option<Rate> =>
  rateAmong(ctx, Array.map(screenAnchors(ctx), (a) => listingOf(a.at, a.listed.scene)))

/** A mark's change from one frame to another, and what it is allowed. */
export interface Outrun {
  readonly id: string
  readonly change: number
  readonly allowed: number
}

/**
 * The mark that most outruns `rate` from one frame to the next, the pointer moving `d` px between them, against twice
 * the rate over `d`, half a px and `extra` px more: its move against what the listed renders move; its fade, a whole
 * fade counted as the scene's diagonal, against what they move or fade, and a text's against what its words show too.
 * Where none outruns it, the one nearest to.
 */
export const outrun = <S, A, R, E>(
  ctx: Ctx<S, A, R, E>,
  a: Frame,
  b: Frame,
  rate: Rate,
  d: number,
  extra = 0
): Outrun => {
  const bound = (r: number) => 2 * r * d + 0.5 + extra
  const [moved, faded] = [bound(rate.moves), bound(Math.max(rate.moves, rate.fades))]
  const worded = bound(Math.max(rate.moves, rate.fades, rate.words))
  let worst: Outrun = { id: "", change: 0, allowed: moved }
  for (const id of idsOf(a, b)) {
    const { fade, move } = changeOf(a.drawn.get(id), b.drawn.get(id), ctx.zoom, ctx.diag)
    const text = a.texts.has(id) || b.texts.has(id)
    for (const [change, ok] of [[move, moved], [fade, text ? worded : faded]] as const) {
      if (change - ok > worst.change - worst.allowed) worst = { id, change, allowed: ok }
    }
  }
  return worst
}
