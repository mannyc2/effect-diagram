/**
 * Paint blended: a colour written out blends with another in premultiplied OKLab (`Color.mixMany`), or along an OKLCH
 * hue arc when a two-way blend asks; a palette token, read through the palettes, blends as its light and its dark
 * colour apart, under a token of the mix (`tokenMix`); the ink a text or an icon is drawn in where it names no fill;
 * and the contrast guard, which keeps a text's colour legible against the fill under it while both blend, in the light
 * palette and the dark. Plain.
 */
import * as Color from "@effect-diagram/scene/Color"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import { isIcon, isText } from "./marks.ts"

type Mark = Scene.Mark

/** The colour space a blend takes: premultiplied OKLab, or (two-way only) OKLCH the shorter or longer way round. */
export type Space = "oklab" | "oklch-shorter" | "oklch-longer"

/** How a text keeps its contrast while it blends: `hold` holds its one colour, `crossfade` fades its colours over. */
export interface Contrast {
  readonly min: number
  readonly policy: "hold" | "crossfade"
}

/** Whether a value reads as a colour. */
const reads = (v: string): boolean => Option.isSome(Color.toOklab(v))

/** Whether a paint value is a colour to blend: it reads as one and names none of the palettes' tokens. */
export const isLiteral = (v: string | undefined, tokens: (k: string) => boolean): v is string =>
  v !== undefined && !tokens(v) && reads(v)

/** Colours read to be blended at any weights: as written, and in OKLab (none when one does not read). */
export interface Shades {
  readonly css: ReadonlyArray<string>
  readonly labs: ReadonlyArray<Color.Oklab> | undefined
}

/** Colours read once, for `mixShades`. */
export const shadesOf = (css: ReadonlyArray<string>): Shades => ({
  css,
  labs: Option.getOrUndefined(Option.all(Array.map(css, Color.toOklab)))
})

/**
 * OKLab colours blended by weight, each at its alpha (premultiplied), as `Color.mixMany` blends the colours they were
 * read from, and written as it writes them; none when the weights do not sum above zero or the counts differ.
 */
const mixLabs = (labs: ReadonlyArray<Color.Oklab>, weights: ReadonlyArray<number>): Option.Option<string> => {
  if (labs.length === 0 || labs.length !== weights.length) return Option.none()
  let total = 0
  for (const w of weights) total += w
  if (!(total > 0 && globalThis.Number.isFinite(total))) return Option.none()
  let L = 0
  let a = 0
  let b = 0
  let alpha = 0
  for (const [i, lab] of labs.entries()) {
    const k = ((weights[i] ?? 0) / total) * lab[3]
    L += k * lab[0]
    a += k * lab[1]
    b += k * lab[2]
    alpha += k
  }
  return Option.some(alpha > 0 ? Color.fromOklab(L / alpha, a / alpha, b / alpha, alpha) : Color.fromOklab(0, 0, 0, 0))
}

/** Colours read (`shadesOf`) blended by weight in `space` (OKLCH only for two); none when one does not read. */
export const mixShades = (
  { css, labs }: Shades,
  weights: ReadonlyArray<number>,
  space: Space = "oklab"
): Option.Option<string> => {
  const a = css[0]
  const b = css[1]
  if (css.length === 2 && a !== undefined && b !== undefined && space !== "oklab") {
    const wa = weights[0] ?? 0
    const wb = weights[1] ?? 0
    const sum = wa + wb
    return sum > 0
      ? Color.mix(a, b, wb / sum, { space: "oklch", hue: space === "oklch-longer" ? "longer" : "shorter" })
      : Option.none()
  }
  return labs === undefined ? Option.none() : mixLabs(labs, weights)
}

/** Some colours read, and the last mix made of them: its weights, its space and what it came to. */
interface Mixed {
  readonly shades: Shades
  readonly weights: ReadonlyArray<number>
  readonly space: Space
  readonly out: Option.Option<string>
}

