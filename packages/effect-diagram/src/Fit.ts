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
import type * as Diagram from "./Diagram.ts"
import { cuts } from "./internal/cuts.ts"
import * as Keys from "./internal/keys.ts"
import * as Run from "./internal/run.ts"
import type * as Kernel from "./Kernel.ts"
import type * as Layout from "./Layout.ts"
import type * as Patch from "./Patch.ts"
import type * as Problem from "./Problem.ts"
import type * as Scene from "./Scene.ts"

/** A named way to draw a type at some widths. */
export interface Form<in M> {
  readonly name: string
  /** Settings this form wants; only keys the author left unset are taken. */
  readonly settings?: ((model: M, width: number) => Layout.Settings) | undefined
  /**
   * A restatement of the model for this form (edge labels as numbered notes, a long title shortened with the full
   * text kept for screen readers), reported in `fit.changes` and as problems. Never removes a part silently.
   */
  readonly restate?: ((model: M, width: number) => Patch.Patch) | undefined
  /** `false`: the form has nothing to tighten (a chart, a track type), so the ladder does not lay it out twice. */
  readonly tight?: false | undefined
  /**
   * What the form needs, when the type can tell before laying it out (from the attempt's own context, so it can
   * measure). An attempt that could then neither fit nor scale within the text floor is passed by unlaid, its
   * estimate kept in `fit.tried`; the last form the author's direction holds is always laid out.
   */
  readonly needs?: ((model: M, context: Diagram.Context) => Need) | undefined
}

/** What a form needs: at least `width`, and its smallest text at most `smallestText` (0 when it may draw none). */
export interface Need {
  readonly width: number
  readonly smallestText: number
}

/** What fitting needs besides the model. */
export interface Options {
  /** The room in CSS px; absent means natural size, no fitting. */
  readonly width?: number | undefined
  /** Overrides the look's floor. */
  readonly minText?: number | undefined
  /** The drawing's context for an attempt's settings, room and last scene, which a form's `needs` is given. */
  readonly context?:
    | ((settings: Layout.Settings, width: number | undefined, previous?: Scene.Scene) => Diagram.Context)
    | undefined
  /** The last scene of this diagram: the attempt that drew it (its form, as tight and as turned) starts from it. */
  readonly previous?: Scene.Scene | undefined
}

