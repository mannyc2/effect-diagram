/**
 * Parcel on a clock (DESIGN-3 §4, §8): the diagram type a script moves. Its state is the drawing's and the motion's
 * (`State`), drawn as its numbers acted, and nothing while it is offstage. Its motion is the facts it takes, what each
 * makes true (`Update`), how it goes between two states (`Manner`), what moves while it holds (`Idle`) and while what
 * it stands on moves (`Ride`), which moment of its move each fact's time names, and its named points where its drawing
 * puts them: its feet, its eyes, its mittens' tips. Under a pointer it is posed by its own drags (`Posing`).
 *
 * @since 0.1.0
 */
import * as Diagram from "effect-diagram/Diagram"
import type * as Drag from "effect-diagram/Drag"
import type * as DragV1 from "effect-diagram/DragV1"
import * as Kernel from "effect-diagram/Kernel"
import * as Scene from "effect-diagram/Scene"
import * as Script from "effect-diagram/Script"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Record from "effect/Record"
import { idle } from "./Idle.ts"
import { align, manner } from "./Manner.ts"
import * as Parcel from "./Parcel.ts"
import * as Posing from "./Posing.ts"
import * as PosingV1 from "./PosingV1.ts"
import { ride } from "./Ride.ts"
import { drawn, offstage, State } from "./State.ts"
import { update } from "./Update.ts"

/** Parcel as a script has it: nothing offstage, else the drawing of its numbers acted. */
export const draw = (state: State): Scene.Scene => (state.on === "" ? Scene.empty(0, 0) : Parcel.draw(drawn(state)))

/** How Parcel moves on a clock: the shared facts it takes, its update, manner, idle and ride, and its points. */
export const motion: Diagram.Motion<State> = {
  facts: Script.Fact,
  update,
  manner,
  idle,
  ride,
  align,
  points: (state) => Effect.succeed(HashMap.fromIterable(Record.toEntries(draw(state).points)))
}

/** Parcel standing on the page at scale 1, at ease: the guide's example. */
const example = (): State => ({
  ...offstage(1, { mittens: true }),
  on: "page",
  place: { x: 200, y: 350, scale: 1, rotate: 0 }
})

/**
 * Parcel as a diagram type that moves: its state, its drawing, its own drags, which pose it under a pointer and save
 * what they pose by hand (DESIGN-3 §10), and its motion, which `Diagram.actor` makes a script's actor of.
 *
 * @since 0.1.0
 */
export const Moving = /*#__PURE__*/ State.pipe(
  /*#__PURE__*/ Diagram.make({
    name: "parcel",
    drawing: (state: State) => Kernel.done(draw(state)),
    describe: (state: State) =>
      state.on === ""
        ? "# Parcel\n\nOffstage.\n"
        : `# Parcel\n\nStanding on ${state.on}, holding ${state.held.name || "a pose"}.\n`,
    guide: {
      use: "Parcel, the cardboard box with a face, acting on a page: told facts, it hops, walks, pokes and poses.",
      avoid: "A diagram of real things; a character that is not a box.",
      example: /*#__PURE__*/ example()
    },
    // A drop is checked against this type, and saved for it: the drags are handed it when a press asks for them.
    drag: (generated, model, part, press): Drag.Spec<State, Diagram.Choice> =>
      Posing.drags(Moving)(generated, model, part, press),
    // The same drags on the v1 drag, for its callers left (deleted with it before M2 closes).
    dragV1: (generated, model, part, press): DragV1.Spec<State> => PosingV1.drags(Moving)(generated, model, part, press)
  }),
  /*#__PURE__*/ Diagram.moving(motion)
)