/** How many lists of colours `mixColors` keeps the last mix of: a drawing's are few, an author's stream unbounded. */
const KEPT = 256

/** The last mix of each list of colours: a frame's marks change colour together, so most ask for one just made. */
const mixed = /*#__PURE__*/ new Map<string, Mixed>()

/** Colours blended by weight in `space` (OKLCH only for two); none when one does not read. */
export const mixColors = (
  colors: ReadonlyArray<string>,
  weights: ReadonlyArray<number>,
  space: Space = "oklab"
): Option.Option<string> => {
  const key = Array.join(colors, "\u0000")
  const last = mixed.get(key)
  if (
    last !== undefined && last.space === space && last.weights.length === weights.length &&
    Array.every(weights, (w, i) => w === last.weights[i])
  ) return last.out
  const shades = last?.shades ?? shadesOf(colors)
  const out = mixShades(shades, weights, space)
  if (last === undefined && mixed.size >= KEPT) {
    for (const oldest of mixed.keys()) {
      mixed.delete(oldest)
      break
    }
  }
  mixed.set(key, { shades, weights, space, out })
  return out
}

/**
 * How a blend reads paint: what names a palette token, a value's swatch in a state's palette and in the blend's (a
 * mix's, a token's, a written colour's own; none for a value that reads as no colour), and a mix's token.
 */
export interface Paints {
  readonly isToken: (k: string) => boolean
  readonly swatchIn: (state: number, value: string) => Scene.Swatch | undefined
  readonly swatchOf: (value: string) => Scene.Swatch | undefined
  readonly tokenOf: (swatch: Scene.Swatch) => string
}

/** A text's 32-bit unsigned hash (`h * 31 + code point`, per code point): what a mix's token is named by. */
const hashOf = (text: string): number => {
  let h = 0
  // pattern-exception: PAT-04 — per character of every mix's name, every frame (bench: 225 ns a name through Effect's String and Option, 72 ns native)
  // oxlint-disable-next-line effecttsgo/prefer-effect-string
  for (const c of text) h = (h * 31 + (c.codePointAt(0) ?? 0)) >>> 0
  return h
}

/** What a text or an icon is filled with where its palette has no ink for it: black, SVG's own fill. */
export const BLACK = "#000000"
const WHITE = "#ffffff"

/**
 * The ink a mark is filled with where it names no fill, as the writers draw it (`describeMark`): its palette's `text`
 * for a text, `text2` for an icon; none for any other mark, which is filled with nothing there.
 */
export const inkOf = (mark: Mark): string | undefined => isText(mark) ? "text" : isIcon(mark) ? "text2" : undefined

/** An ink as a state draws it: its palette's token, or black where that palette lacks it. */
export const inkIn = (ink: string, state: number, paints: Pick<Paints, "swatchIn">): string =>
  paints.swatchIn(state, ink) === undefined ? BLACK : ink

/** Whether two swatches read alike in the light palette and the dark. */
const sameSwatch = (a: Scene.Swatch, b: Scene.Swatch): boolean =>
  a.light === b.light && (a.dark ?? a.light) === (b.dark ?? b.light)

/**
 * The paints of a blend of `states`, whose palettes merge to `palette`. A written colour's swatch is itself in both
 * palettes. A swatch mixed from tokens goes in `mixes` under a token named by a short hash of its colours
 * (`mix-1x2y3z`), so it travels as any token does, light and dark; a name a palette holds for another is passed over.
 */
export const paintsOf = (
  states: ReadonlyArray<Pick<Scene.Scene, "palette">>,
  palette: Scene.Scene["palette"],
  mixes: Map<string, Scene.Swatch>
): Paints => {
  const held = (name: string) => mixes.get(name) ?? (Record.has(palette, name) ? palette[name] : undefined)
  return {
    isToken: (k) => Array.some(states, (s) => Record.has(s.palette, k)),
    swatchIn: (state, value) => {
      const own = states[state]?.palette ?? {}
      if (Record.has(own, value)) return own[value]
      return reads(value) ? { light: value } : undefined
    },
    swatchOf: (value) => held(value) ?? (reads(value) ? { light: value } : undefined),
    tokenOf: (swatch) => {
      let name = `mix-${hashOf(`${swatch.light} ${swatch.dark ?? swatch.light}`).toString(36)}`
      // A name another swatch already holds takes an `x` until it is free or holds this one.
      while (true) {
        const other = held(name)
        if (other === undefined || sameSwatch(other, swatch)) break
        name = `${name}x`
      }
      mixes.set(name, swatch)
      return name
    }
  }
}

