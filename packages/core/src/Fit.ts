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
import * as MutableHashMap from "effect/MutableHashMap"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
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
 * A scene an attempt drew, and what it drew it from (`P`: a visual type's preparation, say), which fitting carries
 * beside the scene untouched: the fitted scene's `from` is its attempt's.
 */
export interface Shot<P> {
  readonly scene: Scene.Scene
  readonly from: P
}

/** Why an attempt could not be laid out. */
type Failed = Solver.LayoutError | Kernel.BudgetExceeded

/**
 * How a drawing is drawn for one attempt: the model, the merged settings, the room, the last scene when that attempt
 * drew it, and what its form's `needs` worked out (`Need.prepared`).
 */
type Draw<M, A, R> = (
  model: M,
  settings: Layout.Settings,
  width: number | undefined,
  previous?: Visual.PreparedVisual,
  prepared?: unknown
) => Effect.Effect<A, Failed, R>

/**
 * Runs the ladder over a type's forms, attempt after attempt on the caller's fiber. `draw` lays out one attempt with
 * the merged settings, and the last scene when that attempt drew it. Each rung is told to `Observe.Current` (`FitRung`).
 */
export const run = <M, R = never>(
  draw: Draw<M, Scene.Scene, R>,
  forms: ReadonlyArray<Form<M>>,
  model: M,
  authored: Layout.Settings,
  options: Options
): Effect.Effect<Scene.Scene, Failed, R> =>
  Effect.map(
    runWith(
      (m: M, settings, width, previous, prepared) =>
        Effect.map(
          draw(m, settings, width, previous, prepared),
          (scene): Shot<undefined> => ({ scene, from: undefined })
        ),
      forms,
      model,
      authored,
      options
    ),
    (shot) => shot.scene
  )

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

/** A rung's name in `Scene.Fit.tried`: the form's, with ` (tight)` and ` (turned)` as it is. */
const rungName = <M>(rung: Rung<M>): string =>
  rung.form.name + (rung.tight ? " (tight)" : "") + (rung.turn ? " (turned)" : "")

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
          : Array.map([false, ...(loose(form) ? [] : [true])], (tight) => ({ form, index, tight, turn })))
  )

/** A problem's paths with each rule index moved back to the rule's place before some were left out. */
type Remap = (problems: ReadonlyArray<Problem.Problem>) => ReadonlyArray<Problem.Problem>

/**
 * The rules a form draws with (a `Pin` for another form left out), and the remap that moves each kept rule's index
 * in a problem's path back to its place among all the rules.
 */
