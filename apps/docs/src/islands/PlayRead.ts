/**
 * The playground's reading and drawing, which its island (Play.ts) loads with the first text it reads: reading.ts
 * with the readers of the types the text names, salvage, and the drawing as a `Figure` that re-forms with its box.
 * The island draws the forms itself, once per text, with the bundled tables the server measures with, and hands them
 * to the view.
 */
import * as Diagram from "effect-diagram/Diagram"
import type * as Problem from "effect-diagram/Problem"
import * as Text from "effect-diagram/Text"
import { Figure } from "effect-diagram/ui"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import type { Format } from "../Example.ts"
import { keys } from "../keys.ts"
import type { Key } from "../keys.ts"
import { type Codecs, reading } from "../reading.ts"
import type { Out, Shown } from "./playTypes.ts"

/** A problem as the playground lists it. */
export const shown = (p: Problem.Problem): Shown => ({
  code: p.code,
  severity: p.severity,
  at: p.at,
  message: p.message,
  ...(p.span === undefined ? {} : { line: p.span.line }),
  ...(p.fix === undefined || p.fix.length === 0
    ? {}
    : { fix: Array.join(Array.map(p.fix, (op) => op.description ?? `${op.op} ${op.path}`), "; ") })
})

// pattern-exception: PAT-14 — a one-entry memo of the outcome by text, format and type, which the view reads on every render: the same text gives the same outcome, whose figure keeps its forms by its model, and a Map would keep every text typed; it stays until a measurement clears one
// oxlint-disable-next-line effect-diagram/no-module-let
let last: { readonly key: string; readonly out: Out } | undefined
const named = new WeakMap<object, Readonly<Record<Key, string>>>()

/** Each type's diagram name, from the table the playground's props carry. */
const namesOf = (types: Readonly<Record<Key, { readonly name: string }>>): Readonly<Record<Key, string>> => {
  const known = named.get(types)
  if (known !== undefined) return known
  const names = Record.fromEntries(Array.map(keys, (k) => [k, types[k].name])) as Record<Key, string>
  named.set(types, names)
  return names
}

/** Every form of a model between 320 and 1440 px, as the docs draw them (draw.ts), measured with the bundled tables. */
const formsOf = (diagram: Diagram.Any, model: unknown) =>
  Array.map(
    Effect.runSync(
      Effect.provideService(
        Diagram.responsive(diagram, model, { min: 320, max: 1440 }),
        Text.TextMetrics,
        Text.metricsBuiltin
      )
    ),
    (f) => ({ from: f.from, scene: f.drawn.scene })
  )

/**
 * The text read (in its format, or the one it looks like), salvaged and drawn, once per distinct text, format and
 * type: the view runs on every render, and the figure is handed the same forms each time.
 */
export const outcome = (
  codecs: Codecs,
  types: Readonly<Record<Key, { readonly name: string }>>,
  text: string,
  format: Format | undefined,
  type: Key | undefined
): Out => {
  const key = `${format ?? ""}\u0000${type ?? ""}\u0000${text}`
  if (last?.key === key) return last.out
  const r = reading(codecs, namesOf(types))
  const f = format ?? r.detect(text)
  const read = r.read(f, text, type)
  const out: Out = Result.isFailure(read)
    ? { format: f, problems: Array.map(read.failure, shown) }
    : (() => {
      const { diagram, model, problems } = read.success
      const salvaged = Diagram.salvage(diagram, model)
      const forms = formsOf(diagram, salvaged.model)
      return {
        format: f,
        problems: Array.map([...problems, ...salvaged.problems], shown),
        draw: (h) => Figure(h, forms, { scheme: "auto" })
      }
    })()
  last = { key, out }
  return out
}
