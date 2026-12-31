/**
 * A chart's colours by contrast job: a series' colour (`colourOf`), the order of slices' colours (`SLICES`), and per
 * look (`paints`) series colours that pass 3:1 on the canvas as lines, light fills outlined, and label colours that
 * pass 4.5:1 on their fill in both schemes.
 */
import * as Color from "@effect-diagram/scene/Color"
import * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"

/** A CSS colour the drawing can paint, or undefined. */
export const cssColor = (c: string | undefined): string | undefined =>
  c !== undefined && Option.isSome(Color.rgba(c)) ? c : undefined

/**
 * A series' colour, which every mark of it takes (a line, its wash and dots, its legend swatch, a sankey's bands): a
 * look rule's (a bar's fill, a line's stroke, else the other), else the model's own, else the look's (`fallback`).
 */
export const colourOf = (kind: "bar" | "line", st: Look.Style, own?: string, fallback = "accent"): string =>
  (kind === "bar" ? st.fill ?? st.stroke : st.stroke ?? st.fill) ?? cssColor(own) ?? fallback

/**
 * What the marks of a chart's `nth` series are made of, for a look's finish: that category, whatever colour the look's
 * series has there; nothing where the mark is in another colour (`own`), which an author gave it.
 */
export const madeOf = (
  nth: number,
  colour: string | undefined,
  own: string | undefined
): { readonly made?: Scene.Made } =>
  colour !== undefined && colour === own ? { made: { of: `categorical.${nth % 8}` } } : {}

/** Series colours in order: the accent, the strong neutral, then Okabe-Ito hues apart from the accent's blue. */
// dprint-ignore: a list of tokens
const SERIES = ["accent", "strong", "categorical.5", "categorical.2", "categorical.6", "categorical.0", "categorical.1", "categorical.3"]

/** Slice colours: the Okabe-Ito order, blue first. */
// dprint-ignore: a list of tokens
export const SLICES = ["categorical.4", "categorical.0", "categorical.2", "categorical.5", "categorical.6", "categorical.1", "categorical.3", "categorical.7"]

const DASHES: ReadonlyArray<ReadonlyArray<number> | undefined> = [undefined, [6, 3], [2, 3], [8, 3, 2, 3]]

/**
 * Contrast per look, by colour pair: a look is a value, and its colours' ratios never change. Only pairs of the look's
 * own tokens are kept, which a look has a fixed number of; a pair with an author's CSS colour is worked out each time,
 * so a preset look, never let go, cannot gather authors' colours without bound.
 */
type Worst = { readonly ratio: number; readonly scheme: string }

// Benign memo (PAT-19): a pure function of its key, so a copy or a proxy of the key only misses the cache.
const RATIOS = /*#__PURE__*/ new WeakMap<Look.Look, Map<string, Map<string, Worst>>>()

/** A label's colour per look, by fill, as `onFill` gives it: kept, as ratios are, for the look's own tokens only. */
type Ink = readonly [token: string, swatch?: Scene.Swatch]

// Benign memo (PAT-19): a pure function of its key, so a copy or a proxy of the key only misses the cache.
const INKS = /*#__PURE__*/ new WeakMap<Look.Look, Map<string, Ink>>()

/** A look's memo of one kind, made on its first use. */
const memoOf = <A>(memos: WeakMap<Look.Look, A>, look: Look.Look, make: () => A): A => {
  const known = memos.get(look)
  if (known !== undefined) return known
  const made = make()
  memos.set(look, made)
  return made
}

/** What a chart paints with in one look: contrast between colours, series colours, outlines and label colours. */
export interface Paints {
  /** The scheme where two colours (tokens or CSS) are closest in contrast: the lowest ratio, Infinity when unknown. */
  readonly worst: (a: string, b: string) => { readonly ratio: number; readonly scheme: string }
  /** The lowest contrast ratio of two colours across the look's schemes (`worst`'s ratio). */
  readonly ratio: (a: string, b: string) => number
  /** Colours for series; lines take only colours that pass 3:1 on the canvas in every scheme. */
  readonly series: (kinds: ReadonlyArray<"bar" | "line">) => ReadonlyArray<{
    readonly colour: string
    readonly dash?: ReadonlyArray<number> | undefined
  }>
  /** A fill under 3:1 on the canvas takes a 1 px edge outline. */
  readonly outline: (fill: string) => Scene.Paint
  /**
   * A label's colour on `fill`: the first of the look's text colours that passes 4.5:1 on it in every scheme, else a
   * swatch of the first that does in each scheme, black and white after the look's, named as the lint's `legible` names
   * its own. A token either way, never a literal colour, which the paint would take for an author's.
   */
  readonly onFill: (fill: string) => readonly [token: string, swatch?: Scene.Swatch]
}

