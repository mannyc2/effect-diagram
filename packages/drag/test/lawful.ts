/**
 * The card on its tray (`places.ts`) as the feel laws drag it: the card alone, unless the lamp is given a drag of its
 * own, whose places are then the edits from elsewhere a rebase hands the card's drag. And ways to break one law: a
 * picture changed as it is shown, an operator that chooses badly.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as DragTesting from "@effect-diagram/drag/DragTesting"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { at, CARD, drawn, HOME, LAMP, type Place, placeDown, tray } from "./places.ts"
import { isRect } from "./tags.ts"

/** Three places in no line, each with the lamp somewhere else. */
export const DESK: Place = { ...placeDown("desk", 70), lamp: { x: 330, y: 50 } }
export const SILL: Place = { at: "sill", x: 60, y: 130, lamp: { x: 310, y: 90 } }
export const ALL: ReadonlyArray<Place> = [HOME, DESK, SILL]
export const PLACES: ReadonlyArray<Drag.Spec<Place>> = Array.map(ALL, (place) => at(place))

/** The same three, the lamp the same in each. */
export const PLAIN: ReadonlyArray<Place> = Array.map(ALL, ({ at, x, y }) => ({ at, x, y }))

/** The card anywhere, its numbers its corner, named by them. */
export const free = (from: Place): Drag.Spec<Place> =>
  Drag.vary<Place>({
    params: [from.x, from.y],
    action: ([x = 0, y = 0]) => ({ at: `${x},${y}`, x, y }),
    guess: ([x = 0, y = 0]) => ({ x: x + 6, y: y + 10 })
  })

/** The place some places mix to by their shares, its lamp with it. */
export const mixed = (weighted: ReadonlyArray<readonly [Place, number]>): Place => {
  const of = (read: (place: Place) => number) => Number.sumAll(Array.map(weighted, ([place, w]) => w * read(place)))
  return {
    at: "mixed",
    x: of((p) => p.x),
    y: of((p) => p.y),
    lamp: { x: of((p) => p.lamp?.x ?? 300), y: of((p) => p.lamp?.y ?? 20) }
  }
}

/** A drag of the card by `spec`, asked where the card is pressed. */
export const cardBy = <R = never>(
  spec: (from: Place) => Drag.Spec<Place>,
  options?: {
    readonly render?: (state: Place, from: Scene.Scene) => Effect.Effect<Scene.Scene, never, R>
    readonly lamp?: Drag.Spec<Place>
  }
): Drag.Target<Place, Place, R> =>
  tray<R>(
    (from, _, part) =>
      part === CARD ? spec(from) : part === LAMP ? options?.lamp ?? Drag.closest([]) : Drag.closest([]),
    { render: options?.render }
  )

/** The card at home, drawn. */
export const CASES: ReadonlyArray<DragTesting.Case<Place>> = [{ state: HOME, scene: drawn(HOME) }]

/** One law's verdict on a drag, at one zoom. */
export const verdict = <R>(
  target: Drag.Target<Place, Place, R>,
  law: DragTesting.Law,
  zoom = 1
): Effect.Effect<DragTesting.Result, never, R> =>
  Effect.map(
    DragTesting.feel(target, CASES, { laws: [law], zoomLevels: [zoom] }),
    ([result]) => result ?? { law, ok: false, checked: -1, message: "no verdict" }
  )

/** What a law says once it has said where it failed: the card, at a zoom. */
export const saidOf = (result: DragTesting.Result, zoom = 1): string | undefined => {
  const where = `${result.law} fails on case 0, part ${CARD}, zoom ${zoom}, seed 1: `
  const said = result.message
  return said !== undefined && String.startsWith(where)(said) ? String.slice(where.length)(said) : said
}

/** A picture with its lamp changed, by the preview it is shown on. */
export const lampAs =
  (change: (lamp: Scene.Rect, preview: Drag.Preview<Place>) => Scene.Mark) =>
  (scene: Scene.Scene, preview: Drag.Preview<Place>): Scene.Scene => ({
    ...scene,
    marks: Array.map(scene.marks, (m) => m.id === LAMP && isRect(m) ? change(m, preview) : m)
  })

/** The lamp `by` px to the right at every other sample. */
export const flickering = (by: number) => lampAs((m, p) => ({ ...m, x: m.x + by * (p.pointerSeq % 2) }))

/** The lamp `by` px to the right, always. */
export const shifted = (by: number) => lampAs((m) => ({ ...m, x: m.x + by }))

/** An operator of one's own among the three places. */
export const chosen = (choose: (view: Drag.CustomView) => number): Drag.Spec<Place> =>
  Drag.custom({ name: "chosen", specs: PLACES, choose: (view) => Option.some(choose(view)) })
