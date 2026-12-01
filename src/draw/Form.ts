/**
 * Forms by room (REWRITE.md at f57f40e5a, call 5): the ways to draw a figure in some rooms, in its look's `forms`, each a name,
 * the rooms it holds in (`when`) and a look it sets over the figure's. A room takes the first form that holds and
 * whose drawing fits it, both ways where the room has a height, else the narrowest that holds, and none where none
 * holds: then the figure is drawn as written, and `check` says which widths no form holds (`forms-gap`). A type
 * gives its own as `Type.forms`, which its draw takes; a host gives the forms for every figure of a type it draws as
 * `Form.Current`; and a figure takes its look's, else its host's, else its type's.
 *
 * @since 0.1.0
 */
import { type Context, Function, type Option, type Schema, Struct } from "effect"
import * as Forming from "../internal/draw/Forming.ts"
import { formOf, When as WhenSchema } from "../internal/model/FormSchema.ts"
import * as Look from "../model/Look.ts"
import type { Picture } from "../model/Mark.ts"
import * as Problem from "../model/Problem.ts"
import type * as Type from "./Type.ts"

/**
 * When a form holds: in a room at least `from` wide, under `below` wide, and with a height under `shorter`. Each left
 * out holds in every room, and a room with no height is shorter than none.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const When = WhenSchema

/**
 * The type of when a form holds.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type When = typeof When.Type

/**
 * Any type's form: its name, when it holds, and the look it sets over the figure's, a look without forms.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Form = /* @__PURE__ */ formOf(/* @__PURE__ */ Look.Look.mapFields(/* @__PURE__ */ Struct.omit(["forms"])))

/**
 * The type of a form.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Form = typeof Form.Type

/**
 * A form as a type gives it: a form, and, which only a type writes, `reader` where a reader reads it, as the
 * flowchart's rail, and `fits(picture, room)` where a drawing's size alone doesn't say whether it fits a room.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Own = Forming.Form

/**
 * A form as an author writes it.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Encoded = typeof Form.Encoded

/**
 * One type's form, whose `set` is the look `set` decodes, such as a type's look without its forms, so a misspelt part
 * or option in it fails with the names listed. `Look.schemaOf` gives a type's look its forms by this.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const schemaOf = <S, SE>(set: Schema.Codec<S, SE>) => formOf(set)

/**
 * A form of the name that sets the look given, which holds in every room until `from` or `below` says otherwise.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const make = (name: string, set: Look.Set = {}): Form => ({ name, set })

/**
 * The form held from the width given on: in a room at least that wide.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const from: {
  (width: number): (self: Form) => Form
  (self: Form, width: number): Form
} = /* @__PURE__ */ Function.dual(2, (self: Form, width: number): Form => ({ ...self, when: { ...self.when, from: width } }))

/**
 * The form held below the width given: in a room under that wide.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const below: {
  (width: number): (self: Form) => Form
  (self: Form, width: number): Form
} = /* @__PURE__ */ Function.dual(2, (self: Form, width: number): Form => ({ ...self, when: { ...self.when, below: width } }))

/**
 * Whether a form holds in the room: a room left out holds one with `from` and none with `below` or `shorter`.
 *
 * @stability unstable
 * @category predicates
 * @since 0.1.0
 */
export const holds: (when: When | undefined, room: Type.Room | undefined) => boolean = Forming.holds

/**
 * The form a room takes, and the figure drawn in it.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Chosen<F extends Form = Form> = Forming.Chosen<F>

/**
 * The form the room takes, drawn by `draw`: of the forms that hold, the first whose drawing fits the room both ways
 * where it has a height, else the first that fits it across, else the narrowest. None where no form holds, never the
 * first quietly. Each form is drawn once at most, and only as the steps need it.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const choose: <F extends Form>(forms: ReadonlyArray<F>, room: Type.Room | undefined, draw: (form: F) => Picture) => Option.Option<Chosen<F>> = Forming.choose

/**
 * The widths one form is the first to hold in, from `from` and under `below`, Infinity for every width from there on.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Band = Forming.Band

/**
 * The widths each form is the first to hold in, in a room with no height, widest last.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const bands: (forms: ReadonlyArray<Form>) => ReadonlyArray<Band> = Forming.bands

/**
 * The widths no form holds in, in a room with no height, each from its first width to the one it stops under,
 * Infinity for every width from there on.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const gaps: (forms: ReadonlyArray<Form>) => ReadonlyArray<readonly [from: number, below: number]> = Forming.gaps

const count = (value: number): string => value.toLocaleString("en-US")

/** The widths a gap spans, in words. */
const widths = (from: number, below: number): string => {
  if (below === Infinity) return from === 0 ? "in any room" : `from ${count(from)} wide`
  return from === 0 ? `below ${count(below)} wide` : `from ${count(from)} to ${count(below)} wide`
}

/**
 * A warning for each span of widths no form of the list holds in, at the list's path: there the figure is drawn as
 * written, with no form's look. A list that ends with a form with no `when` has none.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const check = (forms: ReadonlyArray<Form>, path: string): ReadonlyArray<Problem.Problem> =>
  gaps(forms).map(([start, end]) =>
    Problem.make({
      code: "forms-gap",
      severity: "warning",
      path,
      what: `No form holds ${widths(start, end)}`,
      why: "In a room no form holds, the figure is drawn as written, with none of its forms' looks",
      fix: "End the list with a form that has no when"
    })
  )

/**
 * The forms a host gives every figure of a type it draws, by the type's name: none by default.
 *
 * @stability unstable
 * @category services
 * @since 0.1.0
 */
export const Current: Context.Reference<Readonly<Record<string, ReadonlyArray<Own>>>> = Forming.Current
