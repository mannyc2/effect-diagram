/**
 * A look checked: words at 4.5:1 and the lines that identify something at 3:1 on what they stand on (each failing
 * colour with a fix that nudges it until it passes), series colours apart, text over the floor, and the names its rules
 * use. No Schema and no Effect.
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Struct from "effect/Struct"
import * as Color from "../../Color.ts"
import { forType } from "./look.ts"
import type * as Look from "./lookTypes.ts"
import { colorOf, schemesOf } from "./palettes.ts"
import { NATIVE_MARKERS, NATIVE_SHAPES } from "./presets.ts"

type Palette = Look.Palette
/** A palette's colour tokens, which `audit` checks and `derive` settles. */
export type Key = Exclude<keyof Palette, "categorical" | "sequential" | "diverging" | "dash">

/** The colour pairs `audit` holds to 4.5:1 (words) and 3:1 (lines that identify something), by contrast job (r11). */
export const TEXT: ReadonlyArray<readonly [Key, ReadonlyArray<Key>]> = [
  ["text", ["canvas", "surface", "subtle", "muted", "accentTint"]],
  ["text2", ["canvas", "surface", "subtle", "muted", "accentTint"]],
  ["accentText", ["canvas", "accentTint", "surface"]],
  ["textOnAccent", ["accent"]]
]
export const LINES: ReadonlyArray<readonly [Key, ReadonlyArray<Key>]> = [
  ["border", ["canvas", "surface", "subtle", "muted"]],
  ["edge", ["canvas", "surface", "subtle", "accentTint"]],
  ["accentLine", ["accentTint", "canvas", "surface"]],
  ["accent", ["canvas", "surface", "subtle"]],
  ["strong", ["canvas"]]
]

/** Two series colours closer than this in OKLab (about 5 ΔE) are too alike to tell apart. */
const SEPARATION = 0.05

/** The lightness steps `nudge` tries, 0.02 apart: away from the backgrounds first, then toward them. */
const steps = (from: number, away: number): ReadonlyArray<number> =>
  Array.flatMap(
    [away, -away],
    (dir) => Array.makeBy(51, (k) => Number.clamp(from + dir * k * 0.02, { minimum: 0, maximum: 1 }))
  )

/** `fg` moved in OKLCH lightness away from its backgrounds (trying both directions) until it keeps `min` on them. */
export const nudge = (fg: string, bgs: ReadonlyArray<string>, min: number): Option.Option<string> =>
  Option.flatMap(Option.all([Color.rgba(fg), Option.all(Array.map(bgs, (bg) => Color.rgba(bg)))]), ([c, under]) => {
    const [L, C, H] = Color.oklch(c)
    const mean = Number.sumAll(Array.map(under, (bg) => Color.oklch(bg)[0])) / Math.max(1, under.length)
    const keeps = (next: string) =>
      Array.every(bgs, (bg) => Option.exists(Color.ratio(next, bg), Number.isGreaterThanOrEqualTo(min)))
    return Array.findFirst(steps(L, L <= mean ? -1 : 1), (l) => {
      const next = Color.fromOklch(l, C, H)
      return keeps(next) ? Option.some(next) : Option.none()
    })
  })

type Code = Problem.Problem["code"]
type More = Partial<Problem.Problem>
/** A problem at `at`; `value`, when given, is its replace fix. */
const problem = (code: Code, at: string, message: string, more: More, value?: string | number): Problem.Problem =>
  Problem.make(code, at, message, value === undefined ? more : { ...more, fix: [{ op: "replace", path: at, value }] })

/** One scheme's palette: every colour a CSS colour, the pairs at their contrast, the series apart. */
const auditPalette = (scheme: "light" | "dark", p: Palette, out: Array<Problem.Problem>): void => {
  const bad = new Set<Key>()
  const checkCss = (k: Key): boolean => {
    if (Option.isSome(Color.rgba(p[k]))) return true
    if (!bad.has(k)) {
      bad.add(k)
      out.push(problem("wrong-value", `/${scheme}/${k}`, `${k} ${p[k]} in ${scheme} is not a CSS colour`, {}))
    }
    return false
  }
  for (const [pairs, min] of [[TEXT, 4.5], [LINES, 3]] as const) {
    for (const [fg, bgs] of pairs) {
      const validBgs = Array.filter(bgs, (bg) => checkCss(bg))
      if (!checkCss(fg)) continue
      const low = Array.filter(
        validBgs,
        (bg) => !Option.exists(Color.ratio(p[fg], p[bg]), Number.isGreaterThanOrEqualTo(min))
      )
      if (low.length === 0) continue
      const on = Array.join(Array.map(low, (bg) => `${bg} ${p[bg]}`), ", ")
      const more = { expected: min, related: Array.map(low, (bg) => `/${scheme}/${bg}`) }
      const fix = Option.getOrUndefined(nudge(p[fg], Array.map(validBgs, (bg) => p[bg]), min))
      out.push(
        problem("low-contrast", `/${scheme}/${fg}`, `${fg} ${p[fg]} on ${on} in ${scheme} is under ${min}:1`, more, fix)
      )
    }
  }
  const at = `/${scheme}/categorical/`
  Array.forEach(p.categorical, (a, i) =>
    Array.forEach(Array.take(p.categorical, i), (b, j) => {
      const d = Color.distance(a, b)
      if (Option.isSome(d) && d.value < SEPARATION) {
        const message = `${a} and ${b} are ${d.value.toFixed(3)} apart`
        out.push(problem("series-too-close", at + i, message, { expected: SEPARATION, related: [at + j] }))
      }
    }))
}

