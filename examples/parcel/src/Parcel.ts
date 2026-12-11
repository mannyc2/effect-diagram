/**
 * Parcel, the cardboard box with a face that stars in hero-v3, as a diagram type: its state is where its feet stand
 * on the stage, turned and scaled about them, its build, its numbers, its look, whether it wears its mittens, and the
 * surface its shadow falls on when it casts one. Its drawing is the box from its numbers (`Drawing`), with a mitten
 * placed at each of its side points when it wears them (`Mitten`, as the film's Parcel does), and the scanner's beam
 * over all. The box-native Parcel wears none. Named poses, facts, manner and motion are not here: they are written on
 * top, and the drawing reads only the numbers, the place and the look.
 *
 * @since 0.1.0
 */
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as Body from "./Body.ts"
import * as Drawing from "./Drawing.ts"
import * as Mitten from "./Mitten.ts"

/**
 * A number of the place, within what a stage draws: past a million px or degrees the placement's arithmetic
 * overflows (a turn of 1e308° is NaN), and under a thousandth of its size the whole box is a point.
 */
const placed = (minimum: number, maximum: number) => Schema.Finite.check(Schema.isBetween({ minimum, maximum }))

const state = () =>
  Schema.Struct({
    place: Schema.Struct({
      x: placed(-1e6, 1e6).annotate({ title: "Feet across", description: "Where its feet stand on the stage, in px." }),
      y: placed(-1e6, 1e6).annotate({ title: "Feet down", description: "Where its feet stand on the stage, in px." }),
      scale: placed(0.001, 1000).annotate({
        title: "Scale",
        description: "How big it is drawn: its picture's pixels to the stage's."
      }),
      // Straight across when it blends, not the short way round: a flip turns it a whole turn, 0 to -360.
      rotate: placed(-1e6, 1e6).annotate({
        title: "Turn",
        description: "How far it is turned about its feet, in degrees clockwise."
      })
    }).annotate({
      title: "Place",
      description: "Where its feet stand on the stage, and how it is scaled and turned about them."
    }),
    build: Body.Build,
    numbers: Body.Numbers,
    look: Drawing.Look,
    mittens: Schema.Boolean.annotate({
      title: "Mittens",
      description: "Whether it wears its mittens, one at each side point; the box-native Parcel wears none."
    }),
    shadow: Schema.optionalKey(
      Schema.Struct({
        surface: Schema.Finite.annotate({ title: "Surface", description: "The stage's y of the surface under it." })
      })
    ).annotate({ title: "Shadow", description: "The surface its shadow falls on; none, and it casts none." })
  }).annotate({
    title: "Parcel",
    description: "A cardboard box with a face, taped across the top, its label on its side, drawn from its numbers."
  })

/**
 * Parcel: where its feet stand, its build and numbers, its look, whether it wears its mittens, and its shadow's
 * surface.
 *
 * @category schemas
 * @since 0.1.0
 */
export const State = /*#__PURE__*/ state()

/**
 * Parcel.
 *
 * @category models
 * @since 0.1.0
 */
export type State = typeof State.Type

/**
 * Parcel drawn: its shadow, the box, a mitten at each side point when it wears them (`hands.left` and `hands.right`,
 * placed there by their `center`, scaled and turned with the box), and the scanner's beam over all. The mittens'
 * named points come along (`hands.right/tip`).
 *
 * @category constructors
 * @since 0.1.0
 */
export const draw = (state: State): Scene.Scene => {
  const { build, look, numbers, place } = state
  const box = Drawing.draw({ build, numbers, place, look, shadow: state.shadow })
  if (!state.mittens) return box
  const worn = Array.reduce(["left", "right"] as const, box, (scene, side) => {
    const mitten = Mitten.draw(Mitten.fromHand(build, side, numbers.hands[side], look))
    const point = Option.getOrElse(Record.get(box.points, `hands.${side}`), () => ({ x: place.x, y: place.y }))
    const at = { ...point, scale: place.scale, rotate: place.rotate }
    const transform = Scene.matrixOf(Scene.placementOf(mitten, { at, by: "center" }))
    return Scene.place(scene, mitten, { id: `hands.${side}`, transform })
  })
  return Drawing.beamOver(worn)
}

const word = (value: number, words: readonly [low: string, middle: string, high: string], low: number, high: number) =>
  value < low ? words[0] : value > high ? words[2] : words[1]

/** Parcel in words: its box, its postage, its face and its hands, as the kit described a character. */
const describe = (state: State): string => {
  const { body, postage } = state.build
  const { eyes, hands, mouth } = state.numbers
  const shape = `${(body.w * 2).toFixed(2)} wide, ${(body.h * 2).toFixed(2)} high and ${(body.d * 2).toFixed(2)} deep`
  const marked = postage.kind === "label" ? "a shipping label on its side" : "a stamp at its corner"
  const open = ((eyes.left.open + eyes.right.open) / 2) * (1 - eyes.lid)
  const face = `Its eyes are ${word(open, ["shut", "half open", "open"], 0.15, 0.7)}, and its mouth is ${
    word(mouth.open, ["shut", "a little open", "open"], 0.1, 0.5)
  } and ${word(mouth.smile, ["frowning", "straight", "smiling"], -0.2, 0.2)}.`
  const raised = Array.filter(["left", "right"] as const, (side) => hands[side].y > 0.5)
  const handsSay = !state.mittens
    ? "It wears no mittens."
    : raised.length === 0
    ? "Its mittens are down."
    : raised.length === 2
    ? "Both its mittens are up."
    : `Its ${raised[0] ?? "left"} mitten is up.`
  const taped = postage.tape > 0 ? ", taped across the top" : ""
  const box = `A mailpiece with a face: a box ${shape}, in units of its size, with ${marked}${taped}.`
  return `# Parcel\n\n${box} ${face} ${handsSay}\n`
}

/** Parcel at rest, its feet where the kit's picture has them, wearing its mittens. */
const rest = (): State => ({
  place: { x: Drawing.ANCHOR.x, y: Drawing.ANCHOR.y, scale: 1, rotate: 0 },
  build: Body.build,
  numbers: Body.rest,
  look: "house",
  mittens: true
})

/**
 * Parcel as a diagram type: its state, its drawing and a guide whose example is Parcel at rest.
 *
 * @category diagrams
 * @since 0.1.0
 */
export const Parcel = /*#__PURE__*/ State.pipe(
  /*#__PURE__*/ Diagram.make({
    name: "parcel",
    drawing: (parcel: State) => Kernel.done(draw(parcel)),
    describe,
    guide: {
      use: "Parcel, the cardboard box with a face, as a character: posed by its numbers and placed on a stage.",
      avoid: "A diagram of real things; a character that is not a box.",
      example: /*#__PURE__*/ rest()
    }
  })
)
