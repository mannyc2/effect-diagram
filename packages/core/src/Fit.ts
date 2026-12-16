/**
 * Responsiveness: a drawing adapts to the width it is given rather than shrinking. Each type lists forms, widest
 * first, and every family ends in a rail.
 *
 * The ladder, per form in order: wrap labels to the room (the drawing does, given the width), tighten spacing one
 * density step, then scale down, never below `minText` (12 px by default, never below 11). Plain code: a restatement
 * is applied without Schema, its tokens naming elements by `id` or by index.
 *
 * @since 1.0.0
 */
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Problem from "@effect-diagram/doc/Problem"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as String from "effect/String"
import * as Struct from "effect/Struct"
import { cuts } from "./internal/run/cuts.ts"
import type { DrawEnv, Form } from "./internal/run/diagramTypes.ts"

export type { Form, Need } from "./internal/run/diagramTypes.ts"

/** What fitting needs besides the model. */
export interface Options {
  /** The room in CSS px; absent means natural size, no fitting. */
  readonly width?: number | undefined
  /** Overrides the look's floor. */
  readonly minText?: number | undefined
  /** The drawing's context for an attempt's settings, room and last scene, which a form's `needs` is given. */
  readonly context?:
    | ((settings: Layout.Settings, width: number | undefined, previous?: Visual.PreparedVisual) => DrawEnv)
    | undefined
  /** The last drawing of this diagram: the attempt that drew it (its form, as tight and as turned) starts from it. */
  readonly previous?: Visual.PreparedVisual | undefined
}

/** The smallest text drawn, before scaling; 0 when there is none. */
const smallest = (scene: Scene.Scene): number => {
  let small: number | undefined
  for (const m of scene.marks) {
    if (m._tag === "Text" && Array.some(m.lines, (l) => l !== "")) small = Math.min(small ?? m.font.size, m.font.size)
  }
  return small ?? 0
}

/** One density step tighter than the engines' defaults. */
const TIGHT = { node: 16, rank: 24 }

const tighterOf = (ws: Layout.Settings["spacing"]) =>
  ws === undefined
    ? TIGHT
    : { node: Math.min(ws.node ?? TIGHT.node, TIGHT.node), rank: Math.min(ws.rank ?? TIGHT.rank, TIGHT.rank) }

/** An authored key that keeps the drawing from fitting, with the fix that removes it. */
const tooNarrow = (key: string): Problem.Problem =>
  Problem.removable("too-narrow", `/layout/${key}`, `${key} keeps the drawing from fitting`)

/** A strict RFC 6901 array index token: `0`, or digits with no leading zero. */
const INDEX = /^(?:0|[1-9]\d*)$/

/** A form's restatement, applied to a copy without pulling `effect/JsonPatch` into draw-only pages. */
const restated = <M>(model: M, patch: Patch.Patch): M => {
  const root = structuredClone(model)
  const slot = (at: object, t: string) => {
    if (!Array.isArray(at)) return t
    return Option.match(Array.findFirstIndex(at, (e) => Predicate.isObject(e) && e["id"] === t), {
      onNone: () => (t === "-" || INDEX.test(t) ? t : "-1"),
      onSome: (hit) => `${hit}`
    })
  }
  for (const op of patch) {
    const path = Option.getOrUndefined(Part.tokens(op.path))
    if (path === undefined || path.length === 0) continue
    const last = path.pop() ?? ""
    let at: unknown = root
    for (const t of path) at = Predicate.isObjectOrArray(at) ? Reflect.get(at, slot(at, t)) : undefined
    if (!Predicate.isObjectOrArray(at)) continue
    const key = slot(at, last)
    const values = "value" in op ? [op.value] : []
    if (Array.isArray(at)) {
      if (key !== "-1") at.splice(key === "-" ? at.length : Number(key), op.op === "add" ? 0 : 1, ...values)
    } else if (values.length > 0) Reflect.set(at, key, values[0])
    else Reflect.deleteProperty(at, key)
  }
  return root
}

