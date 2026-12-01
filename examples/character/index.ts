/**
 * A character built on the library: a mailpiece with a face and top flaps, and no hands, after David Hill's
 * character engine (docs/character-engine at the repo's root). One rig of numbers says what a character is, and a
 * cast of mailpieces are presets of it. Poses work in layers, the body, the eyes, the mouth and the flaps it gestures
 * with, and styles are renderers over the same pose. It is a type of diagram drawn through a figure's stages, and a
 * dragology example a reader drags:
 *
 * - the box's front, to spin it and nod it;
 * - its top, to make it taller, and a side, to make it deeper;
 * - an eye, to make it look;
 * - the mouth, down, to open it;
 * - a flap, to swing it open or shut on its hinge.
 *
 * `Motion` moves it in time, frame by frame, as a video needs: breathing and blinking, a waving flap rocking, talking
 * with a voice, and blending one state into the next; hopping along an arc, landing with each member's weight, the
 * flaps following through, and falling in as a card that inflates. `Layout.footAt` is where it stands, `layersOf`
 * takes its drawing apart, and `freeHand` grows a mitten and flies it on its own, as a page's pointer. `Cast.fromModel`
 * saves a design as a new member, and a style in a file of its own, listed in `styles/index.ts`, draws the whole cast.
 *
 * @since 0.1.0
 */
import { Problem } from "../../src/index.ts"
import { Drag } from "../../src/drag/index.ts"
import type { Example } from "../drag/Example.ts"
import * as Cast from "./Cast.ts"
import * as Character from "./Character.ts"
import { draw, type State } from "./Draw.ts"
import * as Poses from "./Poses.ts"
import * as Rig from "./Rig.ts"
import * as Style from "./Style.ts"

export * as Cast from "./Cast.ts"
export * as Character from "./Character.ts"
export * as Choose from "./Choose.ts"
export * as Emote from "./Emote.ts"
export * as Layers from "./Layers.ts"
export * as Layout from "./Layout.ts"
export * as Motion from "./Motion.ts"
export * as Moves from "./Moves.ts"
export * as Perform from "./Perform.ts"
export * as Poses from "./Poses.ts"
export * as Props from "./Props.ts"
export * as Rig from "./Rig.ts"
export * as Scene from "./Scene.ts"
export * as Specs from "./Specs.ts"
export * as Shapes from "./Shapes.ts"
export * as Speech from "./Speech.ts"
export * as Style from "./Style.ts"
export * as Styles from "./styles/index.ts"
export * as Verbs from "./Verbs.ts"

export { draw, type State } from "./Draw.ts"
export { freeHand, handOf, layersOf, withoutHand } from "./Layers.ts"

/**
 * Whether the state is one a page may keep: every number in its range.
 *
 * @stability unstable
 * @category predicates
 * @since 0.1.0
 */
export const check = (state: State): boolean => Problem.errors(Character.type.check(state.model)).length === 0

const at = (key: string): ReadonlyArray<string> => ["model", ...Rig.pathOf(key)]

const valueOf = (state: State, key: string): number => {
  const value = Drag.getAt(state, at(key))
  return typeof value === "number" ? value : 0
}

const rangeOf = (key: string): readonly [number, number] => {
  const row = Rig.rowOf(key)
  return row === undefined || ("kind" in row && row.kind === "choice") ? [-Infinity, Infinity] : [row.min, row.max]
}

/** The numbers at these keys, moved until the grabbed point is under the pointer, each held to its range. */
const varied = (state: State, keys: ReadonlyArray<string>): Drag.Spec<State> =>
  Drag.vary(state, keys.map(at), {
    constraint: (next) =>
      Drag.and(
        ...keys.map((key) => {
          const [min, max] = rangeOf(key)
          return Drag.inOrder([min, valueOf(next, key), max])
        })
      )
  })

/**
 * The drag of each part a reader can take hold of, or none.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const drag = (state: State, part: string): Drag.Spec<State> | undefined => {
  if (part === "body.front") return varied(state, ["body.turn", "body.nod"])
  if (part === "body.top") return varied(state, ["body.h"])
  if (part === "body.left" || part === "body.right") return varied(state, ["body.d"])
  if (part === "eye.left.grip" || part === "eye.right.grip") return varied(state, ["eyes.gazeX", "eyes.gazeY"])
  if (part === "mouth.grip") return varied(state, ["mouth.open"])
  if (part === "flap.left" || part === "flap.right") return varied(state, [`flaps.${part.slice("flap.".length)}.open`])
  return undefined
}

/**
 * The parcel in the house style, saying hello.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const INITIAL: State = { model: Poses.apply(Cast.make("parcel"), "hello"), style: Style.HOUSE.name }

/**
 * The character as a dragology example.
 *
 * @stability unstable
 * @category examples
 * @since 0.1.0
 */
export const example: Example<State> = {
  id: "character",
  title: "Character",
  says: "Spin the box by its front, pull its top and side, drag an eye to look, the mouth to open it, and a flap to swing it.",
  uses: ["Vary"],
  initial: INITIAL,
  draw,
  drag,
  check
}
