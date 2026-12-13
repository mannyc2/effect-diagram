/**
 * Parcel's drawing: the box drawn from its numbers as an effect-diagram `Scene`, the kit's drawing (Layout.ts and the
 * house style of Style.ts) line by line. The box stands in perspective, taped across its top, its label on its side,
 * its flaps and its face on it; every mark is tagged with its part, by the `collection/id` key a drag presses
 * (`box/front`, `flaps/left`, `eyes/left`, `face/mouth`, …), and with the whole it belongs to as well (the box's
 * `body`, the `face`). The box is drawn on the kit's picture, 400 × 380 px, and placed on the stage as the film placed
 * it: the picture's feet (`ANCHOR`) at a point, scaled and turned about them. Its named points come along, placed.
 * The hands are not drawn here: a holder places its props at the side points (`hands.left`, `hands.right`), so the box
 * stands alone.
 *
 * @since 0.1.0
 */
import * as Camera from "effect-diagram/Camera"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import { pipe } from "effect/Function"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import type * as Body from "./Body.ts"
import * as Box from "./internal/box.ts"
import * as Face from "./internal/face.ts"
import { type Model, modelOf } from "./internal/model.ts"
import * as Paint from "./internal/paint.ts"
import * as Points from "./internal/points.ts"

/**
 * The kit's picture: its size, and where the box stands in it, its middle across and the ground, with the unit its
 * numbers count in (80 px a unit at size 1).
 *
 * @category constants
 * @since 0.1.0
 */
export const PICTURE = Box.PICTURE

/**
 * Where Parcel's feet are on its picture: the point placed on the stage. As the film had it, across the middle
 * (`PICTURE.cx`) and 28 px under the ground line the box stands on (`PICTURE.ground`), so the box's lowest corner,
 * which its pitch puts under the line, sits near it.
 *
 * @category constants
 * @since 0.1.0
 */
export const ANCHOR: Scene.Point = { x: 200, y: 350 }

/**
 * The looks Parcel is drawn in. One for now: the house look, the kit's kraft.
 *
 * @category schemas
 * @since 0.1.0
 */
export const Look = /*#__PURE__*/ Schema.Literals(["house"]).annotate({
  title: "Look",
  description: "How Parcel is drawn: the house look is brown board, white mittens, an ink line."
})

/**
 * A look Parcel is drawn in.
 *
 * @category models
 * @since 0.1.0
 */
export type Look = typeof Look.Type

/**
 * A shadow on the surface under Parcel: the stage's y of that surface. The higher the feet over it, the smaller and
 * fainter the shadow, as the film drew it.
 *
 * @category models
 * @since 0.1.0
 */
export interface Shadow {
  readonly surface: number
}

/**
 * What a drawing of the box takes: its build and numbers, where its feet stand on the stage (turned in degrees and
 * scaled about them), its look, and a shadow when it casts one.
 *
 * @category models
 * @since 0.1.0
 */
export interface Options {
  readonly build: Body.Build
  readonly numbers: Body.Numbers
  readonly place: Camera.Placement
  readonly look?: Look | undefined
  readonly shadow?: Shadow | undefined
}

/** The picture's size, its feet named: what a placement places. */
const picture = (): Scene.Scene => ({ ...Scene.empty(PICTURE.width, PICTURE.height), points: { feet: ANCHOR } })

/**
 * Where the picture's origin goes on the stage so that its feet stand at `place`, turned and scaled about them.
 *
 * @category getters
 * @since 0.1.0
 */
export const placementOf = (place: Camera.Placement): Camera.Placement =>
  Scene.placementOf(picture(), { at: place, by: "feet" })

/** The named points of the model, on the picture. */
const pictured = (model: Model): Readonly<Record<string, Scene.Point>> => {
  const g = Box.geometry(model)
  const foot = Points.footing(model, g)
  const crown = Points.crown(model, g)
  const corners = (at: string, four: readonly [Scene.Point, Scene.Point, Scene.Point, Scene.Point]) => {
    const [backLeft, backRight, frontRight, frontLeft] = four
    return {
      [`corners.${at}.backLeft`]: backLeft,
      [`corners.${at}.backRight`]: backRight,
      [`corners.${at}.frontRight`]: frontRight,
      [`corners.${at}.frontLeft`]: frontLeft
    }
  }
  const [beamLeft, beamRight] = Box.beamLine(model, g)
  return {
    feet: ANCHOR,
    base: foot.foot,
    "base.lowest": foot.lowest,
    middle: Box.fromMiddle(g, 0, 0),
    top: crown.top,
    eyes: Face.eyesAt(model, g),
    ...corners("bottom", foot.corners),
    ...corners("top", crown.corners),
    "hands.left": Points.handMiddle(model, g, -1, model.hands.left),
    "hands.right": Points.handMiddle(model, g, 1, model.hands.right),
    "flaps.left.tip": Box.flapTip(model, g, -1),
    "flaps.right.tip": Box.flapTip(model, g, 1),
    "tape.end": Box.tapeEnd(model, g),
    "beam.left": beamLeft,
    "beam.right": beamRight
  }
}