/**
 * A scene an attempt drew, and what it drew it from (`P`: a visual type's preparation, say), which fitting carries
 * beside the scene untouched: the fitted scene's `from` is its attempt's.
 */
export interface Shot<P> {
  readonly scene: Scene.Scene
  readonly from: P
}

/**
 * Runs the ladder over a type's forms. `draw` lays out one attempt with the merged settings, and the last scene when
 * that attempt drew it; fitting chains the attempts as one resumable run, so the runtime can cancel it between slices.
 */
export const run = <M>(
  draw: (
    model: M,
    settings: Layout.Settings,
    width: number | undefined,
    previous?: Visual.PreparedVisual
  ) => Kernel.Run<Scene.Scene>,
  forms: ReadonlyArray<Form<M>>,
  model: M,
  authored: Layout.Settings,
  options: Options
): Kernel.Run<Scene.Scene> =>
  Kernel.map(
    runWith(
      (m: M, settings, width, previous) =>
        Kernel.map(draw(m, settings, width, previous), (scene): Shot<undefined> => ({ scene, from: undefined })),
      forms,
      model,
      authored,
      options
    ),
    (shot) => shot.scene
  )

/**
 * `run` for a drawing that draws its scene from something it keeps (`Shot`): the fitted scene with what its attempt
 * drew it from, so a pipeline finishing a visual type's drawing has the visual's preparation in hand.
 */
