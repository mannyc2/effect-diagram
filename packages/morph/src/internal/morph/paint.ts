/**
 * Paint blended: a colour written out blends with another in premultiplied OKLab (`Color.mixMany`), or along an OKLCH
 * hue arc when a two-way blend asks; a palette token, read through the palettes, blends as its light and its dark
 * colour apart, under a token of the mix (`tokenMix`); and the contrast guard, which keeps a text's colour legible
 * against the fill under it while both blend, in the light palette and the dark. Plain.
 */
import * as Color from "@effect-diagram/scene/Color"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"

type Mark = Scene.Mark

/** The colour space a blend takes: premultiplied OKLab, or (two-way only) OKLCH the shorter or longer way round. */
export type Space = "oklab" | "oklch-shorter" | "oklch-longer"

/** How a text keeps its contrast while it blends: `hold` keeps the more legible colour, `crossfade` fades the two. */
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

/** Whether two swatches read alike in the light palette and the dark. */
const sameSwatch = (a: Scene.Swatch, b: Scene.Swatch): boolean =>
  a.light === b.light && (a.dark ?? a.light) === (b.dark ?? b.light)

/**
 * The paints of a blend of `states`, whose palettes merge to `palette`. A written colour's swatch is itself in both
 * palettes. A swatch mixed from tokens goes in `mixes` under a token named by a short hash of its colours
 * (`mix-1x2y3z`), so it travels as any token does, light and dark; a name a palette holds for another is passed over.
 */
export const paintsOf = (
  states: ReadonlyArray<Scene.Scene>,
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
    if (m === undefined || m._tag === "Text" || fill === undefined || !(tokens(fill) || isLiteral(fill, tokens))) {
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

/**
 * The floor of a text whose ends stand at contrasts `ends` (none when an end has no written fill under it): `min`,
 * or the lowest end's when that is under it.
 */
export const floorOf = (min: number, ends: ReadonlyArray<number>): number =>
  Array.reduce(ends, min, (f, r) => Math.min(f, r))

const BLACK = "#000000"
const WHITE = "#ffffff"

/**
 * `colour` taken toward black or white (whichever reads better on `bg` at `opacity`) just far enough to stand at `floor` on it,
 * drawn at `opacity`: itself when it does, and the extreme when even that falls short. Continuous in `colour` and `bg`
 * while the same extreme reads better, so a held text darkens or lightens as the fill under it changes.
 */
const legible = (colour: string, bg: string, floor: number, opacity: number): string => {
  if (seen(colour, bg, opacity) >= floor) return colour
  const extreme = seen(BLACK, bg, opacity) >= seen(WHITE, bg, opacity) ? BLACK : WHITE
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

/**
 * Texts kept legible: each guarded text whose blended colour, drawn at its opacity (at its steady state while it fades
 * in or out: `presence`), falls under its floor against the fill under it, in the light palette or the dark (a palette
 * token, a mix's too, the fill's as the text's, read as each palette reads it; a value that reads as no colour stands
 * at 1), is taken toward black or white just far enough to stand at the floor, in each palette apart, under a token of
 * the two where they differ (`hold`); or, when it blends between colours that differ, is drawn once in each of them,
 * faded by its weight, each after the first under a name no mark has, `id~1` and on (`crossfade`). A fading text's
 * opacity is never changed: it ramps as drawn.
 */
export const guard = (
  marks: ReadonlyArray<Mark>,
  texts: ReadonlyMap<string, Guarded>,
  contrast: Contrast,
  paints: Pick<Paints, "isToken" | "swatchOf" | "tokenOf">
): ReadonlyArray<Mark> => {
  if (texts.size === 0) return marks
  let fresh: ((id: string) => string) | undefined
  return Array.flatMap(marks, (m, i): ReadonlyArray<Mark> => {
    const g = m._tag === "Text" ? texts.get(m.id) : undefined
    const fill = m.paint?.fill
    if (g === undefined || fill === undefined) return [m]
    const under = background(marks, i, (k) => paints.isToken(k) || paints.swatchOf(k) !== undefined)
    const bg = under === undefined ? undefined : paints.swatchOf(under)
    const swatch = paints.swatchOf(fill) ?? { light: fill }
    const light = swatch.light
    const dark = swatch.dark ?? swatch.light
    const drawn = m.paint?.opacity ?? 1
    // A text the frame does not draw yet (or any more) reads as nothing: no colour to hold.
    if (bg === undefined || (g.presence !== undefined && !(g.presence > 0))) return [m]
    const op = steadyOf(drawn, g.presence)
    const bl = bg.light
    const bd = bg.dark ?? bg.light
    if (seen(light, bl, op) >= g.floor.light && seen(dark, bd, op) >= g.floor.dark) return [m]
    const distinct = new Set(Array.map(g.colours, ([c]) => c)).size > 1
    if (contrast.policy === "hold" || !distinct) {
      const l = legible(light, bl, g.floor.light, op)
      const d = legible(dark, bd, g.floor.dark, op)
      return [{ ...m, paint: { ...m.paint, fill: l === d ? l : paints.tokenOf({ light: l, dark: d }) } }]
    }
    const sum = Array.reduce(g.colours, 0, (s, c) => s + c[1])
    const named = (fresh ??= namer(new Set(Array.map(marks, (n) => n.id))))
    return Array.map(g.colours, ([c, w], k) => ({
      ...m,
      id: k === 0 ? m.id : named(m.id),
      paint: { ...m.paint, fill: c, opacity: sum > 0 ? (drawn * w) / sum : drawn }
    }))
  })
}
