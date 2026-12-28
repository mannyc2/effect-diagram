/**
 * A card on a tray, drawn by hand: a state is a place, where the card's box is and how large. The card is a wide box
 * (30 × 14 unless said), pressed off its middle, 6 px in and 10 px down, and the places lie on slanted ways, so an answer
 * that took x for y, a width for a height or a box's corner for the point held is another answer. Beside it stand a
 * shelf, drawn under it, and a lamp, drawn over it, which a place may move.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"

/** Where the card is: its name, its box, and where the lamp and the shelf stand when this place moves them. */
export interface Place {
  readonly at: string
  readonly x: number
  readonly y: number
  readonly width?: number
  readonly height?: number
  readonly lamp?: Scene.Point
  readonly shelf?: Scene.Box
}

export const CARD = "card"
export const LAMP = "lamp"
export const SHELF = "shelf"

/** How far into the card's box it is held: 0.2 of its 30 px across, 5/7 of its 14 px down. */
export const HOLD: Scene.Point = { x: 6, y: 10 }

export const HOME: Place = { at: "home", x: 100, y: 40 }

/** Where the point held is drawn at home: (106, 50). */
export const HELD: Scene.Point = { x: HOME.x + HOLD.x, y: HOME.y + HOLD.y }

/** Down a 3-4-5 slope from home, `far` px: 0.8 of it across and 0.6 down, the card and the point held alike. */
export const down = (far: number, from: Scene.Point = HELD): Scene.Point => ({
  x: from.x + 0.8 * far,
  y: from.y + 0.6 * far
})

/** A place `far` px down the slope from home. */
export const placeDown = (at: string, far: number): Place => ({ at, ...down(far, HOME) })

export const box = (id: string, b: Scene.Box, more?: Partial<Scene.Rect>): Scene.Rect => ({
  _tag: "Rect",
  id,
  role: "node",
  part: id,
  ...b,
  ...more
})

/** The tray with the card at `place`: the shelf under it, the lamp (8 × 20) over it. */
export const drawn = (place: Place): Scene.Scene => ({
  ...Scene.empty(400, 300),
  marks: [
    box(SHELF, place.shelf ?? { x: 20, y: 240, width: 90, height: 30 }),
    box(CARD, { x: place.x, y: place.y, width: place.width ?? 30, height: place.height ?? 14 }),
    box(LAMP, { ...(place.lamp ?? { x: 300, y: 20 }), width: 8, height: 20 })
  ]
})

/** The tray as a drag target; its states keyed by their names. */
export const tray = <R = never, E = never>(
  spec: (state: Place, scene: Scene.Scene, part: string, at: Scene.Point) => Drag.Spec<Place>,
  options?: {
    readonly render?: ((state: Place, from: Scene.Scene) => Effect.Effect<Scene.Scene, E, R>) | undefined
    readonly apply?: ((state: Place, action: Place) => Option.Option<Place>) | undefined
    readonly labelOf?: ((action: Place) => string) | undefined
  }
): Drag.Target<Place, Place, R, E> =>
  Drag.target<Place, R, E>({
    render: options?.render ?? drawn,
    specAt: spec,
    apply: options?.apply,
    keyOf: (place) => place.at,
    labelOf: options?.labelOf
  })

/** Where a place draws the point held: 0.2 of the card's box across, 5/7 of it down. */
export const holdAt = (place: Place): Scene.Point => ({
  x: place.x + 0.2 * (place.width ?? 30),
  y: place.y + (5 / 7) * (place.height ?? 14)
})

/** A place as a state, guessed where it is drawn, so that nothing is owed before the pointer reaches it. */
export const at = (place: Place, words?: Drag.Words): Drag.Spec<Place> =>
  Drag.state(place, { ...words, guess: holdAt(place) })

/** The nearest of some places. */
export const nearest = (
  places: ReadonlyArray<Place>,
  options?: { readonly stickiness?: number; readonly lockPast?: number }
): Drag.Spec<Place> => Drag.closest(Array.map(places, (place) => at(place)), options)

/** A press on the card at `place` (home), held at `HOLD` unless pressed at another `point` of the screen. */
export const press = (
  place: Place = HOME,
  point: Scene.Point = holdAt(place)
): Drag.StartOptions<Place> => ({ state: place, scene: drawn(place), part: CARD, pointer: Drag.sample(point, 0, 0) })

/** A drag of the card from home among `spec`'s states, every one drawn. */
export const held = (
  spec: Drag.Spec<Place>,
  options?: Partial<Drag.StartOptions<Place>>
) => Effect.tap(Drag.start(tray(() => spec), { ...press(), ...options }), (s) => s.awaitSettled)

/** The preview once the pointer is at `to`, the `seq`-th sample, 16 ms a sample, everything drawn. */
export const moved = <S, A>(s: Drag.Session<S, A>, to: Scene.Point, seq = 1, t = 16 * seq) =>
  Effect.andThen(Effect.andThen(s.move(Drag.sample(to, seq, t)), s.awaitSettled), s.latest)

/** The previews at each point of a way, one sample each. */
export const walked = <S, A>(s: Drag.Session<S, A>, way: ReadonlyArray<Scene.Point>, from = 1) =>
  Effect.forEach(way, (to, i) => moved(s, to, from + i), { concurrency: 1 })

/** A number to a millionth, -0 read as 0. */
export const near = (n: number): number => Number.round(n, 6) || 0

/** A mark's box as a scene draws it, to a millionth; none when it draws no such mark. */
export const boxOf = (scene: Scene.Scene, id: string): Scene.Box | undefined => {
  const mark = Array.findFirst(Scene.placed(scene).marks, (m) => m.id === id)
  if (Option.isNone(mark)) return undefined
  const b = Scene.bounds([mark.value])
  return { x: near(b.x), y: near(b.y), width: near(b.width), height: near(b.height) }
}

/** The card's box on a preview. */
export const cardOf = (p: { readonly scene: Scene.Scene }): Scene.Box | undefined => boxOf(p.scene, CARD)

/** The marks' ids in the order they are painted. */
export const painted = (scene: Scene.Scene): ReadonlyArray<string> => Array.map(scene.marks, (m) => m.id)