/** Text under the floor: the floor itself under 11 px, and each text size under the floor. */
const auditSizes = (metrics: Look.Metrics, out: Array<Problem.Problem>): void => {
  const { font, minText, mono, type } = metrics
  const floor = Math.max(11, minText)
  if (minText < 11) out.push(problem("small-text", "/metrics/minText", `the floor is ${minText} px, under 11`, {}, 12))
  const sizes: ReadonlyArray<readonly [string, string, number]> = [
    ["font", "font", font.size],
    ["mono", "mono", mono.size],
    ...Record.collect(type, (n, s): readonly [string, string, number] => [`type/${n}`, n, s.size])
  ]
  for (const [p, k, sz] of sizes) {
    if (sz < floor) {
      out.push(problem("small-text", `/metrics/${p}/size`, `${k} is ${sz} px, under ${floor}`, { expected: floor }))
    }
  }
}

/** Whether a colour reads: a token of the look or a CSS colour. */
const reads = (look: Look.Look, v: string) => colorOf(look.light, v) !== undefined || Option.isSome(Color.rgba(v))

/** The colours of the look's defs, each a token of the look or a CSS colour. */
const auditDefs = (look: Look.Look, out: Array<Problem.Problem>): void => {
  const check = (v: string | undefined, at: string) => {
    if (v !== undefined && !reads(look, v)) {
      out.push(problem("wrong-value", at, `${v} is neither a token of the look nor a CSS colour`, {}))
    }
  }
  for (const [name, f] of Record.toEntries(look.defs?.fills ?? {})) {
    const at = `/defs/fills/${name}`
    if (f._tag === "Pattern") {
      check(f.color, `${at}/color`)
      check(f.background, `${at}/background`)
    } else Array.forEach(f.stops, (s, k) => check(s.color, `${at}/stops/${k}/color`))
  }
  for (const [name, e] of Record.toEntries(look.defs?.effects ?? {})) {
    const at = `/defs/effects/${name}`
    if (e._tag === "Shadow" || e._tag === "Glow" || e._tag === "Sticker") check(e.color, `${at}/color`)
    if (e._tag === "Sticker") check(e.shadow?.color, `${at}/shadow/color`)
    if (e._tag === "Grain") check(e.color, `${at}/color`)
  }
}

/** The names a look's rules use: its colours (a token, CSS or a def), its effects, its shapes and its line ends. */
const auditRules = (look: Look.Look, out: Array<Problem.Problem>): void => {
  const colorKeys = Array.filter(Struct.keys(look.light), (k) => Predicate.isString(look.light[k]))
  const fills = look.defs?.fills ?? {}
  const effects = look.defs?.effects ?? {}
  Array.forEach(look.rules, (rule, i) => {
    for (const e of rule.set.effect === undefined ? [] : Array.ensure(rule.set.effect)) {
      if (!Record.has(effects, e)) {
        const at = `/rules/${i}/set/effect`
        out.push(problem("unknown-effect", at, `${e} is not defined by the look`, { expected: Record.keys(effects) }))
      }
    }
    for (const f of ["shape", "head", "tail", "fill", "stroke", "color"] as const) {
      const v = rule.set[f]
      const at = `/rules/${i}/set/${f}`
      if (v === undefined) continue
      if (f === "fill" || f === "stroke" || f === "color") {
        if (reads(look, v) || (f === "fill" && Record.has(fills, v))) continue
        const guess = Option.getOrUndefined(Problem.suggest(v, colorKeys))
        out.push(problem("wrong-value", at, `${v} is neither a token of the look nor a CSS colour`, {}, guess))
      } else {
        const expected = f === "shape"
          ? [...Record.keys(look.shapes), ...NATIVE_SHAPES]
          : [...Record.keys(look.markers), ...NATIVE_MARKERS]
        const code = f === "shape" ? "unknown-shape" : "unknown-marker"
        if (!Array.contains(expected, v)) out.push(problem(code, at, `${v} is not defined by the look`, { expected }))
      }
    }
  })
}

/** Text contrast (4.5:1), mark contrast (3:1), series separation, text under the floor, unknown names. */
export const audit = (look: Look.Look): ReadonlyArray<Problem.Problem> => {
  const out: Array<Problem.Problem> = []
  for (const [scheme, p] of schemesOf(look)) auditPalette(scheme, p, out)
  auditSizes(look.metrics, out)
  auditRules(look, out)
  auditDefs(look, out)
  // Each type's refinements audited as the look that type sees, saying only what the base did not.
  const baseLen = look.rules.length
  const baseSeen = new Set(Array.map(out, (p) => `${p.at}\u0000${p.message}`))
  for (const typeName of Record.keys(look.types ?? {})) {
    const rebase = (path: string): string => {
      const m = /^\/rules\/(\d+)(.*)$/.exec(path)
      if (m === null) return `/types/${typeName}${path}`
      const idx = globalThis.Number(m[1]) - baseLen
      return idx >= 0 ? `/types/${typeName}/rules/${idx}${m[2] ?? ""}` : path
    }
    for (const p of audit(forType(look, typeName))) {
      if (baseSeen.has(`${p.at}\u0000${p.message}`)) continue
      const fix = p.fix === undefined ? undefined : Array.map(p.fix, (op) => ({ ...op, path: rebase(op.path) }))
      out.push({ ...p, at: rebase(p.at), ...(fix && { fix }) })
    }
  }
  return out
}
