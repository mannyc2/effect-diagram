import { Brand, JsonPatch, JsonPointer as PointerCodec, Predicate, Result, type Schema } from "effect"
import type * as Problem from "../../model/Problem.ts"

// States as JSON, as a drag's data form names them: a number by a JSON pointer, `/place/x`, and a state as the one
// before it changed by a JSON Patch. Nothing here throws: a pointer to a place the state doesn't have gives none.

/** A validated RFC 6901 JSON Pointer: empty for the root, or starting with `/`. */
export type JsonPointer = string & Brand.Brand<"effect-diagram/JsonPointer">

/** Validates or refines an RFC 6901 JSON Pointer string. */
export const JsonPointer = /* @__PURE__ */ Brand.make<JsonPointer>((pointer) => pointer === "" || pointer.startsWith("/") || "A JSON pointer must be empty or start with '/'")

const markPointer = /* @__PURE__ */ Brand.nominal<JsonPointer>()

/** A pointer's keys, `~1` and `~0` read back as `/` and `~`. */
const keysOf = (pointer: string): ReadonlyArray<string> =>
  pointer === "" ? [] : pointer.split("/").slice(1).map(PointerCodec.unescapeToken)

/** The value at a pointer, or undefined where the state has no such place. */
const getAt = (state: unknown, pointer: string): unknown =>
  keysOf(pointer).reduce<unknown>((value, key) => (Predicate.isObjectOrArray(value) ? Reflect.get(value, key) : undefined), state)

/** The number at a pointer, or NaN where none is there. */
export const numberAt = (state: unknown, pointer: string): number => {
  const value = getAt(state, pointer)
  return typeof value === "number" ? value : Number.NaN
}

const isJsonValue = (value: unknown): value is Schema.Json =>
  value === null ||
  typeof value === "object" ||
  typeof value === "string" ||
  typeof value === "number" ||
  typeof value === "boolean"

function asState<S>(_value: unknown): asserts _value is S {}

/** A state changed by a JSON Patch, or undefined where an edit names a place the state doesn't have. */
export const patched = <S>(state: S, patch: ReadonlyArray<Problem.Edit>): S | undefined => {
  if (patch.length === 0) return state
  if (!isJsonValue(state)) return undefined
  const applied = Result.try(() => JsonPatch.apply(patch, state))
  if (Result.isFailure(applied)) return undefined
  const out: unknown = applied.success
  asState<S>(out)
  return out
}

/** A state with the numbers at these pointers replaced, or undefined where one names a place it doesn't have. */
export const setNumbers = <S>(state: S, pointers: ReadonlyArray<string>, values: ReadonlyArray<number>): S | undefined =>
  patched(state, pointers.map((path, index): Problem.Edit => ({ op: "replace", path, value: values[index] ?? 0 })))

/** The state with the number at a pointer moved by `by`, or as it was where none is there. */
export const nudged = <S>(state: S, pointer: string, by: (value: number) => number): S => {
  const value = numberAt(state, pointer)
  return Number.isFinite(value) ? (setNumbers(state, [pointer], [by(value)]) ?? state) : state
}

/**
 * Two states part of the way: every number moved from the first's toward the second's, and anything else the first's
 * until the way is done.
 */
export const lerp = <S>(a: S, b: S, p: number): S => {
  const walk = (x: unknown, y: unknown): unknown => {
    if (typeof x === "number" && typeof y === "number") return x + (y - x) * p
    if (Array.isArray(x) && Array.isArray(y) && x.length === y.length) return x.map((each, index) => walk(each, y[index]))
    if (Predicate.isObject(x) && Predicate.isObject(y)) {
      const out: Record<string, unknown> = {}
      for (const key of Object.keys(y)) out[key] = key in x ? walk(x[key], y[key]) : y[key]
      return out
    }
    return p >= 1 ? y : x
  }
  const out = walk(a, b)
  asState<S>(out)
  return out
}

/** Whether two states differ in any number, or in their shape. */
export const differs = (a: unknown, b: unknown): boolean => {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) > 1e-6
  if (Array.isArray(a) && Array.isArray(b)) return a.length !== b.length || a.some((each, index) => differs(each, b[index]))
  if (Predicate.isObjectOrArray(a) && Predicate.isObjectOrArray(b))
    return Object.keys(a).length !== Object.keys(b).length || Object.keys(a).some((key) => differs(Reflect.get(a, key), Reflect.get(b, key)))
  return a !== b
}

/** A pointer to every number in a state, objects' keys and arrays' places alike, in the order they're met. */
export const numbers = (state: unknown): ReadonlyArray<JsonPointer> => {
  const out: Array<JsonPointer> = []
  const walk = (value: unknown, at: string): void => {
    if (typeof value === "number") out.push(markPointer(at))
    else if (Array.isArray(value)) value.forEach((each, index) => walk(each, `${at}/${index}`))
    else if (Predicate.isObject(value)) for (const key of Object.keys(value)) walk(value[key], `${at}/${PointerCodec.escapeToken(key)}`)
  }
  walk(state, "")
  return out
}
