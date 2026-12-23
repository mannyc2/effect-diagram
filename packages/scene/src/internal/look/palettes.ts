/**
 * A look's colours: a token's colour in a palette (`accent`, `categorical.3`) and its swatch in a look, the schemes a
 * look has, and an author's colour as the strongest wash in each that keeps the look's lines and words readable.
 * No Schema and no Effect.
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import { memoize } from "effect/Function"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import * as Color from "../../Color.ts"
import { recent } from "../scene/recent.ts"
import type * as Scene from "../scene/sceneTypes.ts"
import type * as Look from "./lookTypes.ts"

type Palette = Look.Palette

const INDEX = /^(?:0|[1-9]\d*)$/
/**
 * A palette's own colour name. `Record.has` takes no interface, and `Predicate.hasProperty`, which walks the prototype
 * too, cost each lookup 14%.
 */
const owns = (palette: Palette, name: string | undefined): name is keyof Palette =>
  // pattern-exception: PAT-04 — every colour token a draw paints (bench: colorOf, 240k lookups, 2.85 ms on Object.hasOwn, 3.24 ms on Predicate.hasProperty)
  // oxlint-disable-next-line effecttsgo/prefer-effect-record
  name !== undefined && Object.hasOwn(palette, name)

/**
 * A token's colour in a palette: `accent`, `categorical.3`; undefined when the palette names none. The categorical
 * colours cycle, as a draw names up to eight (`categorical.7`) and an override may give fewer.
 */
export const colorOf = (palette: Palette | undefined, token: string): string | undefined => {
  const parts = String.split(token, ".")
  const name = parts[0]
  const index = parts[1]
  if (palette === undefined || parts.length > 2 || !owns(palette, name)) return undefined
  const value: unknown = palette[name]
  if (Predicate.isString(value)) return index === undefined ? value : undefined
  if (!Array.isArray(value) || index === undefined || !INDEX.test(index)) return undefined
  const at = Number(index)
  const item: unknown = value[name === "categorical" && value.length > 0 ? at % value.length : at]
  return Predicate.isString(item) ? item : undefined
}

/** A token's swatch in a look, or undefined when the look names no such colour. */
export const swatchOf = (look: Look.Look, token: string): Scene.Swatch | undefined => {
  const light = colorOf(look.light, token)
  return light === undefined ? undefined : { light, dark: colorOf(look.dark, token) }
}

export const schemesOf = (look: Look.Look): ReadonlyArray<readonly ["light" | "dark", Palette]> =>
  look.dark === undefined ? [["light", look.light]] : [["light", look.light], ["dark", look.dark]]

interface Tinted {
  readonly swatch: Scene.Swatch
  readonly problems: ReadonlyArray<Problem.Problem>
}

/** Each look's tints by the colour's channels, which every spelling of it shares (`red`, `#f00`, `rgb(255 0 0)`). */
const tints = /*#__PURE__*/ memoize((look: Look.Look) =>
  recent(256, (c: Color.Rgba) => `${c[0]} ${c[1]} ${c[2]} ${c[3]}`, (c): Tinted => {
    const wash = (p: Palette) => Color.wash(c, p.canvas, [p.border, p.edge], [p.text, p.text2], c[3] < 1 ? c[3] : 0.3)
    return {
      swatch: { light: wash(look.light) ?? look.light.subtle, dark: look.dark && wash(look.dark) },
      problems: []
    }
  })
)

/** An author's colour as the strongest wash, per scheme, that keeps the look's lines at 3:1 and words at 4.5:1. */
export const tint = (look: Look.Look, css: string): Tinted => {
  const c = Color.rgba(css)
  if (Option.isSome(c)) return tints(look)(c.value)
  const expected = "a CSS colour: a name, transparent, #hex, rgb[a]() or hsl[a]()"
  const message = `${css} is not a CSS colour; drawn in the look's subtle`
  return {
    swatch: { light: look.light.subtle, dark: look.dark?.subtle },
    problems: [Problem.make("wrong-value", "", message, { expected })]
  }
}