/** Swatches read to be blended at any weights, their light and their dark colours apart. */
export interface Swatches {
  readonly light: Shades
  readonly dark: Shades
}

/**
 * Each value's swatch (a token's in the palette of the state that paints with it, a written colour's its own), read to
 * be blended. None where a value reads as neither, or every one reads alike.
 */
export const swatchesOf = (
  values: ReadonlyArray<string | undefined>,
  states: ReadonlyArray<number>,
  paints: Pick<Paints, "swatchIn">
): Swatches | undefined => {
  const swatches: Array<Scene.Swatch> = []
  for (const [j, v] of values.entries()) {
    const s = v === undefined ? undefined : paints.swatchIn(states[j] ?? -1, v)
    if (s === undefined) return undefined
    swatches.push(s)
  }
  const first = swatches[0]
  if (first === undefined || Array.every(swatches, (s) => sameSwatch(s, first))) return undefined
  const light = shadesOf(Array.map(swatches, (s) => s.light))
  return Array.every(swatches, (s) => s.dark === undefined || s.dark === s.light)
    ? { light, dark: light }
    : { light, dark: shadesOf(Array.map(swatches, (s) => s.dark ?? s.light)) }
}

/** Swatches (`swatchesOf`) mixed by weight, light and dark apart, under a token of the mix. */
export const mixSwatches = (
  { dark, light }: Swatches,
  weights: ReadonlyArray<number>,
  paints: Pick<Paints, "tokenOf">,
  space: Space | undefined
): string | undefined => {
  const l = mixShades(light, weights, space)
  const d = dark === light ? l : mixShades(dark, weights, space)
  return Option.isSome(l) && Option.isSome(d) ? paints.tokenOf({ light: l.value, dark: d.value }) : undefined
}

/**
 * Colours some of which name palette tokens, mixed by weight as each palette reads them (`swatchesOf`), under a token
 * of the mix. None where a value reads as neither a token nor a colour, or every one reads alike.
 */
export const tokenMix = (
  values: ReadonlyArray<string | undefined>,
  states: ReadonlyArray<number>,
  weights: ReadonlyArray<number>,
  paints: Paints,
  space: Space | undefined
): string | undefined => {
  const swatches = swatchesOf(values, states, paints)
  return swatches === undefined ? undefined : mixSwatches(swatches, weights, paints, space)
}

/**
 * The fill of the shape a text stands on: the nearest earlier shape whose fill is a written colour or a palette token
 * and whose box holds the text's middle.
 */
export const background = (
  marks: ReadonlyArray<Mark>,
  i: number,
  tokens: (k: string) => boolean
): string | undefined => {
  const t = marks[i]
  if (t === undefined) return undefined
  const b = Scene.bounds([t])
  const x = b.x + b.width / 2
  const y = b.y + b.height / 2
  // The nearest shape below is the first found walking back from the text.
  for (let j = i - 1; j >= 0; j--) {
    const m = marks[j]
    const fill = m?.paint?.fill
    if (m === undefined || isText(m) || fill === undefined || !(tokens(fill) || isLiteral(fill, tokens))) {
      continue
    }
    const c = Scene.bounds([m])
    const inside = Number.between(x, { minimum: c.x, maximum: c.x + c.width }) &&
      Number.between(y, { minimum: c.y, maximum: c.y + c.height })
    if (inside) return fill
  }
  return undefined
}