/** The smallest text drawn, before scaling; 0 when there is none. */
const smallest = (scene: Scene.Scene): number => {
  let small: number | undefined
  for (const m of scene.marks) {
    if (m._tag === "Text" && m.lines.some((l) => l !== "")) small = Math.min(small ?? m.font.size, m.font.size)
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
const tooNarrow = (key: string): Problem.Problem => {
  const [at, message] = [`/layout/${key}`, `${key} keeps the drawing from fitting`]
  return { code: "too-narrow", severity: "warning", at, message, fix: [{ op: "remove", path: at }] }
}

/** A form's restatement, applied to a copy without pulling `effect/JsonPatch` into draw-only pages. */
const restated = <M>(model: M, patch: Patch.Patch): M => {
  const root = structuredClone(model)
  const slot = (at: object, t: string) => {
    if (!Array.isArray(at)) return t
    const hit = at.findIndex((e) => Keys.isRec(e) && e["id"] === t)
    return hit >= 0 ? String(hit) : t === "-" || Keys.isIndex(t) ? t : "-1"
  }
  for (const op of patch) {
    const path = Keys.parsePointer(op.path)
    if (path === undefined || path.length === 0) continue
    const last = path.pop() ?? ""
    let at: unknown = root
    for (const t of path) at = typeof at === "object" && at !== null ? Reflect.get(at, slot(at, t)) : undefined
    if (typeof at !== "object" || at === null) continue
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
 * Runs the ladder over a type's forms. `draw` lays out one attempt with the merged settings, and the last scene when
 * that attempt drew it; fitting chains the attempts as one resumable run, so the runtime can cancel it between slices.
 */
export const run = <M>(
  draw: (
    model: M,
    settings: Layout.Settings,
    width: number | undefined,
    previous?: Scene.Scene
  ) => Kernel.Run<Scene.Scene>,
  forms: ReadonlyArray<Form<M>>,
  model: M,
  authored: Layout.Settings,
  options: Options
): Kernel.Run<Scene.Scene> => {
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
    : [...listed].sort((x, y) => rank(x) - rank(y))
  const cache = new Map<Form<M>, Layout.Settings>()
  const wants = (f: Form<M>): Layout.Settings => {
    const hit = cache.get(f)
    if (hit !== undefined) return hit
    const w = f.settings?.(model, width ?? 0) ?? {}
    cache.set(f, w)
    return w
  }
  const turns = (f: Form<M>) =>
    !asWritten && authored.direction !== undefined && (wants(f).direction ?? authored.direction) !== authored.direction
  const loose = (f: Form<M>) => {
    if (f.tight === false || authored.spacing !== undefined) return true
    const ws = wants(f).spacing
    return ws !== undefined && Keys.same(ws, tighterOf(ws))
  }
  const attempts = [false, true].flatMap((turn) =>
    order.flatMap((form, index) =>
      turn && !turns(form) ? [] : [false, ...(loose(form) ? [] : [true])].map((tight) => ({ form, index, tight, turn }))
    )
  )
  const [tried, blocked] = [new Array<Scene.Fit["tried"][number]>(), new Set<string>()]
  const drawnAs: Array<{ readonly as: unknown; readonly scene: Scene.Scene }> = []
  let last: (() => Kernel.Run<Scene.Scene>) | undefined
  const attempt = (k: number): Kernel.Run<Scene.Scene> => {
    const a = attempts[k] ?? { form: { name: "as-is" }, index: 0, tight: false, turn: false }
    const wanted = wants(a.form)
    const name = a.form.name + (a.tight ? " (tight)" : "") + (a.turn ? " (turned)" : "")
    const settings: Record<string, unknown> = { ...authored }
    const changes: Array<Patch.Operation> = []
    for (const [key, value] of Object.entries(wanted)) {
      const mine: unknown = Reflect.get(authored, key)
      if (key === "rules" || value === undefined) continue
      if (mine === undefined || (a.turn && key === "direction")) {
        settings[key] = value
        changes.push({ op: mine === undefined ? "add" : "replace", path: `/layout/${key}`, value: Keys.toJson(value) })
      } else if (!Keys.same(mine, value)) blocked.add(key)
    }
    const authoredRules = authored.rules ?? []
    const rules = [...authoredRules, ...(wanted.rules ?? [])]
    const kept: Array<Layout.Rule> = []
    const origIndex: Array<number> = []
    rules.forEach((r, i) => {
      if (r._tag !== "Pin" || r.form === undefined || r.form === a.form.name) {
        kept.push(r)
        origIndex.push(i)
      }
    })
    settings["rules"] = kept
    const shifted = origIndex.some((orig, j) => orig !== j)
    const remapPath = (p: string): string => {
      if (!shifted || !p.startsWith("/layout/rules/")) return p
      const rest = p.slice(14)
      const slash = rest.indexOf("/")
      const head = slash < 0 ? rest : rest.slice(0, slash)
      if (!/^\d+$/.test(head)) return p
      const orig = origIndex[Number(head)]
      return orig === undefined ? p : `/layout/rules/${orig}${slash < 0 ? "" : rest.slice(slash)}`
    }
    const remapProblem = (p: Problem.Problem): Problem.Problem =>
      !shifted ? p : {
        ...p,
        at: remapPath(p.at),
        ...(p.related === undefined ? {} : { related: p.related.map(remapPath) }),
        ...(p.fix === undefined ? {} : { fix: p.fix.map((op) => ({ ...op, path: remapPath(op.path) })) })
      }
    if (a.tight) {
      const spacing = tighterOf(wanted.spacing)
      settings["spacing"] = spacing
      const prevIdx = changes.findIndex((c) => c.path === "/layout/spacing")
      const op = { op: "add" as const, path: "/layout/spacing", value: spacing }
      if (prevIdx >= 0) changes[prevIdx] = op
      else changes.push(op)
    }
    const was = options.previous
    const same = was?.fit.form === a.form.name && Keys.same(changes, was.fit.changes.slice(0, changes.length)) &&
      was.fit.changes[changes.length]?.path.startsWith("/layout/") !== true
    const previous = same ? was : undefined
    const patch = width === undefined ? undefined : a.form.restate?.(model, width)
    changes.push(...(patch ?? []))
    const [drawn, next] = [patch === undefined || patch.length === 0 ? model : restated(model, patch), attempts[k + 1]]
    const lastRung = next === undefined || next.index !== a.index || next.turn !== a.turn
    const ask = width !== undefined && !a.turn && next?.turn === false ? options.context : undefined
    const need = ask === undefined ? undefined : a.form.needs?.(drawn, ask(settings, width, previous))
    const leastNeed = need === undefined || need.smallestText <= 0 ? 0 : minText / need.smallestText
    if (
      need !== undefined && width !== undefined && need.width > width + 0.5 &&
      (!lastRung || (width === 0 && need.width > 0) || width / need.width < leastNeed)
    ) {
      tried.push({ form: name, needed: need.width, smallestText: need.smallestText })
      return attempt(k + 1)
    }
    const done = (scene: Scene.Scene, scale: number, lost: ReadonlyArray<Problem.Problem>) => {
      const message = `drawn in the ${name} form to fit ${width} px`
      const changed = [...(a.index > 0 || a.turn ? [{ op: "form", path: "/layout" }] : []), ...(patch ?? [])]
      const moved = changed.map((op): Problem.Problem => {
        const code = op.op === "remove" ? "omitted" : "form-changed"
        return { code, severity: code === "omitted" ? "warning" : "info", at: op.path, message, expected: a.form.name }
      })
      const record = { form: a.form.name, tried, given: width, needed: scene.width, scale }
      const fit = { ...record, smallestText: smallest(scene) * scale, changes: [...changes, ...scene.fit.changes] }
      const layout = shifted ? scene.layout.map(remapProblem) : scene.layout
      const fitProblems = shifted ? scene.fit.problems.map(remapProblem) : scene.fit.problems
      return Run.done({ ...scene, layout, fit: { ...fit, problems: [...moved, ...lost, ...fitProblems] } })
    }
    const as = [settings, patch, previous]
    const known = drawnAs.find((d) => Keys.same(d.as, as))?.scene
    return Run.flatMap(known === undefined ? draw(drawn, settings, width, previous) : Run.done(known), (scene) => {
      drawnAs.push({ as, scene })
      const small = smallest(scene)
      tried.push({ form: name, needed: scene.width, smallestText: small })
      const floor = small > 0 ? minText / small : 0
      const fits = width === undefined || (width > 0 ? scene.width <= width + 0.5 : scene.width <= 0)
      const scale = fits ? 1 : scene.width > 0 ? width / scene.width : 1
      if (fits || (lastRung && scale > 0 && scale >= floor)) return done(scene, scale, [])
      const least = small > 0 ? Math.min(1, floor) : 1
      const needs = Math.ceil(scene.width * least)
      const expected = { room: width, needs, overflow: needs - width }
      const message = `needs ${expected.overflow} px more than its ${width}; it scrolls`
      const scrolls = () =>
        done(scene, least, [
          { code: "scrolls", severity: "warning", at: "", message, expected },
          ...(small > 0
            ? [{
              code: "text-floor" as const,
              severity: "info" as const,
              at: "",
              message: `text at the ${minText} px floor`
            }]
            : []),
          ...(asWritten ? ["forms"] : [...blocked].filter((b) => b !== "direction")).map(tooNarrow)
        ])
      if (!a.turn) last = scrolls
      return next === undefined ? (last ?? scrolls)() : attempt(k + 1)
    })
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
  const max = Run.limits().maxUnits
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