/**
 * Parcel's named points on the stage, from its numbers and its place: `feet`, the placed point; `base`, the middle of
 * its bottom at the lowest point of its outline (`base.lowest` that point itself); `middle`, `top` and `eyes`; the
 * bottom's and the top's corners (`corners.bottom.frontLeft`, …); the side points a mitten sits at (`hands.left`,
 * `hands.right`); each flap's free edge (`flaps.left.tip`), the run-out tape's end (`tape.end`) and the beam's line's
 * two ends (`beam.left`, `beam.right`).
 *
 * @category getters
 * @since 0.1.0
 */
export const points = (
  build: Body.Build,
  numbers: Body.Numbers,
  place: Camera.Placement
): Readonly<Record<string, Scene.Point>> => {
  const where = placementOf(place)
  return Record.map(pictured(modelOf(build, numbers)), (p) => Camera.toSpace(where, p))
}

/** The shadow on its surface, as the film drew it: fainter and smaller the higher the feet are over it. */
const shadowIn = (place: Camera.Placement, surface: number, tones: Paint.Tones): Scene.Mark => {
  const height = Math.max(0, surface - place.y)
  const fade = Math.max(0.25, 1 - height / (260 * place.scale))
  const rx = 78 * place.scale * fade
  return {
    _tag: "Ellipse",
    id: "shadow",
    role: "decoration",
    part: "shadow",
    cx: place.x,
    cy: surface + 1,
    rx,
    ry: rx * 0.16 + 1.5,
    paint: { fill: tones.shadow, opacity: 0.2 * fade }
  }
}

/**
 * Parcel's shadow on a surface, the stage's y of it, under its feet at `place`: fainter and smaller the higher the
 * feet are over it, as the film drew it. What a drawing casts when its state names a surface, and what a film's
 * accents cast on the surface under it (`Accents`).
 *
 * @category constructors
 * @since 0.1.0
 */
export const shadow = (place: Camera.Placement, surface: number, look: Look = "house"): Scene.Mark =>
  shadowIn(place, surface, Paint.LOOKS[look])

/** The stage up to the far corner of the placed picture, so a drawing alone shows all of it. */
const sized = (where: Camera.Placement): Scene.Scene => {
  const corners = Array.map(
    [[0, 0], [PICTURE.width, 0], [0, PICTURE.height], [PICTURE.width, PICTURE.height]] as const,
    ([x, y]) => Camera.toSpace(where, { x, y })
  )
  const far = (pick: (p: Scene.Point) => number) => Math.max(1, ...Array.map(corners, pick))
  return { ...Scene.empty(far((p) => p.x), far((p) => p.y)), type: "parcel", title: "Parcel" }
}

/**
 * The box drawn from its numbers, placed: its shadow under it when it casts one, the box (`box`, a group with the
 * placement's map, its marks on the picture), and over it the scanner's beam (`beam`, another). Its named points are
 * Parcel's (`points`), on the stage.
 *
 * @category constructors
 * @since 0.1.0
 */
export const draw = (options: Options): Scene.Scene => {
  const model = modelOf(options.build, options.numbers)
  const tones = Paint.LOOKS[options.look ?? "house"]
  const where = placementOf(options.place)
  const transform = Scene.matrixOf(where)
  const under = options.shadow === undefined ? [] : [shadowIn(options.place, options.shadow.surface, tones)]
  const drawn = pipe(
    Scene.overlay(sized(where), under),
    Scene.group({ id: "box", transform }, Paint.box(model, tones)),
    Scene.group({ id: "beam", transform }, Paint.beam(model, tones))
  )
  return { ...drawn, points: Record.map(pictured(model), (p) => Camera.toSpace(where, p)) }
}

/**
 * A drawing with the beam's marks moved over everything else: after a holder places its props, the beam shines over
 * them, as the kit drew it.
 *
 * @category combinators
 * @since 0.1.0
 */
export const beamOver = (scene: Scene.Scene): Scene.Scene => {
  const isBeam = (mark: Scene.Mark) => mark.group === "beam"
  return Scene.overlay(Scene.filter(scene, (mark) => !isBeam(mark)), Array.filter(scene.marks, isBeam))
}