const CAT_TOKEN = /^categorical\.(?:0|[1-9]\d*)$/
const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b))
const lcm = (a: number, b: number): number => (a === 0 || b === 0 ? 0 : (a / gcd(a, b)) * b)

/** A look's paints. Ratios and label colours are worked out once per look, which is a value, and kept. */
export const paints = (look: Look.Look): Paints => {
  const cache = memoOf(RATIOS, look, () => new Map<string, Map<string, Worst>>())
  const inks = memoOf(INKS, look, () => new Map<string, Ink>())
  const schemes = Look.schemesOf(look)
  const catPeriod = Array.reduce(
    Array.filter(Array.map(schemes, ([, p]) => p.categorical.length), (n) => n > 0),
    0,
    (acc, n) => (acc === 0 ? n : lcm(acc, n))
  )
  /** Fold cyclic `categorical.<N>` indices modulo the schemes' LCM so caches stay bounded on singleton looks. */
  const canonical = (c: string): string => {
    if (catPeriod <= 0 || !CAT_TOKEN.test(c)) return c
    const n = globalThis.Number(String.slice(c, 12))
    return globalThis.Number.isFinite(n) ? `categorical.${n % catPeriod}` : c
  }
  const css = (c: string, p: Look.Palette) =>
    Option.getOrElse(Option.orElse(Look.colorOf(p, c), () => Look.colorOf(look.light, c)), () => c)
  /** A token of the look's own: a colour it names (`accent`, `categorical.3`), not an author's CSS. */
  const own = (c: string) => Option.isSome(Look.colorOf(look.light, c))
  const worst = (a: string, b: string) => {
    const ka = canonical(a)
    const kb = canonical(b)
    const kept = own(ka) && own(kb)
    const row = kept ? cache.get(ka) : undefined
    const known = row?.get(kb)
    if (known !== undefined) return known
    let low: Worst = { ratio: Infinity, scheme: "light" }
    for (const [scheme, p] of schemes) {
      const r = Option.getOrUndefined(Color.ratio(css(ka, p), css(kb, p)))
      if (r !== undefined && r < low.ratio) low = { ratio: r, scheme }
    }
    if (kept) {
      if (row === undefined) cache.set(ka, new Map([[kb, low]]))
      else row.set(kb, low)
    }
    return low
  }
  const ratio = (a: string, b: string) => worst(a, b).ratio
  const strong = (t: string) => ratio(t, "canvas") >= 3
  return {
    worst,
    ratio,
    series: (kinds) => {
      // One sequence for bars and lines, so no two series share a colour; a line skips colours under 3:1. Once every
      // colour is taken the sequence starts again, and lines then take a dash so they stay apart.
      const used = new Set<string>()
      let round = 0
      return Array.map(kinds, (k) => {
        const free = (t: string) => !used.has(t) && (k === "bar" || strong(t))
        if (!Array.some(SERIES, free)) {
          used.clear()
          round++
        }
        const colour = Option.getOrElse(Array.findFirst(SERIES, free), () => "accent")
        used.add(colour)
        const dash = k === "line" ? DASHES[round % DASHES.length] : undefined
        return dash === undefined ? { colour } : { colour, dash }
      })
    },
    outline: (fill) =>
      ratio(fill, "canvas") < 3 ? { fill, stroke: "edge", strokeWidth: look.metrics.stroke.border } : { fill },
    onFill: (fill) => {
      const kf = canonical(fill)
      const known = inks.get(kf)
      if (known !== undefined) return known
      const token = Array.findFirst(["textOnAccent", "text"], (c) => ratio(c, kf) >= 4.5)
      const reads = (p: Look.Palette) => (c: string) =>
        Option.exists(Color.ratio(css(c, p), css(kf, p)), Number.isGreaterThanOrEqualTo(4.5))
      const [light = "#000000", dark = light] = Array.map(
        schemes,
        ([, p]) =>
          css(
            Option.getOrElse(
              Array.findFirst(["text", "textOnAccent", "#000000", "#ffffff"], reads(p)),
              () => "#000000"
            ),
            p
          )
      )
      const ink = Option.match(token, {
        onNone: (): Ink => [`ink-${String.replace(light + dark, /\W/g, "")}`, { light, dark }],
        onSome: (t): Ink => [t]
      })
      if (own(kf)) inks.set(kf, ink)
      return ink
    }
  }
}
