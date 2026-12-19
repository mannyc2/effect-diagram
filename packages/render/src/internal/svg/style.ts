/**
 * The CSS a drawing carries: its palette as custom properties per scheme, its faces as `@font-face`, and the
 * container-query rules `responsive` switches drawings with.
 */
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import { cssVariable, num, quoted, safeCssValue, safeFontSrc } from "./escape.ts"
import { isText } from "./tags.ts"

type Palette = Scene.Scene["palette"]

export const css = (palette: Palette, scheme: Look.Scheme, at = ".ed-root", extra = ""): string => {
  const block = (dark: boolean) => {
    const vars = Array.flatMap(Record.toEntries(palette), ([k, v]) => {
      const c = dark ? v.dark ?? v.light : v.light
      return safeCssValue(c) ? [`${cssVariable(k)}:${c}`] : []
    })
    return `{${Array.join(extra === "" ? vars : Array.append(vars, extra), ";")}}`
  }
  return scheme === "attribute"
    ? `${at}${block(false)}[data-theme="dark"] ${at},${at}[data-theme="dark"]${block(true)}`
    : scheme === "auto"
    ? `${at}${block(false)}@media (prefers-color-scheme:dark){${at}${block(true)}}`
    : at + block(scheme === "dark")
}

/** A face's `@font-face`; none for an address outside http(s), safe relative paths, or base64 font data. */
export const face = (f: Text.FontFace): string => {
  if (!safeFontSrc(f.src)) return ""
  const style = f.style === "italic" ? "italic" : "normal"
  return `@font-face{font-family:${quoted(f.family)};src:url("${f.src}");font-weight:${
    Array.join(Array.map([f.weight].flat(), num), " ")
  };font-style:${style};font-display:block}`
}

export const fontsOf = (scene: Scene.Scene) => Array.flatMap(scene.marks, (m) => (isText(m) ? [m.font] : []))

/** One face per family, style and file, with the weights drawn. */
export const facesOf = (fonts: ReadonlyArray<Text.Font>): Array<Text.FontFace> => {
  const by = new Map<string, Text.FontFace>()
  for (const f of fonts) {
    if (f.src === undefined) continue
    const style = f.style ?? "normal"
    const key = `${f.family}\n${style}\n${f.src}`
    const w = [f.weight ?? 400, by.get(key)?.weight ?? []].flat()
    by.set(key, {
      family: f.family,
      weight: [Number.ReducerMin.combineAll(w), Number.ReducerMax.combineAll(w)],
      style,
      src: f.src
    })
  }
  return [...by.values()]
}

/** Drawings by the width each starts at. */
const BY_FROM: Order.Order<{ readonly from: number }> = /*#__PURE__*/ Order.mapInput(Order.Number, (d) => d.from)

/**
 * Container-query rules for drawings by the width each starts at (`from`), as `responsive` writes them: each
 * drawing once (the last of a width), sorted, with its class from `nameOf` and the rule that shows it alone in its
 * range, in CSS ranges (`width < Xpx`) so no subpixel width falls between two; `css` holds every rule. Plain.
 * @stability unstable
 */
export const containerRules = <T extends { readonly from: number }>(
  drawings: ReadonlyArray<T>,
  nameOf: (query: string, index: number, sorted: ReadonlyArray<T>) => string
) => {
  const byFrom = Array.sort(drawings, BY_FROM)
  const sorted = Array.filter(byFrom, (d, i) => byFrom[i + 1]?.from !== d.from)
  const entries = Array.map(sorted, (item, i) => {
    const next = sorted[i + 1]
    const bounds = [i > 0 && `(min-width:${num(item.from)}px)`, next && `(width < ${num(next.from)}px)`]
    const q = Array.join(Array.filter(bounds, Predicate.isString), " and ") || "(min-width:0px)"
    const name = nameOf(q, i, sorted)
    return { item, name, rule: `.${name}{display:none}@container ${q}{.${name}{display:block}}` }
  })
  return { entries, css: Array.join(Array.map(entries, (e) => e.rule), "") }
}
