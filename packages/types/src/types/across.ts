/**
 * The forms of a type that runs across or down (`Sheet.wideNarrow`), the wide one with what it needs: a board far wider
 * than its room is not drawn across only to be drawn again down the page.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import * as S from "@effect-diagram/core/kit/Sheet"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"

/** What a drawing across comes to: its width with its margins, 0 where that can't be told, and its words' sizes. */
export interface Across {
  readonly width: number
  readonly sizes: ReadonlyArray<number>
}

/** The size some parts' words are set in, all in one: the first's that show something, those after it not measured. */
export const sizeOf = <A>(parts: ReadonlyArray<A>, words: (part: A) => S.Words): ReadonlyArray<number> =>
  Option.toArray(Array.findFirst(parts, (part) => {
    const { box, font } = words(part)
    return Array.some(box.lines, String.isNonEmpty) ? Option.some(font.size) : Option.none()
  }))

const UNKNOWN: Fit.Need = { width: 0, smallestText: 0 }

/**
 * `Sheet.wideNarrow`, the wide form asking `across` before it is drawn. Nothing is said, and so it is drawn, where the
 * author's rules may widen or move what it places, within a pixel of its room, where rounding decides, and of no number.
 */
export const wideNarrow = <M>(
  across: (model: M, attempt: Diagram.DrawAttempt) => Across
): ReadonlyArray<Fit.Form<M>> => {
  const needs = (model: M, attempt: Diagram.DrawAttempt): Fit.Need => {
    const { settings: { direction, rules = [] }, width: room = Infinity } = attempt
    if (rules.length > 0 || direction === "TB") return UNKNOWN
    const { sizes, width } = across(model, attempt)
    if (!(width > room + 1)) return UNKNOWN
    // Rounded up as the sheet rounds its scene.
    return {
      width: Math.ceil(width - 1e-6),
      smallestText: sizes.length === 0 ? 0 : Number.ReducerMin.combineAll(sizes)
    }
  }
  return Array.map(S.wideNarrow<M>(), (form) => (form.name === "wide" ? { ...form, needs } : form))
}
