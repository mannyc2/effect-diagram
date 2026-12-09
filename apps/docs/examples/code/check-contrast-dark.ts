// A look checked before it draws anything. `Look.audit` measures every pair the look promises, in light and in
// dark: text 4.5:1 on each background it may sit on, lines 3:1. A pair under its floor is a problem at the token's
// path, with a fix: a JSON Patch that sets the nearest colour that passes.
import * as Look from "effect-diagram/Look"
import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { dataJson } from "../../src/files.ts"
import { uswds } from "./look-uswds-tokens.ts"

const { value } = dataJson(
  "uswds-theme-colors.json",
  Schema.Struct({ tokens: Schema.Record(Schema.String, Schema.Struct({ value: Schema.String })) })
)
const baseDark = value.tokens["base-dark"]?.value
if (baseDark === undefined) throw new Error("uswds-theme-colors.json has no base-dark")

/** USWDS's look with one token swapped: dark text from base-lightest to base-dark. */
export const broken: Look.Override = { ...uswds, dark: { ...uswds.dark, text: baseDark } }

export const problems = Look.audit(Look.merge(Look.standard, broken))

/** A fix's `replace` of one token (`/dark/text`), applied to the look. */
const replace = (look: Look.Override, op: { readonly path: string; readonly value?: unknown }): Look.Override => {
  const [scheme = "", token = ""] = String.split(op.path, "/").slice(1)
  const palette = scheme === "light" ? look.light : scheme === "dark" ? look.dark : undefined
  return palette === undefined ? look : { ...look, [scheme]: { ...palette, [token]: op.value } }
}

/** The look with every problem's fix applied, and what the audit finds in it. */
export const fixed = Array.reduce(Array.flatMap(problems, (p) => p.fix ?? []), broken, replace)
export const again = Look.audit(Look.merge(Look.standard, fixed))
