/**
 * Parcel's mittens, as a prop: a mitten is a small diagram type of its own, drawn from one hand's numbers, its turn,
 * its fingers' curl, its pointing finger, its thumb and its size, as the kit drew a hand (Layout.ts): a palm, three
 * fingers and a thumb, fingers up at turn 0, and mirrored for the left hand so its thumb is toward its holder. A
 * holder places one at its own point with `Scene.place`, by the mitten's `center`; its `tip`, the far edge of its
 * pointing finger's round end, is what a poke touches with. Where it floats and how far it has come round to the
 * holder's face (a hand's `x`, `y` and `front`) are the holder's, which puts it there.
 *
 * @since 0.1.0
 */
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import * as Mix from "effect-diagram/Mix"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as Body from "./Body.ts"
import * as Drawing from "./Drawing.ts"
import { atLeast, held, turnOf } from "./internal/model.ts"
import * as Paint from "./internal/paint.ts"
import * as Shapes from "./internal/shapes.ts"

/** A hand's number: any finite number, as a pose's are, its kit range said. */
const share = (title: string, description: string) =>
  Schema.Finite.annotate({ title, description: `${description} The kit kept it from 0 to 1.` })

const state = () =>
  Schema.Struct({
    side: Schema.Literals(["left", "right"]).annotate({
      title: "Side",
      description: "The hand it is on: a left mitten is drawn mirrored, its thumb toward its holder."
    }),
    size: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)).annotate({
      title: "Size",
      description: "Its radius at scale 1, in pixels: the build's hand size times the holder's unit."
    }),
    turn: Schema.Finite.annotate({
      ...Mix.angle,
      title: "Turn",
      description: "How far it is turned, in degrees: fingers up at 0, mirrored for the left hand. " +
        "The kit kept it from -183.3° to 183.3°."
    }),
    curl: share("Curl", "How far its fingers curl in: 0 is straight out."),
    point: share("Point", "Its first finger, the one nearest the thumb, out straight, as a poke's."),
    thumb: share("Thumb", "How far its thumb stands out, and how long it is."),
    scale: Schema.Finite.annotate({
      title: "Scale",
      description: "Its own size, as a share of its design's: at 0 or under it is gone, so a hand can pop out on its " +
        "own. The kit kept it from 0 to 1.4."
    }),
    look: Drawing.Look
  }).annotate({ title: "Mitten", description: "A mitten, drawn from one hand's numbers, held at its holder's point." })

/**
 * A mitten: the hand it is on, its size, its turn in degrees, and its fingers', its pointing finger's and its thumb's
 * shape.
 *
 * @category schemas
 * @since 0.1.0
 */
export const State = /*#__PURE__*/ state()

/**
 * A mitten.
 *
 * @category models
 * @since 0.1.0
 */
export type State = typeof State.Type

/**
 * The mitten on one of a build's hands, from that hand's numbers.
 *
 * @category constructors
 * @since 0.1.0
 */
export const fromHand = (
  build: Body.Build,
  side: "left" | "right",
  hand: Body.Hand,
  look: Drawing.Look = "house"
): State => ({
  side,
  size: build.hands.size * Drawing.PICTURE.unit * build.body.size,
  turn: hand.turn,
  curl: hand.curl,
  point: hand.point,
  thumb: hand.thumb,
  scale: hand.scale,
  look
})

/**
 * A mitten as drawn: its numbers as far as they have a picture, as Parcel's are (its curl, point and thumb within a
 * thousand, its size and scale gone at 0 or under).
 */
const asDrawn = (mitten: State): State => ({
  ...mitten,
  size: atLeast(mitten.size, 0),
  curl: held(mitten.curl),
  point: held(mitten.point),
  thumb: held(mitten.thumb),
  scale: atLeast(mitten.scale, 0)
})

/** The fingers' directions from the palm's middle, the one nearest the thumb first. */
const SPREADS = [-0.42, 0, 0.42] as const

/** A finger's base and tip, in units of the mitten's radius: the first, nearest the thumb, points. */
const finger = (mitten: State, index: number): readonly [Shapes.Point, Shapes.Point] => {
  const spread = SPREADS[index] ?? 0
  const base = { x: Math.sin(spread) * 0.62, y: Math.cos(spread) * 0.62 }
  const own = 0.32 + 0.82 * (1 - mitten.curl)
  const length = index === 0 ? Math.max(own, 0.32 + 1.05 * mitten.point) : own
  return [base, { x: base.x + Math.sin(spread * 1.2) * length, y: base.y + Math.cos(spread * 1.2) * length }]
}

