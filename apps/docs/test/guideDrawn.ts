/**
 * A guide's drawings as the build draws them (src/build/guides.ts): its diagram blocks, with its own types, and each example
 * it shows, drawn as its sheet draws it, with the drawings it adds.
 */
import type * as Diagram from "effect-diagram/Diagram"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import { altOf, drawAlso, drawBlocks, type Drawing, forms, prepareExample } from "../src/draw.ts"
import type { Example } from "../src/Example.ts"
import type { Drawn, Shown } from "../src/guidesPage.ts"
import type * as Page from "../src/Page.ts"
import { playHref } from "../src/playLink.ts"
import { isKey } from "../src/types.ts"
import { extension } from "../src/views.ts"

/** An example as a guide shows it. */
export const shownOf = (e: Example): Shown => {
  const p = prepareExample(e)
  const key = e.types[0] ?? ""
  return {
    example: e,
    drawing: { _tag: "forms", forms: forms(p) },
    alt: altOf(p),
    also: drawAlso(e, p),
    href: isKey(key) || key === "custom" ? playHref(e.id, e.format, key) : undefined,
    file: `${e.id}.${extension[e.format]}`
  }
}

/** The examples a guide shows, by id. */
export const shownIds = (doc: Page.Page): ReadonlyArray<string> =>
  Array.flatMap(doc.blocks, (b) => (b._tag === "shows" ? [b.example] : []))

/** What a guide's page draws, and each example's drawing for the character, from the examples it shows. */
export const drawnOf = (
  doc: Page.Page,
  own: Readonly<Record<string, Diagram.Any>>,
  examples: ReadonlyArray<Example>
): Drawn & { readonly shownDrawing: (example: string) => Drawing | undefined } => {
  const byId = new Map(
    Array.map(shownIds(doc), (id) => {
      const e = Array.findFirst(examples, (x) => x.id === id)
      if (Option.isNone(e)) throw new Error(`guide ${doc.id} shows ${id}, which is not among the examples loaded`)
      return [id, shownOf(e.value)] as const
    })
  )
  const shownDrawing = (id: string): Drawing | undefined => byId.get(id)?.drawing
  return { drawings: drawBlocks(doc, own, shownDrawing), shown: (id) => byId.get(id), shownDrawing }
}
