/**
 * A page as a track of a scene: each cue a contact, a moment a part touches the page, as a score's Contact cue is, on a
 * point of the page or a place of its layout, and the track's state every input sent so far, each with its time and
 * the point it lands on. Its plan is the list of inputs a take of the page is filmed from (`inputs`). A place the
 * layout doesn't have is a problem, with the nearest place it has as its fix.
 *
 * @since 0.1.0
 */
import { Option, Schema } from "effect"
import * as Schemas from "../../internal/score/Schemas.ts"
import type { Point } from "../../model/Mark.ts"
import * as Problem from "../../model/Problem.ts"
import * as Page from "../act/Page.ts"
import type * as Scene from "./Scene.ts"
import * as Track from "./Track.ts"

/**
 * A contact cued on a page's track: what the page is sent, a press, a double press, a pointer over, keys typed or a
 * going to another page; where, a point of the page or a place of its layout by its id; the part that touches; what a
 * log names it by; and the keys a type sends.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Cue = Track.Timed &
  Readonly<{
    kind: "press" | "double" | "hover" | "type" | "go"
    on: Readonly<{ x: number; y: number }> | Readonly<{ place: string }>
    by?: string | undefined
    label?: string | undefined
    text?: string | undefined
  }>

const CueSchema = Schema.Struct({
  ...Track.fields,
  kind: Schemas.ContactKind,
  on: Schemas.ContactOn,
  ...Schemas.ContactMeta
}).annotate({ title: "Cue", description: "A contact with a page, cued on a scene's track" })

/**
 * A contact cued on a page's track.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Cue: Schema.Codec<Cue> = CueSchema

/**
 * An input a page is sent: when, in milliseconds from the scene's start; what; where, as the cue names it and as a
 * point of the page's viewport where the layout has it; and, where the cue gives them, the part, the label and the keys.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Input = Readonly<{
  ms: number
  kind: Cue["kind"]
  on: Cue["on"]
  point?: Point | undefined
  by?: string | undefined
  label?: string | undefined
  text?: string | undefined
}>

/**
 * An input a page is sent.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Input: Schema.Codec<Input> = Schema.Struct({
  ms: Schema.Finite,
  kind: Schemas.ContactKind,
  on: Schemas.ContactOn,
  point: Schema.optional(Schemas.Point),
  ...Schemas.ContactMeta
}).annotate({ title: "Input", description: "An input a page is sent, at a time" })

/**
 * A page's track at a time: every input sent by then.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type State = Readonly<{ inputs: ReadonlyArray<Input> }>

/**
 * A page's track at a time.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const State: Schema.Codec<State> = Schema.Struct({ inputs: Schema.Array(Input) }).annotate({ title: "State", description: "Every input a page is sent by a time" })

const isState = Schema.is(State)

/** The point a contact lands on: its own, or its place's middle on the layout. */
const pointOf = (cue: Cue, layout: Page.Layout | undefined): Point | undefined => ("x" in cue.on ? cue.on : layout === undefined ? undefined : Page.point(layout, cue.on))

/**
 * A page's track: each contact a moment, which takes no time, sent on the layout the scene is resolved with.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const track: Track.Track<State, Cue> = {
  decode: Track.decoder(Cue),
  start: { inputs: [] },
  length: () => ({ lead: 0, tail: 0 }),
  apply: (from, cue, span, input) => {
    const point = pointOf(cue, input.layout)
    const problems: Array<Problem.Problem> = []
    if ("place" in cue.on && input.layout === undefined)
      problems.push(Problem.make({ code: "page-no-layout", severity: "warning", path: `${input.path}/on/place`, what: `The contact at ${input.path} is on the place "${cue.on.place}", and the scene was resolved with no layout.`, why: "A place's point is read off the page's layout.", fix: "Resolve the scene with the page's layout, as its reader measured it." }))
    else if ("place" in cue.on && point === undefined) {
      const places = input.layout?.places.map((each) => each.id) ?? []
      const near = Option.getOrUndefined(Problem.closest(cue.on.place, places))
      problems.push(Problem.make({ code: "page-no-place", path: `${input.path}/on/place`, what: `The contact at ${input.path} is on the place "${cue.on.place}", which the page's layout doesn't have.`, why: "A contact lands on a place the page's reader picked.", fix: `Name a place of the layout: ${Problem.quoted(places)}.`, change: near === undefined ? undefined : { op: "replace", path: `${input.path}/on/place`, value: near } }))
      return { problems }
    }
    const sent: Input = { ms: span.start, kind: cue.kind, on: cue.on, ...(point === undefined ? {} : { point }), ...(cue.by === undefined ? {} : { by: cue.by }), ...(cue.label === undefined ? {} : { label: cue.label }), ...(cue.text === undefined ? {} : { text: cue.text }) }
    return { to: { inputs: [...from.inputs, sent] }, problems }
  },
  at: (step) => step.to,
  rests: (step) => step.span.start
}

/**
 * The inputs a page's staff sends over the whole scene, in the order they come: what a take of the page is filmed
 * from. None where the plan has no staff of that name.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const inputs = (plan: Scene.Plan, name: string): ReadonlyArray<Input> => {
  const last = plan.played.find((each) => each.name === name)?.steps.at(-1)?.to
  return isState(last) ? last.inputs : []
}