/** The contrast of two colours, 1 when either does not read. */
export const ratio = (a: string, b: string): number => Option.getOrElse(Color.ratio(a, b), () => 1)

/** The contrast of a text in `colour` at `opacity` on `bg`: its colour as drawn over the fill, against the fill. */
export const seen = (colour: string, bg: string, opacity: number): number =>
  ratio(opacity < 1 ? Color.over(colour, bg, Math.max(0, opacity)) : colour, bg)

/** A value as the blend draws state `state`'s: itself, or a token of its swatch where the blend's palette reads it apart. */
export const drawnAs = (paints: Paints, state: number, value: string): string => {
  const own = paints.swatchIn(state, value)
  const read = paints.swatchOf(value)
  return own === undefined || (read !== undefined && sameSwatch(own, read)) ? value : paints.tokenOf(own)
}

/**
 * A text the guard keeps legible: the colours it blends from, by weight, and the least contrast it may fall to in the
 * light palette and in the dark.
 */
export interface Guarded {
  readonly colours: ReadonlyArray<readonly [string, number]>
  /**
   * In each palette, `min`, or the lowest of the ends' own contrasts there when one is under it: the guard never pops
   * a text at an end.
   */
  readonly floor: { readonly light: number; readonly dark: number }
  /**
   * How much of the text the frame draws, when it fades in or out (under 1): its contrast is then read at its steady
   * state, its drawn opacity over its presence, for a text nearly gone can stand at no floor; its opacity ramps as
   * drawn. None, or 1, for a text drawn whole, read at its drawn opacity.
   */
  readonly presence?: number | undefined
}

/** The opacity a text's contrast is read at: as drawn, or at its steady state while it fades (`presence` under 1). */
const steadyOf = (drawn: number, presence: number | undefined): number =>
  presence === undefined || !(presence < 1) ? drawn : Math.min(1, drawn / presence)

/** A text's contrast at each of its ends, in the light palette and the dark (none for an end on no fill that reads). */
export type Ends = ReadonlyArray<readonly [light: number, dark: number]>

/** The floor of a text whose ends stand so, in each palette: `min`, or the lowest end's own when that is under it. */
export const floorsOf = (min: number, ends: Ends): Guarded["floor"] => ({
  light: Array.reduce(ends, min, (f, [light]) => Math.min(f, light)),
  dark: Array.reduce(ends, min, (f, [, dark]) => Math.min(f, dark))
})

/**
 * Black or white, the one a text in `colour` is held toward on `bg`: the one on its own side of the fill (black for a
 * text darker than it) while that one can stand at `floor` there, else the other while it can, else whichever reads
 * better. A text dark at both its ends so stays dark over a fill white reads better on, and one that goes from darker
 * than its fill to lighter turns once, where its own side can hold the floor no longer.
 */
const extremeOf = (colour: string, bg: string, floor: number, opacity: number): string => {
  const black = seen(BLACK, bg, opacity)
  const white = seen(WHITE, bg, opacity)
  const text = ratio(colour, BLACK)
  const fill = ratio(bg, BLACK)
  if (text < fill && black >= floor) return BLACK
  if (text > fill && white >= floor) return WHITE
  return black >= white ? BLACK : WHITE
}

/**
 * `colour` taken toward black or white (`extremeOf`) just far enough to stand at `floor` on `bg`, drawn at `opacity`:
 * itself when it does, and the extreme when even that falls short. Continuous in `colour` and `bg` while the text
 * keeps its side, so a held text darkens or lightens as the fill under it changes.
 */
const legible = (colour: string, bg: string, floor: number, opacity: number): string => {
  if (seen(colour, bg, opacity) >= floor) return colour
  const extreme = extremeOf(colour, bg, floor, opacity)
  if (seen(extreme, bg, opacity) < floor) return extreme
  let lo = 0
  let hi = 1
  let best = extreme
  // A bisection: each step halves the share toward the extreme that still reads.
  for (let k = 0; k < 24; k++) {
    const mid = (lo + hi) / 2
    const c = Option.getOrUndefined(Color.mix(colour, extreme, mid))
    if (c !== undefined && seen(c, bg, opacity) >= floor) {
      hi = mid
      best = c
    } else lo = mid
  }
  return best
}

