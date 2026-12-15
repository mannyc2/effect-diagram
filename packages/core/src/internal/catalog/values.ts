/**
 * A value along a type's scale (a collection's `value`: `"value"`, `"values/0"` or `["x", "y"]`): a `vary` with no
 * guess, drawn exact and dropped rounded. A type that writes its own value drags uses `valueSpec`
 * (`Diagram.valueSpec`). Moved from v1's drag (B7). Plain.
 */
import * as Part from "@effect-diagram/doc/Part"
import type * as Patch from "@effect-diagram/doc/Patch"
import * as Drag from "@effect-diagram/drag/Drag"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as String from "effect/String"
import type { Choice, ValueAxis } from "./catalogTypes.ts"
import type { Context } from "./context.ts"

type Params = ReadonlyArray<number>

/** A strict RFC 6901 array index: `0`, or digits with no leading zero. */
const isIndex = (t: string): boolean => /^(?:0|[1-9]\d*)$/.test(t)

/** `v` to `1 / prec`, where that is still exact; a number too large to round is itself. */
const roundAt = (v: number, prec: number): number => Math.abs(v) < 1e15 / prec ? Math.round(v * prec) / prec : v

/** Each axis's floor and ceiling as constraints on the numbers, met where they are at most `Drag.tolerance`. */
const boundsOf = (axes: ReadonlyArray<ValueAxis>): ReadonlyArray<(q: Params) => number> =>
  Array.flatMap(axes, (a, k) => {
    const { max, min } = a
    return [
      ...(min === undefined ? [] : [(q: Params) => min - (q[k] ?? a.value)]),
      ...(max === undefined ? [] : [(q: Params) => (q[k] ?? a.value) - max])
    ]
  })

/** The axes' numbers as a choice: each kept within its bounds (and to `renderPrec`), shown and keyed to `prec`. */
const valueVary = <M>(
  axes: ReadonlyArray<ValueAxis>,
  label: (shown: ReadonlyArray<number>) => string,
  prec: number,
  renderPrec?: number
): Drag.Spec<M, Choice> =>
  Drag.vary<M, Choice>({
    params: Array.map(axes, (a) => a.value),
    action: (params) => {
      const values = Array.map(axes, (a, k) => {
        const raw = params[k]
        const bounded = Number.clamp(raw !== undefined && globalThis.Number.isFinite(raw) ? raw : a.value, {
          minimum: a.min ?? -Infinity,
          maximum: a.max ?? Infinity
        })
        return renderPrec !== undefined ? roundAt(bounded, renderPrec) : bounded
      })
      const shown = Array.map(values, (v) => roundAt(v, prec))
      const patch: Patch.Patch = Array.map(
        axes,
        (a, k) => ({ op: "replace", path: a.path, value: values[k] ?? a.value })
      )
      return {
        key: `value:${Array.join(Array.map(shown, (v) => `${v}`), ",")}`,
        gesture: "value",
        label: label(shown),
        patch,
        layout: []
      }
    },
    constraints: boundsOf(axes),
    step: Array.map(axes, (a) => a.step)
  })

/**
 * An axis on the grid a drop rounds to: from its value as a drop leaves it (within its bounds), nudged by a whole
 * number of the grid's units, as near `step` as that comes and one at least.
 */
const onGrid = (a: ValueAxis, prec: number): ValueAxis => ({
  ...a,
  value: Number.clamp(roundAt(a.value, prec), { minimum: a.min ?? -Infinity, maximum: a.max ?? Infinity }),
  step: Math.max(1, Math.round(a.step * prec)) / prec
})

/**
 * A value along scales the drag solves for, one number per axis, each at its pointer `path` from `value`, kept within
 * `min` and `max` and nudged by `step`. Its states are drawn to `fine` (a millionth of the grid a drop rounds to unless
 * given), so the slope read off them is true, and a drop rounds to `precision` (100: hundredths). The keys step along
 * that grid, from where a drop leaves each number, a whole number of its units a key (`onGrid`): a key's move is the
 * edit its drop lands, as `Diagram.moves` offers it.
 */
export const valueSpec = <M>(
  axes: ReadonlyArray<ValueAxis>,
  label: (shown: ReadonlyArray<number>) => string,
  options?: { readonly precision?: number | undefined; readonly fine?: number | undefined }
): Drag.Spec<M, Choice> => {
  const prec = options?.precision ?? 100
  const grid = Array.map(axes, (a) => onGrid(a, prec))
  return Drag.onDrop(valueVary<M>(grid, label, prec, options?.fine ?? prec * 1e6), (choice: Choice) => ({
    ...choice,
    patch: Array.map(
      choice.patch,
      (op) => "value" in op && typeof op.value === "number" ? { ...op, value: roundAt(op.value, prec) } : op
    )
  }))
}

/** One or two values along the type's scale (`"value"`, `"values/0"`, or `["x", "y"]`): a vary with no guess. */
export const valueOf = <M>(cx: Context): Drag.Spec<M, Choice> | undefined => {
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
  return valueVary<M>(
    axes,
    (shown) => `Set ${cx.label} to ${Array.join(Array.map(shown, (v) => `${v}`), ", ")}`,
    100,
    100
  )
}
