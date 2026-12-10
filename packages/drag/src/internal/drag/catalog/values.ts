/**
 * A value along a type's scale (a collection's `value`: `"value"`, `"values/0"` or `["x", "y"]`): a `vary` with no
 * guess, drawn exact and dropped rounded. A type that writes its own value drags uses `valueSpec` (`Drag.valueSpec`).
 * Plain.
 */
import * as Part from "@effect-diagram/doc/Part"
import type * as Patch from "@effect-diagram/doc/Patch"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as String from "effect/String"
import type { Spec } from "../dragTypes.ts"
import { make, type VaryNode } from "../nodes.ts"
import type { Context } from "./context.ts"

/** A strict RFC 6901 array index: `0`, or digits with no leading zero. */
const isIndex = (t: string): boolean => /^(?:0|[1-9]\d*)$/.test(t)
const roundAt = (v: number, prec: number): number => Math.abs(v) < 1e15 / prec ? Math.round(v * prec) / prec : v

/** One number a value drag solves for. */
export interface ValueAxis {
  /** Where the number sits in the model, as a pointer (`/rows/3/value`). */
  readonly path: string
  /** The number now: the drag starts here. */
  readonly value: number
  /** The keyboard's nudge; the slope is first read this far off. */
  readonly step: number
  /** The least the number may be; absent, no floor. */
  readonly min?: number | undefined
  /** The most it may be; absent, no ceiling. */
  readonly max?: number | undefined
}

const valueVary = (
  axes: ReadonlyArray<ValueAxis>,
  label: (shown: ReadonlyArray<number>) => string,
  prec: number,
  renderPrec?: number
): VaryNode => ({
  _tag: "Vary",
  params: Array.map(axes, (a) => a.value),
  state: (params) => {
    const values = Array.map(axes, (a, k) => {
      const raw = params[k]
      const bounded = Number.clamp(raw !== undefined && globalThis.Number.isFinite(raw) ? raw : a.value, {
        minimum: a.min ?? -Infinity,
        maximum: a.max ?? Infinity
      })
      return renderPrec !== undefined ? roundAt(bounded, renderPrec) : bounded
    })
    const shown = Array.map(values, (v) => roundAt(v, prec))
    const patch: Patch.Patch = Array.map(axes, (a, k) => ({ op: "replace", path: a.path, value: values[k] ?? a.value }))
    return {
      key: `value:${Array.join(Array.map(shown, (v) => `${v}`), ",")}`,
      gesture: "value",
      label: label(shown),
      patch,
      layout: []
    }
  },
  ...(Array.some(axes, (a) => a.min !== undefined || a.max !== undefined)
    ? {
      constraint: (params) =>
        Array.flatMap(axes, (a, k) => {
          const v = params[k] ?? a.value
          return [...(a.min !== undefined ? [a.min - v] : []), ...(a.max !== undefined ? [v - a.max] : [])]
        })
    }
    : {}),
  step: Array.map(axes, (a) => a.step)
})

/** Shared value-drag spec: renders exact (or `fine`-rounded) values for accurate slopes, rounds to `precision` on drop. */
export const valueSpec = <M>(
  axes: ReadonlyArray<ValueAxis>,
  label: (shown: ReadonlyArray<number>) => string,
  options?: { readonly precision?: number | undefined; readonly fine?: number | undefined }
): Spec<M> => {
  const prec = options?.precision ?? 100
  return make<M>({
    _tag: "OnDrop",
    node: valueVary(axes, label, prec, options?.fine),
    f: (choice) => ({
      ...choice,
      patch: Array.map(
        choice.patch,
        (op) => "value" in op && typeof op.value === "number" ? { ...op, value: roundAt(op.value, prec) } : op
      )
    })
  })
}

/** One or two values along the type's scale (`"value"`, `"values/0"`, or `["x", "y"]`): a vary with no guess. */
export const valueNode = (cx: Context): VaryNode | undefined => {
  const spec = cx.own.info.value
  if (spec === undefined || cx.grab._tag === "End") return undefined
  const axes: Array<ValueAxis> = []
  for (const s of typeof spec === "string" ? [spec] : spec) {
    const segs: ReadonlyArray<string | number> = Array.map(
      String.split(s, "/"),
      (t) => (isIndex(t) ? globalThis.Number(t) : t)
    )
    const v0 = Part.valueAt(cx.element, segs)
    if (typeof v0 !== "number" || !globalThis.Number.isFinite(v0)) return undefined
    axes.push({
      path: Part.pointer([cx.part.collection, cx.part.id, ...segs]),
      value: v0,
      step: Math.max(1, Math.abs(v0) / 10)
    })
  }
  return valueVary(axes, (shown) => `Set ${cx.label} to ${Array.join(Array.map(shown, (v) => `${v}`), ", ")}`, 100, 100)
}
