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
import type * as Kernel from "@effect-diagram/doc/Kernel"
import * as Observe from "@effect-diagram/doc/Observe"
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Problem from "@effect-diagram/doc/Problem"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Solver from "@effect-diagram/scene/Solver"
import type * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import * as Struct from "effect/Struct"
import { isPin, isText } from "./internal/kits/tags.ts"
import { cuts } from "./internal/run/cuts.ts"
import type { DrawAttempt, Form, Need } from "./internal/run/diagramTypes.ts"
import { metered, meterIn, rested } from "./internal/run/meter.ts"

export type { Form, Need } from "./internal/run/diagramTypes.ts"

/** What fitting needs besides the model. */
export interface Options {
  /** The room in CSS px; absent means natural size, no fitting. */
  readonly width?: number | undefined
  /** Overrides the look's floor. */
  readonly minText?: number | undefined
  /** The drawing's context for an attempt's settings, room and last scene, which a form's `needs` is given. */
  readonly context?:
    | ((settings: Layout.Settings, width: number | undefined, previous?: Visual.PreparedVisual) => DrawAttempt)
    | undefined
  /** The last drawing of this diagram: the attempt that drew it (its form, as tight and as turned) starts from it. */
  readonly previous?: Visual.PreparedVisual | undefined
}

/** The smallest text drawn, before scaling; 0 when there is none. */
const smallest = (scene: Scene.Scene): number => {
  let small: number | undefined
  for (const m of scene.marks) {
    if (isText(m) && Array.some(m.lines, (l) => l !== "")) small = Math.min(small ?? m.font.size, m.font.size)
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
 * How a drawing is drawn for one attempt: the model, the merged settings, the room, the last scene when that attempt
 * drew it, and what its form's `needs` worked out (`Need.prepared`).
 */
type Draw<M, R> = (
  model: M,
  settings: Layout.Settings,
  width: number | undefined,
  previous?: Visual.PreparedVisual,
  prepared?: unknown
) => Effect.Effect<Scene.Scene, Solver.LayoutError | Kernel.BudgetExceeded, R>

/** The room fitting fits to: none when absent, NaN or infinite, else at least 0. */
const roomOf = (width: number | undefined): number | undefined =>
  width === undefined || Number.isNaN(width) || width === Infinity ? undefined : Math.max(0, width)

/** The text floor: `minText` when finite, else 12, and never below 11. */
const floorOf = (minText: number | undefined): number =>
  Math.max(11, minText !== undefined && Number.isFinite(minText) ? minText : 12)

/** One rung of the ladder: a form, its place in the order, and whether it is drawn tighter and turned. */
interface Rung<M> {
  readonly form: Form<M>
  readonly index: number
  readonly tight: boolean
  readonly turn: boolean
}

/** A problem's paths with each rule index moved back to the rule's place before some were left out. */
type Remap = (problems: ReadonlyArray<Problem.Problem>) => ReadonlyArray<Problem.Problem>

/**
 * The rules a form draws with (a `Pin` for another form left out), and the remap that moves each kept rule's index
 * in a problem's path back to its place among all the rules.
 */
const formRules = (rules: ReadonlyArray<Layout.Rule>, formName: string) => {
  const reads = (r: Layout.Rule) => !isPin(r) || !r.form || r.form === formName
  const from = Array.flatMap(rules, (r, i) => (reads(r) ? [i] : []))
  const remapPath = (p: string): string =>
    // pattern-exception: PAT-04 — a moved rule's index in a problem's path (no Effect form: String.replace takes no replacer function)
    // oxlint-disable-next-line effecttsgo/prefer-effect-string
    p.replace(/^\/layout\/rules\/(\d+)(?=\/|$)/, (m, i) => {
      const orig = from[Number(i)]
      return orig === undefined ? m : `/layout/rules/${orig}`
    })
  const remap: Remap = (ps) =>
    from.length === rules.length
      ? ps
      : Array.map(ps, (p) => ({
        ...p,
        at: remapPath(p.at),
        ...(p.related && { related: Array.map(p.related, remapPath) }),
        ...(p.fix && { fix: Array.map(p.fix, (op) => ({ ...op, path: remapPath(op.path) })) })
      }))
  return { kept: Array.filter(rules, reads), remap }
}

/**
 * The settings an attempt draws with: the author's, with each key the form wants and the author left out (or, turned,
 * the direction) added, each a change; the rules for the form; and tighter spacing on a tight rung. Says the keys the
 * form wanted otherwise than the author set them (`blocked`): an authored key that keeps the drawing from fitting.
 */
const settingsFor = <M>(authored: Layout.Settings, wanted: Layout.Settings, { form, tight, turn }: Rung<M>) => {
  const settings: Record<string, unknown> = { ...authored }
  const changes: Array<Patch.Operation> = []
  const blocked: Array<string> = []
  for (const key of Struct.keys(wanted)) {
    const value: unknown = wanted[key]
    const mine: unknown = authored[key]
    if (key === "rules" || value === undefined) continue
    if (mine === undefined || (turn && key === "direction")) {
      settings[key] = value
      changes.push({ op: mine === undefined ? "add" : "replace", path: `/layout/${key}`, value: Patch.toJson(value) })
    } else if (!Patch.same(mine, value)) blocked.push(key)
  }
  const { kept, remap } = formRules([...(authored.rules ?? []), ...(wanted.rules ?? [])], form.name)
  settings["rules"] = kept
  if (tight) {
    const spacing = tighterOf(wanted.spacing)
    settings["spacing"] = spacing
    const i = Option.getOrElse(
      Array.findFirstIndex(changes, (c) => c.path === "/layout/spacing"),
      () => changes.length
    )
    changes[i] = { op: "add", path: "/layout/spacing", value: spacing }
  }
  return { settings, changes, remap, blocked }
}

/** What one attempt draws: its rung, the settings and changes it draws with, and the model. */
interface Attempt<M> extends Omit<ReturnType<typeof settingsFor>, "blocked"> {
  /** Its place in the ladder. */
  readonly k: number
  readonly rung: Rung<M>
  /** Its name in `Scene.Fit.tried`: the form's, with ` (tight)` and ` (turned)` as it is. */
  readonly name: string
  readonly patch: Patch.Patch | undefined
  readonly drawn: M
  readonly previous: Visual.PreparedVisual | undefined
}

/**
 * The rungs in the order tried: each form as it is, then tighter (unless it is loose already), in the form order; then
 * the same again turned, for the forms whose direction differs from the author's.
 */
const rungsOf = <M>(
  order: ReadonlyArray<Form<M>>,
  turns: (form: Form<M>) => boolean,
  loose: (form: Form<M>) => boolean
): ReadonlyArray<Rung<M>> =>
  Array.flatMap(
    [false, true],
    (turn) =>
      Array.flatMap(order, (form, index) =>
        turn && !turns(form)
          ? []
          : Array.map(loose(form) ? [false] : [false, true], (tight) => ({ form, index, tight, turn })))
  )

/** A fitting's ladder: what it was asked, its rungs in order, and what trying them has found so far. */
type Ladder<M> = ReturnType<typeof ladderOf<M>>

/** The ladder before its first attempt: the forms in the author's order, and the rungs they make. */
const ladderOf = <M>(
  forms: ReadonlyArray<Form<M>>,
  model: M,
  authored: Layout.Settings,
  options: Options,
  sink: Observe.Sink | undefined
) => {
  const width = roomOf(options.width)
  const named = authored.forms ?? []
  const asWritten = named.includes("as-written")
  const listed: ReadonlyArray<Form<M>> = forms.length > 0 ? forms : [{ name: "as-is" }]
  // The author's forms in their order, then the rest in the type's (unsigned, indexOf's -1 comes last).
  const rank = (f: Form<M>) => named.indexOf(f.name) >>> 0
  const order: ReadonlyArray<Form<M>> = asWritten
    ? [{ name: "as-written" }]
    : Array.sortWith(listed, rank, Order.Number)
  const wanted = new Map(Array.map(order, (f) => [f, f.settings?.(model, width ?? 0) ?? {}] as const))
  const wants = (f: Form<M>): Layout.Settings => wanted.get(f) ?? {}
  const turns = (f: Form<M>) =>
    !asWritten && authored.direction !== undefined && (wants(f).direction ?? authored.direction) !== authored.direction
  const loose = (f: Form<M>) => {
    if (f.tight === false || authored.spacing !== undefined) return true
    const ws = wants(f).spacing
    return ws !== undefined && Patch.same(ws, tighterOf(ws))
  }
  return {
    model,
    options,
    /** Where fitting says what each rung did: the sink in effect as it begins. */
    sink,
    authored,
    width,
    minText: floorOf(options.minText),
    asWritten,
    rungs: rungsOf(order, turns, loose),
    wants,
    /** Each attempt tried, drawn or passed by. */
    tried: Array.empty<Scene.Fit["tried"][number]>(),
    /** The authored keys a form wanted otherwise. */
    blocked: new Set<string>()
  }
}

/**
 * The last drawing, when the attempt drew it: its form, and the changes it made up to the attempt's own (and no
 * further layout change after them).
 */
const previousFor = <M>({ previous }: Options, rung: Rung<M>, changes: ReadonlyArray<Patch.Operation>) => {
  const was = previous?.scene.fit
  const same = was?.form === rung.form.name && Patch.same(changes, was.changes.slice(0, changes.length)) &&
    !Option.exists(Array.get(was.changes, changes.length), (c) => String.startsWith(c.path, "/layout/"))
  return same ? previous : undefined
}

/** A patch as `Observe.FitRung` holds it: each operation, its description left out. */
const patchOf = (patch: Patch.Patch): Array<Observe.PatchOp> =>
  Array.map(
    patch,
    (op): Observe.PatchOp =>
      op.op === "remove" ? { op: op.op, path: op.path } : { op: op.op, path: op.path, value: op.value }
  )

/**
 * Says how a rung came out (`FitRung`) when the sink takes `PASS`: its place in the ladder, its form, the room (at
 * natural size, the width drawn, or 0 when that is no finite number, as the event holds only finite ones), the scale it
 * took or would take unless 1, and the changes it made to the author's model and settings (as `fit.changes` records
 * them) unless none.
 */
const say = <M>(
  { sink, width }: Ladder<M>,
  { k, rung }: Attempt<M>,
  outcome: "fits" | "over" | "chosen" | "reused" | "failed",
  drawn: number,
  scale = 1,
  changes: Patch.Patch = []
): void => {
  if (sink === undefined || (sink.mask & Observe.PASS) === 0) return
  sink.emit({
    _tag: "FitRung",
    rung: k,
    form: rung.form.name,
    width: width ?? (Number.isFinite(drawn) ? drawn : 0),
    outcome,
    ...(scale === 1 ? {} : { scale }),
    ...(changes.length === 0 ? {} : { patch: patchOf(changes) })
  })
}

/**
 * Says whether an attempt laid out starts from the last drawing (`CacheOp` of `fit/previous`: a hit when it drew it),
 * when there is one and the sink takes `CACHE`.
 */
const sayPrevious = <M>({ options, sink }: Ladder<M>, { name, previous }: Attempt<M>): void => {
  if (sink === undefined || (sink.mask & Observe.CACHE) === 0 || options.previous === undefined) return
  sink.emit({ _tag: "CacheOp", cache: "fit/previous", op: previous === undefined ? "miss" : "hit", key: name })
}

/**
 * What an attempt's form needs, asked before it is laid out: on an unturned rung before the turned ones, in a room. Its
 * `prepared` reaches the drawing when the attempt is drawn after all.
 */
const needOf = <M>({ options, width }: Ladder<M>, at: Attempt<M>, next: Rung<M> | undefined) =>
  width === undefined || at.rung.turn || next?.turn !== false || !options.context
    ? undefined
    : at.rung.form.needs?.(at.drawn, options.context(at.settings, width, at.previous))

/**
 * Whether an attempt is passed by for its need: wider than the room, and not its form's last rung or unable to scale to
 * the room above the text floor.
 */
const passed = <M>({ minText, width }: Ladder<M>, need: Need, lastRung: boolean): boolean => {
  if (width === undefined || need.width <= width + 0.5) return false
  const least = need.smallestText > 0 ? minText / need.smallestText : 0
  return !lastRung || width === 0 || width / need.width < least
}

/** The attempt kept: its scene at `scale`, its fit recorded, and the problems of its form change and `lost`. */
const fitted = <M>(
  ladder: Ladder<M>,
  at: Attempt<M>,
  scene: Scene.Scene,
  scale: number,
  lost: ReadonlyArray<Problem.Problem>
): Scene.Scene => {
  const { name, patch, remap, rung } = at
  const message = `drawn in the ${name} form to fit ${ladder.width} px`
  const changed = [...(rung.index > 0 || rung.turn ? [{ op: "form", path: "/layout" }] : []), ...(patch ?? [])]
  const moved = Array.map(changed, (op): Problem.Problem => {
    const code = op.op === "remove" ? "omitted" : "form-changed"
    return Problem.make(code, op.path, message, { expected: rung.form.name })
  })
  const changes = [...at.changes, ...scene.fit.changes]
  say(ladder, at, "chosen", scene.width, scale, changes)
  return {
    ...scene,
    layout: remap(scene.layout),
    fit: {
      form: rung.form.name,
      tried: ladder.tried,
      given: ladder.width,
      needed: scene.width,
      scale,
      smallestText: smallest(scene) * scale,
      changes,
      problems: [...moved, ...lost, ...remap(scene.fit.problems)]
    }
  }
}

/** Attempt `k` of the ladder: what its rung draws with, the authored keys it wanted otherwise kept in `blocked`. */
const attemptAt = <M>(ladder: Ladder<M>, rung: Rung<M>, k: number): Attempt<M> => {
  const { model, options, width } = ladder
  const { blocked, changes, remap, settings } = settingsFor(ladder.authored, ladder.wants(rung.form), rung)
  for (const key of blocked) ladder.blocked.add(key)
  const previous = previousFor(options, rung, changes)
  const patch = width === undefined ? undefined : rung.form.restate?.(model, width)
  if (patch) changes.push(...patch)
  const drawn = patch?.length ? restated(model, patch) : model
  const name = rung.form.name + (rung.tight ? " (tight)" : "") + (rung.turn ? " (turned)" : "")
  return { k, rung, name, settings, changes, remap, patch, drawn, previous }
}

/**
 * An attempt's scene judged: `kept` when it fits or, on its form's last rung, scales to the room above the text floor;
 * and `scrolled`, it at the floor, for when no attempt is kept.
 */
const judged = <M>(ladder: Ladder<M>, at: Attempt<M>, scene: Scene.Scene, lastRung: boolean) => {
  const { asWritten, blocked, minText, width } = ladder
  const small = smallest(scene)
  ladder.tried.push({ form: at.name, needed: scene.width, smallestText: small })
  const floor = small > 0 ? minText / small : 0
  const fits = width === undefined || (width > 0 ? scene.width <= width + 0.5 : scene.width <= 0)
  const scale = fits ? 1 : scene.width > 0 ? width / scene.width : 1
  const keeps = fits || (lastRung && scale > 0 && scale >= floor)
  say(ladder, at, fits ? "fits" : keeps || !lastRung ? "over" : "failed", scene.width, scale, at.changes)
  const scrolled = () => {
    const least = small > 0 ? Math.min(1, floor) : 1
    const needs = Math.ceil(scene.width * least)
    const room = width ?? 0
    const expected = { room, needs, overflow: needs - room }
    const message = `needs ${expected.overflow} px more than its ${room}; it scrolls`
    return fitted(ladder, at, scene, least, [
      Problem.make("scrolls", "", message, { expected }),
      ...(small > 0 ? [Problem.make("text-floor", "", `text at the ${minText} px floor`)] : []),
      ...Array.map(asWritten ? ["forms"] : Array.filter([...blocked], (b) => b !== "direction"), tooNarrow)
    ])
  }
  return { kept: keeps ? fitted(ladder, at, scene, scale, []) : undefined, scrolled }
}

/**
 * Runs the ladder over a type's forms, attempt after attempt on the caller's fiber: one passed by when its need cannot
 * fit, else drawn (an earlier attempt's scene where one drew alike: the same settings and patch, over the same last
 * drawing) and judged, and past the last, the last unturned attempt scrolled at the text floor. A fitting whose attempts
 * have taken a slice yields before the next. Each rung is told to `Observe.Current` (`FitRung`).
 */
export const run = /*#__PURE__*/ Effect.fnUntraced(function*<M, R = never>(
  draw: Draw<M, R>,
  forms: ReadonlyArray<Form<M>>,
  model: M,
  authored: Layout.Settings,
  options: Options
) {
  const sink = yield* Effect.withFiberSucceed((fiber) => Observe.boundIn(fiber, Observe.PASS | Observe.CACHE))
  const ladder = ladderOf(forms, model, authored, options, sink)
  const drawn: Array<readonly [at: Attempt<M>, scene: Scene.Scene]> = []
  let last: (() => Scene.Scene) | undefined
  for (const [k, rung] of ladder.rungs.entries()) {
    if (k > 0) yield* rested
    const at = attemptAt(ladder, rung, k)
    const next = ladder.rungs[k + 1]
    const lastRung = next?.index !== rung.index || next.turn !== rung.turn
    const need = needOf(ladder, at, next)
    if (need !== undefined && passed(ladder, need, lastRung)) {
      ladder.tried.push({ form: at.name, needed: need.width, smallestText: need.smallestText })
      say(ladder, at, lastRung ? "failed" : "over", need.width, (ladder.width ?? need.width) / need.width, at.changes)
      continue
    }
    const alike = Array.findFirst(
      drawn,
      ([was]) =>
        was.previous === at.previous && Patch.same(was.settings, at.settings) && Patch.same(was.patch, at.patch)
    )
    let scene: Scene.Scene
    if (Option.isSome(alike)) {
      scene = alike.value[1]
      say(ladder, at, "reused", scene.width)
    } else {
      sayPrevious(ladder, at)
      scene = yield* draw(at.drawn, at.settings, ladder.width, at.previous, need?.prepared)
    }
    const { kept, scrolled } = judged(ladder, at, scene, lastRung)
    if (kept !== undefined) return kept
    if (!rung.turn || last === undefined) last = scrolled
    drawn.push([at, scene])
  }
  return last === undefined ? yield* Effect.die("a drawing has no form to draw") : last()
})

/**
 * The widths in `[min, max]` where the chosen form changes, found by bisection: a static page writes one drawing
 * per range and switches with container queries (`Svg.responsive`). Each width is fitted within `Kernel.Budget` on its
 * own; one that runs past it has no form, so the range around it keeps its neighbour's.
 */
export const boundaries = /*#__PURE__*/ Effect.fn("effect-diagram/Fit/boundaries", { captureStackTrace: false })(
  function*<M, R = never>(
    draw: Draw<M, R>,
    forms: ReadonlyArray<Form<M>>,
    model: M,
    authored: Layout.Settings,
    range: { readonly min: number; readonly max: number; readonly step?: number | undefined }
  ): Effect.fn.Return<ReadonlyArray<{ readonly from: number; readonly form: string }>, Solver.LayoutError, R> {
    const formAt = (width: number) =>
      Effect.withFiber((fiber) =>
        metered(run(draw, forms, model, authored, { width }), meterIn(fiber)).pipe(
          Effect.map((scene) => scene.fit.form),
          Effect.catchTag("BudgetExceeded", () => Effect.succeed(""))
        )
      )
    const out: Array<{ readonly from: number; readonly form: string }> = []
    for (const c of yield* cuts(formAt, range)) {
      if (c.form !== "" && out.at(-1)?.form !== c.form) out.push(c)
    }
    return out
  }
)