/** Names under none of `taken`: `id~1`, `id~2` and on, each the first no mark has and none given before it. */
export const namer = (taken: Set<string>) => (id: string): string => {
  let k = 1
  while (taken.has(`${id}~${k}`)) k++
  const name = `${id}~${k}`
  taken.add(name)
  return name
}

/** A palette's two readings of one fill, light and dark: what a text stands at in each. */
type Both = readonly [light: string, dark: string]

/** A colour as each palette reads it: a token's two, or a written one (or one that reads as none) as itself in both. */
const bothOf = (value: string, paints: Pick<Paints, "swatchOf">): Both => {
  const s = paints.swatchOf(value)
  return s === undefined ? [value, value] : [s.light, s.dark ?? s.light]
}

/** Colours laid one over another in sRGB, as a browser composites them, each by its share of the whole. */
const stacked = (colours: ReadonlyArray<string>, shares: ReadonlyArray<number>): string => {
  let out = colours[0] ?? BLACK
  let under = shares[0] ?? 0
  for (let k = 1; k < colours.length; k++) {
    const share = shares[k] ?? 0
    under += share
    if (share > 0) out = Color.over(colours[k] ?? BLACK, out, share / under)
  }
  return out
}

/** How many halvings find the shares two texts cross-fade at: to a 4096th of the way. */
const HALVINGS = 12

/**
 * The shares texts in `colours`, each legible on `bg` alone, are drawn at to cross-fade by `weights` and still read:
 * the weights themselves where the texts, one over another, stand at the floor, else as little toward the heaviest
 * (the earlier of two alike) alone as they need to stand there. Two colours either side of the fill cannot cross it
 * and be read, so theirs go over where they weigh alike instead.
 */
const sharesOf = (
  colours: ReadonlyArray<Both>,
  weights: ReadonlyArray<number>,
  bg: Both,
  floor: Guarded["floor"],
  opacity: number
): ReadonlyArray<number> => {
  const sum = Array.reduce(weights, 0, (s, w) => s + Math.max(0, w))
  const own = Array.map(weights, (w) => (sum > 0 ? Math.max(0, w) / sum : 1 / weights.length))
  const top = Array.reduce(own, 0, (most, w, k) => (w > (own[most] ?? 0) ? k : most))
  const toward = (q: number) => Array.map(own, (w, k) => (1 - q) * w + (k === top ? q : 0))
  const alone = colours[top] ?? [BLACK, BLACK]
  const reads = (side: 0 | 1, least: number, shares: ReadonlyArray<number>) =>
    seen(stacked(Array.map(colours, (c) => c[side]), shares), bg[side], opacity) >=
      Math.min(least, seen(alone[side], bg[side], opacity))
  const legibly = (shares: ReadonlyArray<number>) => reads(0, floor.light, shares) && reads(1, floor.dark, shares)
  if (legibly(own)) return own
  let lo = 0
  let hi = 1
  for (let k = 0; k < HALVINGS; k++) {
    const mid = (lo + hi) / 2
    if (legibly(toward(mid))) hi = mid
    else lo = mid
  }
  return toward(hi)
}

/** How a guarded text stands in a frame: its opacity there, the one its contrast is read at, and the fill under it. */
interface Standing {
  readonly drawn: number
  readonly opacity: number
  readonly under: Both
}

/**
 * A text cross-faded through its colours: drawn once in each, taken legible alone, one over another at the shares that
 * keep them legible together (`sharesOf`), all of them as opaque as the text is drawn. The one drawn most keeps the
 * text's name and each other takes a new one; one with no share is not drawn.
 */