const formRules = (rules: ReadonlyArray<Layout.Rule>, formName: string) => {
  const kept: Array<Layout.Rule> = []
  const origIndex: Array<number> = []
  Array.forEach(rules, (r, i) => {
    if (!isPin(r) || !r.form || r.form === formName) {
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
  const remap: Remap = (ps) =>
    shifted
      ? Array.map(ps, (p) => ({
        ...p,
        at: remapPath(p.at),
        ...(p.related && { related: Array.map(p.related, remapPath) }),
        ...(p.fix && { fix: Array.map(p.fix, (op) => ({ ...op, path: remapPath(op.path) })) })
      }))
      : ps
  return { kept, remap }
}

/**
 * The settings an attempt draws with: the author's, with each key the form wants and the author left out (or, turned,
 * the direction) added, each a change; the rules for the form; and tighter spacing on a tight rung. Says the keys the
 * form wanted otherwise than the author set them (`blocked`): an authored key that keeps the drawing from fitting.
 */
const settingsFor = (
  authored: Layout.Settings,
  wanted: Layout.Settings,
  formName: string,
  tight: boolean,
  turn: boolean
) => {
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
  const { kept, remap } = formRules([...(authored.rules ?? []), ...(wanted.rules ?? [])], formName)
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

/** A fitting's ladder and what its attempts have found so far. */
interface Ladder<M, P> {
  readonly model: M
  readonly options: Options
  /** Where fitting says what each rung did: the sink in effect as it begins. */
  readonly sink: Observe.Sink | undefined
  readonly authored: Layout.Settings
  readonly width: number | undefined
  readonly minText: number
  readonly asWritten: boolean
  readonly rungs: ReadonlyArray<Rung<M>>
  /** The settings each form wants, made once a form. */
  readonly wants: (form: Form<M>) => Layout.Settings
  /** Each attempt tried, drawn or passed by. */
  readonly tried: Array<Scene.Fit["tried"][number]>
  /** The authored keys a form wanted otherwise. */
  readonly blocked: Set<string>
  /** The attempts drawn and passed, filed by `drawnKey`, so one drawn alike reuses its shot (`drawnAlike`). */
  readonly drawnAs: MutableHashMap.MutableHashMap<string, ReadonlyArray<DrawnAs<P>>>
  /** The last unturned attempt's scrolling ending, which a turned ladder that runs out falls back to. */
  last: (() => Shot<P>) | undefined
}

/** An attempt drawn: the settings, patch and last drawing it was drawn from, and its shot. */
interface DrawnAs<P> {
  readonly settings: Record<string, unknown>
  readonly patch: Patch.Patch | undefined
  readonly previous: Visual.PreparedVisual | undefined
  readonly shot: Shot<P>
}

/** What one attempt draws: its place in the ladder, its rung, the settings and changes it draws with, and the model. */
interface Attempt<M> {
  readonly k: number
  readonly rung: Rung<M>
  readonly name: string
  readonly settings: Record<string, unknown>
  readonly changes: Array<Patch.Operation>
  readonly remap: Remap
  readonly patch: Patch.Patch | undefined
  readonly drawn: M
  readonly previous: Visual.PreparedVisual | undefined
}

/**
 * The last drawing, when the attempt drew it: its form, and the changes it made up to the attempt's own (and no
 * further layout change after them).
 */
const previousFor = <M>(options: Options, rung: Rung<M>, changes: ReadonlyArray<Patch.Operation>) => {
  const prev = options.previous
  const was = prev?.scene
  const same = was?.fit.form === rung.form.name && Patch.same(changes, was.fit.changes.slice(0, changes.length)) &&
    !Option.exists(Array.get(was.fit.changes, changes.length), (c) => String.startsWith(c.path, "/layout/"))
  return same ? prev : undefined
}

/** How a rung came out, as `Observe.FitRung` says it. */
type Outcome = "fits" | "over" | "chosen" | "reused" | "failed"

/** A patch as `Observe.FitRung` holds it: each operation, its description left out. */
const patchOf = (patch: Patch.Patch): Array<Observe.PatchOp> =>
  Array.map(
    patch,
    (op): Observe.PatchOp =>
      op.op === "remove" ? { op: op.op, path: op.path } : { op: op.op, path: op.path, value: op.value }
  )

/**
 * A rung's event (`FitRung`): its place in the ladder, its form, the room (at natural size, the width drawn, or 0 when
 * the drawing's width is no finite number, as the event holds only finite ones), how it came out, the scale it took
 * or would take unless 1, and the changes it made to the author's model and settings (its form's settings and
 * restatement, as `fit.changes` records them) unless none.
 */
const rungEvent = <M, P>(
  ladder: Ladder<M, P>,
  at: Attempt<M>,
  outcome: Outcome,
  drawn: number,
  scale: number,
  changes: Patch.Patch
): Observe.Event => ({
  _tag: "FitRung",
  rung: at.k,
  form: at.rung.form.name,
  width: ladder.width ?? (Number.isFinite(drawn) ? drawn : 0),
  outcome,
  ...(scale === 1 ? {} : { scale }),
  ...(changes.length === 0 ? {} : { patch: patchOf(changes) })
})

/**
 * How a rung laid out came out: `fits` the room; else `over` it, kept scaled on its form's last rung or passed for
 * the next; else, on its form's last rung and unable to scale above the text floor, `failed`.
 */
const outcomeOf = (fits: boolean, kept: boolean, lastRung: boolean): Outcome =>
  fits ? "fits" : kept || !lastRung ? "over" : "failed"

/**
 * Says a rung laid out (`FitRung`) when the sink takes `PASS`: `reused` first when its shot was an earlier attempt's,
 * then how it came out (`outcomeOf`) at the scale it would take.
 */
const sayShot = <M, P>(
  ladder: Ladder<M, P>,
  at: Attempt<M>,
  reused: boolean,
  drawn: number,
  scale: number,
  fits: boolean,
  kept: boolean,
  lastRung: boolean
): void => {
  const sink = ladder.sink
  if (sink !== undefined && (sink.mask & Observe.PASS) !== 0) {
    if (reused) sink.emit(rungEvent(ladder, at, "reused", drawn, 1, []))
    sink.emit(rungEvent(ladder, at, outcomeOf(fits, kept, lastRung), drawn, scale, at.changes))
  }
}

/**
 * Says a rung passed by unlaid (`FitRung`) when the sink takes `PASS`: over the room it needs (`need`), or on its
 * form's last rung, `failed`, as it could not scale above the text floor; at the scale the room would take.
 */
const saySkipped = <M, P>(ladder: Ladder<M, P>, at: Attempt<M>, need: number, lastRung: boolean): void => {
  const sink = ladder.sink
  if (sink !== undefined && (sink.mask & Observe.PASS) !== 0) {
    const scale = (ladder.width ?? need) / need
    sink.emit(rungEvent(ladder, at, lastRung ? "failed" : "over", need, scale, at.changes))
  }
}

/** Says a rung (`FitRung`) when the sink takes `PASS`. */
const sayRung = <M, P>(
  ladder: Ladder<M, P>,
  at: Attempt<M>,
  outcome: Outcome,
  drawn: number,
  scale: number,
  changes: Patch.Patch
): void => {
  const sink = ladder.sink
  if (sink !== undefined && (sink.mask & Observe.PASS) !== 0) {
    sink.emit(rungEvent(ladder, at, outcome, drawn, scale, changes))
  }
}

/**
 * Says whether an attempt laid out starts from the last drawing (`CacheOp` of `fit/previous`: a hit when it drew it),
 * when there is one and the sink takes `CACHE`.
 */
const sayPrevious = <M, P>(ladder: Ladder<M, P>, at: Attempt<M>): void => {
  const sink = ladder.sink
  if (sink !== undefined && (sink.mask & Observe.CACHE) !== 0 && ladder.options.previous !== undefined) {
    sink.emit({ _tag: "CacheOp", cache: "fit/previous", op: at.previous === undefined ? "miss" : "hit", key: at.name })
  }
}

/**
 * What an attempt's form needs, asked before it is laid out: on an unturned rung before the turned ones, in a room. Its
 * `prepared` reaches the drawing when the attempt is drawn after all.
 */
const needOf = <M, P>({ options, width }: Ladder<M, P>, at: Attempt<M>, next: Rung<M> | undefined) =>
  width === undefined || at.rung.turn || next?.turn !== false || !options.context
    ? undefined
    : at.rung.form.needs?.(at.drawn, options.context(at.settings, width, at.previous))

/**
 * Whether an attempt is passed by for its need: wider than the room, and not its form's last rung or unable to scale to
 * the room above the text floor.
 */
const passed = <M, P>({ minText, width }: Ladder<M, P>, need: Need, lastRung: boolean): boolean => {
  if (width === undefined || need.width <= width + 0.5) return false
  const least = need.smallestText > 0 ? minText / need.smallestText : 0
  return !lastRung || width === 0 || width / need.width < least
}

/** The fitted shot: the attempt's scene at `scale`, its fit recorded, and the problems of its form change and `lost`. */
const fitted = <M, P>(
  ladder: Ladder<M, P>,
  at: Attempt<M>,
  { from, scene }: Shot<P>,
  scale: number,
  lost: ReadonlyArray<Problem.Problem>
): Shot<P> => {
  const { rung } = at
  const message = `drawn in the ${at.name} form to fit ${ladder.width} px`
  const changed = [...(rung.index > 0 || rung.turn ? [{ op: "form", path: "/layout" }] : []), ...(at.patch ?? [])]
  const moved = Array.map(changed, (op): Problem.Problem => {
    const code = op.op === "remove" ? "omitted" : "form-changed"
    return Problem.make(code, op.path, message, { expected: rung.form.name })
  })
  const record = { form: rung.form.name, tried: ladder.tried, given: ladder.width, needed: scene.width, scale }
  const fit = { ...record, smallestText: smallest(scene) * scale, changes: [...at.changes, ...scene.fit.changes] }
  sayRung(ladder, at, "chosen", scene.width, scale, fit.changes)
  return {
    scene: {
      ...scene,
      layout: at.remap(scene.layout),
      fit: { ...fit, problems: [...moved, ...lost, ...at.remap(scene.fit.problems)] }
    },
    from
  }
}

/** Attempt `k` of the ladder: what its rung draws with, the authored keys it wanted otherwise kept in `blocked`. */
const attemptAt = <M, P>(ladder: Ladder<M, P>, k: number): Attempt<M> => {
  const { model, options, width } = ladder
  const rung = ladder.rungs[k] ?? { form: { name: "as-is" }, index: 0, tight: false, turn: false }
  const wanted = settingsFor(ladder.authored, ladder.wants(rung.form), rung.form.name, rung.tight, rung.turn)
  for (const key of wanted.blocked) ladder.blocked.add(key)
  const { changes, remap, settings } = wanted
  const previous = previousFor(options, rung, changes)
  const patch = width === undefined ? undefined : rung.form.restate?.(model, width)
  if (patch) changes.push(...patch)
  const drawn = patch?.length ? restated(model, patch) : model
  return { k, rung, name: rungName(rung), settings, changes, remap, patch, drawn, previous }
}

/**
 * What attempts drawn alike have in common that costs nothing to read: the settings forms turn on, and how long the
 * patch is. Most attempts differ here, so few settings are compared whole, and none are hashed.
 */
const drawnKey = <M>({ patch, settings }: Attempt<M>): string =>
  Array.join(Array.map([settings["direction"], settings["edgeLabels"], patch?.length], globalThis.String), " ")

/**
 * The shot of an attempt drawn alike already, if any: from settings and a patch alike, over the very same last drawing
 * (by reference: it is the run's own or none, never one made alike).
 */
const drawnAlike = <M, P>({ drawnAs }: Ladder<M, P>, at: Attempt<M>): Shot<P> | undefined => {
  if (MutableHashMap.isEmpty(drawnAs)) return undefined
  const filed = Option.getOrUndefined(MutableHashMap.get(drawnAs, drawnKey(at)))
  const alike = Array.findFirst(
    filed ?? [],
    (was) => was.previous === at.previous && Patch.same(was.settings, at.settings) && Patch.same(was.patch, at.patch)
  )
  return Option.getOrUndefined(alike)?.shot
}

/**
 * An attempt's shot judged: the fitted one when it fits or, on its form's last rung, scales to the room above the text
 * floor; past the last attempt, the last unturned attempt scrolled at the floor; else `undefined`, for the next.
 */
const judged = <M, P>(
  ladder: Ladder<M, P>,
  at: Attempt<M>,
  shot: Shot<P>,
  reused: boolean,
  next: Rung<M> | undefined,
  lastRung: boolean
): Shot<P> | undefined => {
  const { asWritten, blocked, minText, width } = ladder
  const { scene } = shot
  const small = smallest(scene)
  ladder.tried.push({ form: at.name, needed: scene.width, smallestText: small })
  const floor = small > 0 ? minText / small : 0
  const fits = width === undefined || (width > 0 ? scene.width <= width + 0.5 : scene.width <= 0)
  const scale = fits ? 1 : scene.width > 0 ? width / scene.width : 1
  const kept = fits || (lastRung && scale > 0 && scale >= floor)
  sayShot(ladder, at, reused, scene.width, scale, fits, kept, lastRung)
  if (kept) return fitted(ladder, at, shot, scale, [])
  const least = small > 0 ? Math.min(1, floor) : 1
  const needs = Math.ceil(scene.width * least)
  const expected = { room: width, needs, overflow: needs - width }
  const message = `needs ${expected.overflow} px more than its ${width}; it scrolls`
  const scrolls = () =>
    fitted(ladder, at, shot, least, [
      Problem.make("scrolls", "", message, { expected }),
      ...(small > 0 ? [Problem.make("text-floor", "", `text at the ${minText} px floor`)] : []),
      ...Array.map(asWritten ? ["forms"] : Array.filter([...blocked], (b) => b !== "direction"), tooNarrow)
    ])
  if (!at.rung.turn) ladder.last = scrolls
  return next === undefined ? (ladder.last ?? scrolls)() : undefined
}

/**
 * The ladder climbed, attempt by attempt: one passed by when its need cannot fit, else drawn (or an earlier shot
 * reused) and judged. A fitting whose attempts have taken a slice yields before the next.
 */
const climb = /*#__PURE__*/ Effect.fnUntraced(function*<M, P, R>(ladder: Ladder<M, P>, draw: Draw<M, Shot<P>, R>) {
  for (let k = 0;; k++) {
    if (k > 0) yield* rested
    const at = attemptAt(ladder, k)
    const next = ladder.rungs[k + 1]
    const lastRung = next?.index !== at.rung.index || next.turn !== at.rung.turn
    const need = needOf(ladder, at, next)
    if (need !== undefined && passed(ladder, need, lastRung)) {
      ladder.tried.push({ form: at.name, needed: need.width, smallestText: need.smallestText })
      saySkipped(ladder, at, need.width, lastRung)
      continue
    }
    const alike = drawnAlike(ladder, at)
    if (alike === undefined) sayPrevious(ladder, at)
    const shot = alike ?? (yield* draw(at.drawn, at.settings, ladder.width, at.previous, need?.prepared))
    const done = judged(ladder, at, shot, alike !== undefined, next, lastRung)
    if (done !== undefined) return done
    const { patch, previous, settings } = at
    const filed = Option.getOrElse(MutableHashMap.get(ladder.drawnAs, drawnKey(at)), () => [])
    MutableHashMap.set(ladder.drawnAs, drawnKey(at), [...filed, { settings, patch, previous, shot }])
  }
})

/**
 * `run` for a drawing that draws its scene from something it keeps (`Shot`): the fitted scene with what its attempt
 * drew it from, so a pipeline finishing a visual type's drawing has the visual's preparation in hand.
 */
export const runWith = <M, P, R = never>(
  draw: Draw<M, Shot<P>, R>,
  forms: ReadonlyArray<Form<M>>,
  model: M,
  authored: Layout.Settings,
  options: Options
): Effect.Effect<Shot<P>, Failed, R> =>
  Effect.withFiber((fiber) =>
    climb(ladderOf<M, P>(forms, model, authored, options, Observe.boundIn(fiber, Observe.PASS | Observe.CACHE)), draw)
  )

/** The ladder of a fitting before its first attempt: the forms in the author's order, and the rungs they make. */
const ladderOf = <M, P>(
  forms: ReadonlyArray<Form<M>>,
  model: M,
  authored: Layout.Settings,
  options: Options,
  sink: Observe.Sink | undefined
): Ladder<M, P> => {
  const width = roomOf(options.width)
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
    const cached = cache.get(f)
    if (cached) return cached
    const made = f.settings?.(model, width ?? 0) ?? {}
    cache.set(f, made)
    return made
  }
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
    sink,
    authored,
    width,
    minText: floorOf(options.minText),
    asWritten,
    rungs: rungsOf(order, turns, loose),
    wants,
    tried: [],
    blocked: new Set(),
    drawnAs: MutableHashMap.empty(),
    last: undefined
  }
}

/**
 * The widths in `[min, max]` where the chosen form changes, found by bisection: a static page writes one drawing
 * per range and switches with container queries (`Svg.responsive`). Each width is fitted within `Kernel.Budget` on its
 * own; one that runs past it has no form, so the range around it keeps its neighbour's.
 */
export const boundaries = /*#__PURE__*/ Effect.fn("effect-diagram/Fit/boundaries", { captureStackTrace: false })(
  function*<M, R = never>(
    draw: Draw<M, Scene.Scene, R>,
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