/** The thumb's base and tip, in units of the mitten's radius: the more it stands out, the longer it is. */
const thumbOf = (mitten: State): readonly [Shapes.Point, Shapes.Point] => {
  const angle = ((200 - 100 * mitten.thumb) * Math.PI) / 180
  const base = { x: -0.7, y: -0.05 }
  const length = 0.42 + 0.38 * mitten.thumb
  return [base, { x: base.x + Math.cos(angle) * length, y: base.y + Math.sin(angle) * length }]
}

/**
 * How far the drawing reaches from the palm's middle, in pixels: two and a half radii, or the far end of a finger or
 * the thumb that reaches further, and its line, with room.
 */
const reachOf = (mitten: State): number => {
  const ends = [...Array.map(SPREADS, (_, index) => finger(mitten, index)[1]), thumbOf(mitten)[1]]
  const far = Math.max(2.5, ...Array.map(ends, (p) => Math.hypot(p.x, p.y) + 0.27))
  return far * mitten.size * mitten.scale + 2
}

/**
 * A point of the mitten, drawn fingers up in units of its radius, turned, mirrored for the left hand, and put on its
 * drawing, whose middle is the palm's.
 */
const placer = (mitten: State) => {
  const side = mitten.side === "left" ? -1 : 1
  const r = mitten.size * mitten.scale
  const c = reachOf(mitten)
  const turn = turnOf(mitten.turn)
  const ct = Math.cos(turn)
  const st = Math.sin(turn)
  return (p: Shapes.Point): Shapes.Point => {
    const x = (p.x * ct - p.y * st) * side
    const y = p.x * st + p.y * ct
    return { x: c + x * r, y: c - y * r }
  }
}

/** The far edge of the pointing finger's round end, in units of the radius. */
const fingertip = (mitten: State): Shapes.Point => {
  const [base, tip] = finger(mitten, 0)
  const length = Math.hypot(tip.x - base.x, tip.y - base.y)
  const d = length < 1e-6 ? { x: 0, y: 1 } : { x: (tip.x - base.x) / length, y: (tip.y - base.y) / length }
  return { x: tip.x + d.x * 0.27, y: tip.y + d.y * 0.27 }
}

/** The marks of a mitten, its fingers, its thumb and its palm over them: none for one under a thousandth of a px. */
const marksOf = (mitten: State, place: (p: Shapes.Point) => Shapes.Point): ReadonlyArray<Scene.Mark> => {
  if (mitten.size * mitten.scale < 0.001) return []
  const tones = Paint.LOOKS[mitten.look]
  const of = (id: string) => ({ id, role: "node" as const, part: `hands/${mitten.side}`, parts: ["mitten"] })
  const paint: Scene.Paint = { fill: tones.hand, stroke: tones.line, strokeWidth: tones.width * 0.85 }
  const fingers = Array.flatMap(SPREADS, (_, index) => {
    const [base, tip] = finger(mitten, index)
    return Paint.path(of(`finger.${index}`), Shapes.mapped(Shapes.capsule(base, tip, 0.27), place), paint)
  })
  const [thumbBase, thumbTip] = thumbOf(mitten)
  return [
    ...fingers,
    ...Paint.path(of("thumb"), Shapes.mapped(Shapes.capsule(thumbBase, thumbTip, 0.27), place), paint),
    ...Paint.path(of("palm"), Shapes.mapped(Shapes.ellipse({ x: 0, y: 0 }, 0.92, 0.85), place), paint)
  ]
}

/**
 * A mitten drawn around its palm's middle, the `center` of a square drawing: three fingers, its thumb and its palm
 * over them, each tagged with its hand (`hands/left`), the part a drag presses, and `mitten` as well, with `center`
 * and `tip` named. One shrunk to nothing, or past it, draws no marks, only its points.
 *
 * @category constructors
 * @since 0.1.0
 */
export const draw = (state: State): Scene.Scene => {
  const mitten = asDrawn(state)
  const place = placer(mitten)
  const c = reachOf(mitten)
  return {
    ...Scene.empty(2 * c, 2 * c),
    type: "mitten",
    title: `The ${mitten.side} mitten`,
    marks: marksOf(mitten, place),
    points: { center: { x: c, y: c }, tip: place(fingertip(mitten)) }
  }
}

/** Parcel's right mitten at rest. */
const restRight = (): State => fromHand(Body.build, "right", Body.rest.hands.right)

/**
 * The mitten as a diagram type: its state, its drawing, and a guide whose example is Parcel's right mitten at rest.
 *
 * @category diagrams
 * @since 0.1.0
 */
export const Mitten = /*#__PURE__*/ State.pipe(
  /*#__PURE__*/ Diagram.make({
    name: "mitten",
    drawing: (mitten: State) => Kernel.done(draw(mitten)),
    guide: {
      use: "A mitten for a character to wear: a prop held at its holder's point, drawn from one hand's numbers.",
      avoid: "A hand that grips or gestures with separate fingers; anything not held by a holder.",
      example: /*#__PURE__*/ restRight()
    }
  })
)