const crossfadedIn = (
  m: Mark,
  g: Guarded,
  { drawn, opacity, under }: Standing,
  paints: Pick<Paints, "swatchOf" | "tokenOf">,
  named: (id: string) => string
): ReadonlyArray<Mark> => {
  const colours = Array.map(g.colours, ([c]): Both => {
    const [light, dark] = bothOf(c, paints)
    return [legible(light, under[0], g.floor.light, opacity), legible(dark, under[1], g.floor.dark, opacity)]
  })
  const shares = sharesOf(colours, Array.map(g.colours, ([, w]) => w), under, g.floor, opacity)
  const top = Array.reduce(shares, 0, (most, s, k) => (s > (shares[most] ?? 0) ? k : most))
  const out: Array<Mark> = []
  let above = 0
  // From the top down: a text under others shows through what they leave, so its own opacity makes up its share.
  for (let k = colours.length - 1; k >= 0; k--) {
    const share = shares[k] ?? 0
    const [light, dark] = colours[k] ?? [BLACK, BLACK]
    if (share > 0) {
      out.push({
        ...m,
        id: k === top ? m.id : named(m.id),
        paint: {
          ...m.paint,
          fill: light === dark ? light : paints.tokenOf({ light, dark }),
          opacity: Math.min(1, (drawn * share) / Math.max(1e-9, 1 - drawn * above))
        }
      })
    }
    above += share
  }
  return Array.reverse(out)
}

/**
 * Texts kept legible: each guarded text whose blended colour, drawn at its opacity (at its steady state while it fades
 * in or out: `presence`), falls under its floor against the fill under it, in the light palette or the dark (a palette
 * token, a mix's too, the fill's as the text's, read as each palette reads it; a text that names no fill, in its ink; a
 * value that reads as no colour stands at 1), is taken toward black or white just far enough to stand at the floor, in
 * each palette apart, under a token of the two where they differ (`hold`); or, when it blends between colours that
 * differ, is drawn in each of them, one over another, at shares that keep them together at the floor, each but the one
 * drawn most under a name no mark has, `id~1` and on (`crossfade`). A text's opacity is never changed: its copies
 * together are as opaque as it is drawn, and a fading text ramps.
 */
export const guard = (
  marks: ReadonlyArray<Mark>,
  texts: ReadonlyMap<string, Guarded>,
  contrast: Pick<Contrast, "policy">,
  paints: Pick<Paints, "isToken" | "swatchOf" | "tokenOf">
): ReadonlyArray<Mark> => {
  if (texts.size === 0) return marks
  let fresh: ((id: string) => string) | undefined
  const tokens = (k: string) => paints.isToken(k) || paints.swatchOf(k) !== undefined
  return Array.flatMap(marks, (m, i): ReadonlyArray<Mark> => {
    const g = isText(m) ? texts.get(m.id) : undefined
    // A text the frame does not draw yet (or any more) reads as nothing: no colour to hold.
    if (g === undefined || (g.presence !== undefined && !(g.presence > 0))) return [m]
    const fill = background(marks, i, tokens)
    if (fill === undefined) return [m]
    const under = bothOf(fill, paints)
    const ink = inkOf(m) ?? BLACK
    const [light, dark] = bothOf(m.paint?.fill ?? (paints.swatchOf(ink) === undefined ? BLACK : ink), paints)
    const drawn = m.paint?.opacity ?? 1
    const opacity = steadyOf(drawn, g.presence)
    if (seen(light, under[0], opacity) >= g.floor.light && seen(dark, under[1], opacity) >= g.floor.dark) return [m]
    const distinct = new Set(Array.map(g.colours, ([c]) => c)).size > 1
    if (contrast.policy === "crossfade" && distinct) {
      const named = (fresh ??= namer(new Set(Array.map(marks, (n) => n.id))))
      return crossfadedIn(m, g, { drawn, opacity, under }, paints, named)
    }
    const l = legible(light, under[0], g.floor.light, opacity)
    const d = legible(dark, under[1], g.floor.dark, opacity)
    return [{ ...m, paint: { ...m.paint, fill: l === d ? l : paints.tokenOf({ light: l, dark: d }) } }]
  })
}
