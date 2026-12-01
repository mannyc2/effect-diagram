/**
 * A model between two, as a score's Vary walks it: each number part of the way, in even steps that show no more than
 * two decimals past its ends', a list's items matched by their keys, as the type's parts key them, and what can't be
 * between (words, a choice, a list's order, what only one end has) the nearer end's.
 *
 * @since 0.1.0
 */
import { Predicate } from "effect"
import type * as Part from "../../model/Part.ts"

type Path = ReadonlyArray<string | number>

/** A record of fields, not a list. */
const isRecord = (value: unknown): value is Readonly<Record<PropertyKey, unknown>> => Predicate.isReadonlyObject(value) && !Array.isArray(value)

/** How many decimals a number is written with. */
const decimals = (value: number): number => {
  const [digits = "", power = "0"] = String(Math.abs(value)).split("e")
  return Math.max(0, (digits.split(".")[1]?.length ?? 0) - Number(power))
}

/** The most steps a number walks in: a hundredth of a pixel across a chart's width. */
const STEPS = 10_000

/**
 * A number part of the way from one end to the other, in even steps of two decimals past the finer end's, or of a
 * ten-thousandth of the way where those are more, so a label it writes shows no more than two decimals past its ends',
 * and on each end exactly where the share has it there to within half a step.
 */
const walked = (from: number, to: number, share: number): number => {
  if (from === to) return from
  const places = Math.max(decimals(from), decimals(to)) + 2
  const fine = Math.abs(to - from) * 10 ** places
  const steps = Number.isFinite(fine) ? Math.max(1, Math.min(STEPS, Math.round(fine))) : STEPS
  const step = Math.round(share * steps)
  if (step <= 0) return from
  if (step >= steps) return to
  const value = from + ((to - from) * step) / steps
  return places <= 100 && Math.abs(value) < 1e21 ? Number(value.toFixed(places)) : value
}

/** Each instance's key by its path, so a list's item is found by its key. */
export const keysOf = (parts: ReadonlyArray<Part.Instance>): ReadonlyMap<string, string> =>
  new Map(parts.map((instance) => [JSON.stringify(instance.of), `${instance.part}:${instance.key}`]))

/**
 * The model part of the way from `a` to `b`, at a share: in the shape and order of the nearer end, `a` before halfway
 * and `b` from it, each number walked in its even steps, a list's item blended with the other end's item its key
 * names, or its place where the type keys it by none, a record's field with the other's of that name, and anything
 * else the nearer end's. What only the nearer end has is its own, and what only the other has is left out.
 */
export const between = (a: unknown, b: unknown, share: number, keysA: ReadonlyMap<string, string>, keysB: ReadonlyMap<string, string>): unknown => {
  const keyed = (keys: ReadonlyMap<string, string>, path: Path, at: number) => keys.get(JSON.stringify([...path, at])) ?? `#${at}`
  const walk = (from: unknown, to: unknown, pathA: Path, pathB: Path): unknown => {
    if (typeof from === "number" && typeof to === "number") return walked(from, to, share)
    if (Array.isArray(from) && Array.isArray(to)) {
      if (share < 0.5) {
        const places = new Map(to.map((_, at) => [keyed(keysB, pathB, at), at]))
        return from.map((item, at) => {
          const will = places.get(keyed(keysA, pathA, at))
          return will === undefined ? item : walk(item, to[will], [...pathA, at], [...pathB, will])
        })
      }
      const places = new Map(from.map((_, at) => [keyed(keysA, pathA, at), at]))
      return to.map((item, at) => {
        const was = places.get(keyed(keysB, pathB, at))
        return was === undefined ? item : walk(from[was], item, [...pathA, was], [...pathB, at])
      })
    }
    if (isRecord(from) && isRecord(to)) {
      const [near, far] = share < 0.5 ? [from, to] : [to, from]
      return Object.fromEntries(Object.keys(near).map((key) => [key, key in far ? walk(from[key], to[key], [...pathA, key], [...pathB, key]) : near[key]]))
    }
    return share < 0.5 ? from : to
  }
  return walk(a, b, [], [])
}