export const runWith = <M, P>(
  draw: (
    model: M,
    settings: Layout.Settings,
    width: number | undefined,
    previous?: Visual.PreparedVisual
  ) => Kernel.Run<Shot<P>>,
  forms: ReadonlyArray<Form<M>>,
  model: M,
  authored: Layout.Settings,
  options: Options
): Kernel.Run<Shot<P>> => {
  const rawW = options.width
  const width = rawW === undefined || Number.isNaN(rawW) || rawW === Infinity ? undefined : Math.max(0, rawW)
  const minText = Math.max(11, options.minText !== undefined && Number.isFinite(options.minText) ? options.minText : 12)
  const named = authored.forms ?? []
  const asWritten = named.includes("as-written")
  const listed: ReadonlyArray<Form<M>> = forms.length > 0 ? forms : [{ name: "as-is" }]
  // The author's forms in their order, then the rest in the type's (unsigned, indexOf's -1 comes last).
  const rank = (f: Form<M>) => named.indexOf(f.name) >>> 0
  const order: ReadonlyArray<Form<M>> = asWritten
    ? [{ name: "as-written" }]
    : Array.sortWith(listed, rank, Order.Number)
  const cache = new Map<Form<M>, Layout.Settings>()
  const wants = (f: Form<M>): Layout.Settings => {
    let w = cache.get(f)
    if (!w) cache.set(f, w = f.settings?.(model, width ?? 0) ?? {})
    return w
  }
  const turns = (f: Form<M>) =>
    !asWritten && authored.direction !== undefined && (wants(f).direction ?? authored.direction) !== authored.direction
  const loose = (f: Form<M>) => {
    if (f.tight === false || authored.spacing !== undefined) return true
    const ws = wants(f).spacing
    return ws !== undefined && Patch.same(ws, tighterOf(ws))
  }
  const attempts = Array.flatMap(
    [false, true],
    (turn) =>
      Array.flatMap(order, (form, index) =>
        turn && !turns(form)
          ? []
          : Array.map([false, ...(loose(form) ? [] : [true])], (tight) => ({ form, index, tight, turn })))
  )
  const [tried, blocked] = [new globalThis.Array<Scene.Fit["tried"][number]>(), new Set<string>()]
  const drawnAs: Array<{ readonly as: unknown; readonly shot: Shot<P> }> = []
  let last: (() => Kernel.Run<Shot<P>>) | undefined
  const filterRules = (rules: ReadonlyArray<Layout.Rule>, formName: string) => {
    const [kept, origIndex]: [Array<Layout.Rule>, Array<number>] = [[], []]
    Array.forEach(rules, (r, i) => {
      if (r._tag !== "Pin" || !r.form || r.form === formName) {
        kept.push(r)
        origIndex.push(i)
      }
    })
    const shifted = Array.some(origIndex, (orig, j) => orig !== j)
    const remapPath = (p: string): string =>
      // pattern-exception: PAT-04 — a moved rule's index in a problem's path (no Effect form: String.replace takes no replacer function)
      // oxlint-disable-next-line effecttsgo/prefer-effect-string
      p.replace(/^\/layout\/rules\/(\d+)(?=\/|$)/, (m, i) => {
        const orig = origIndex[Number(i)]
        return orig === undefined ? m : `/layout/rules/${orig}`
      })
    const remap = (ps: ReadonlyArray<Problem.Problem>) =>
      shifted
        ? Array.map(ps, (p) => ({
          ...p,
          at: remapPath(p.at),
          ...(p.related && { related: Array.map(p.related, remapPath) }),
          ...(p.fix && { fix: Array.map(p.fix, (op) => ({ ...op, path: remapPath(op.path) })) })
        }))
        : ps
    return [kept, remap] as const
  }
  const buildSettings = (wanted: Layout.Settings, formName: string, tight: boolean, turn: boolean) => {
    const settings: Record<string, unknown> = { ...authored }
    const changes: Array<Patch.Operation> = []
    for (const key of Struct.keys(wanted)) {
      const [value, mine]: [unknown, unknown] = [wanted[key], authored[key]]
      if (key === "rules" || value === undefined) continue
      if (mine === undefined || (turn && key === "direction")) {
        settings[key] = value
        changes.push({ op: mine === undefined ? "add" : "replace", path: `/layout/${key}`, value: Patch.toJson(value) })
      } else if (!Patch.same(mine, value)) blocked.add(key)
    }
    const [kept, remap] = filterRules([...(authored.rules ?? []), ...(wanted.rules ?? [])], formName)
    settings["rules"] = kept
    if (tight) {
      const spacing = settings["spacing"] = tighterOf(wanted.spacing)
      const i = Option.getOrElse(
        Array.findFirstIndex(changes, (c) => c.path === "/layout/spacing"),
        () => changes.length
      )
      changes[i] = { op: "add", path: "/layout/spacing", value: spacing }
    }
    return [settings, changes, remap] as const
  }
  const attempt = (k: number): Kernel.Run<Shot<P>> => {
    const a = attempts[k] ?? { form: { name: "as-is" }, index: 0, tight: false, turn: false }
    const name = a.form.name + (a.tight ? " (tight)" : "") + (a.turn ? " (turned)" : "")
    const [settings, changes, remap] = buildSettings(wants(a.form), a.form.name, a.tight, a.turn)
    const prev = options.previous
    const was = prev?.scene
    const samePrev = () =>
      was?.fit.form === a.form.name && Patch.same(changes, was.fit.changes.slice(0, changes.length)) &&
      !Option.exists(Array.get(was.fit.changes, changes.length), (c) => String.startsWith(c.path, "/layout/"))
    const previous = samePrev() ? prev : undefined
    const patch = width === undefined ? undefined : a.form.restate?.(model, width)
    if (patch) changes.push(...patch)
    const [drawn, next] = [patch?.length ? restated(model, patch) : model, attempts[k + 1]]
    const lastRung = next?.index !== a.index || next.turn !== a.turn
    const skipNeed = () => {
      if (width === undefined || a.turn || next?.turn !== false || !options.context) return undefined
      const need = a.form.needs?.(drawn, options.context(settings, width, previous))
      const least = need && need.smallestText > 0 ? minText / need.smallestText : 0
      return need && need.width > width + 0.5 && (!lastRung || width === 0 || width / need.width < least)
        ? need
        : undefined
    }
    const skipped = skipNeed()
    if (skipped) {
      tried.push({ form: name, needed: skipped.width, smallestText: skipped.smallestText })
      return attempt(k + 1)
    }
    const done = ({ from, scene }: Shot<P>, scale: number, lost: ReadonlyArray<Problem.Problem>) => {
      const message = `drawn in the ${name} form to fit ${width} px`
      const changed = [...(a.index > 0 || a.turn ? [{ op: "form", path: "/layout" }] : []), ...(patch ?? [])]
      const moved = Array.map(changed, (op): Problem.Problem => {
        const code = op.op === "remove" ? "omitted" : "form-changed"
        return Problem.make(code, op.path, message, { expected: a.form.name })
      })
      const record = { form: a.form.name, tried, given: width, needed: scene.width, scale }
      const fit = { ...record, smallestText: smallest(scene) * scale, changes: [...changes, ...scene.fit.changes] }
      return Kernel.done({
        scene: {
          ...scene,
          layout: remap(scene.layout),
          fit: { ...fit, problems: [...moved, ...lost, ...remap(scene.fit.problems)] }
        },
        from
      })
    }
    const as = [settings, patch, previous]
    return Kernel.flatMap(
      Option.match(Array.findFirst(drawnAs, (d) => Patch.same(d.as, as)), {
        onNone: () => draw(drawn, settings, width, previous),
        onSome: (d) => Kernel.done(d.shot)
      }),
      (shot) => {
        const { scene } = shot
        drawnAs.push({ as, shot })
        const small = smallest(scene)
        tried.push({ form: name, needed: scene.width, smallestText: small })
        const floor = small > 0 ? minText / small : 0
        const fits = width === undefined || (width > 0 ? scene.width <= width + 0.5 : scene.width <= 0)
        const scale = fits ? 1 : scene.width > 0 ? width / scene.width : 1
        if (fits || (lastRung && scale > 0 && scale >= floor)) return done(shot, scale, [])
        const least = small > 0 ? Math.min(1, floor) : 1
        const needs = Math.ceil(scene.width * least)
        const expected = { room: width, needs, overflow: needs - width }
        const message = `needs ${expected.overflow} px more than its ${width}; it scrolls`
        const scrolls = () =>
          done(shot, least, [
            Problem.make("scrolls", "", message, { expected }),
            ...(small > 0 ? [Problem.make("text-floor", "", `text at the ${minText} px floor`)] : []),
            ...Array.map(asWritten ? ["forms"] : Array.filter([...blocked], (b) => b !== "direction"), tooNarrow)
          ])
        if (!a.turn) last = scrolls
        return next === undefined ? (last ?? scrolls)() : attempt(k + 1)
      }
    )
  }
  return attempt(0)
}

/**
 * The widths in `[min, max]` where the chosen form changes, found by bisection: a static page writes one drawing
 * per range and switches with container queries (`Svg.responsive`).
 */
export const boundaries = <M>(
  draw: (model: M, settings: Layout.Settings, width: number | undefined) => Kernel.Run<Scene.Scene>,
  forms: ReadonlyArray<Form<M>>,
  model: M,
  authored: Layout.Settings,
  range: { readonly min: number; readonly max: number; readonly step?: number | undefined }
): ReadonlyArray<{ readonly from: number; readonly form: string }> => {
  const max = Kernel.limits().maxUnits
  const formAt = (w: number): string => {
    const r = run(draw, forms, model, authored, { width: w })
    let left = max
    while (left > 0) {
      const before = r.units
      const out = r.step(left)
      if (out !== undefined) return out.fit.form
      left -= Math.max(1, r.units - before)
    }
    return ""
  }
  const out: Array<{ readonly from: number; readonly form: string }> = []
  for (const c of cuts(formAt, range)) {
    if (c.form !== "" && out.at(-1)?.form !== c.form) out.push(c)
  }
  return out
}
