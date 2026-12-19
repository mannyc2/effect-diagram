/**
 * Compiling clips (spec 03 §3.5): one switch turns each clip's node into the step it is, placed at a time, its targets
 * resolved on the scene showing then; the placed steps go to the step engine (`timeline.ts`), so a timeline of clips
 * draws exactly what the same steps draw.
 *
 * Every clip placed gets an id of its own, `<n>:<name>`, numbered in the order clips are placed: two identical clips
 * at one time are two clips. Two `replace` clips writing one channel of one target over overlapping times are a
 * problem the timeline reports (`motion/overlap`) unless the later one says how it overwrites.
 *
 * Building on a timeline (`append`, `withOptions`: `Motion.add`, `label`, `inViewport`, `withNarration`) links the
 * change to the timeline before it and compiles once, when the timeline is first read: a timeline built of n clips is
 * compiled once, not once a clip.
 */
import type * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Match from "effect/Match"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import { clipOf, delaysOf, lengthOf, make, nameOf, type Node, nodeOf, type Spec, specNode } from "./clip.ts"
import { clamp01 } from "./curve.ts"
import { HIGHLIGHT_DIM } from "./presets.ts"
import type * as Motion from "./step.ts"
import {
  type Anchor,
  answers,
  type Channel,
  channelsOf,
  copyId,
  cueAt,
  type Entry,
  isGroup,
  isStart,
  isStep,
  ms,
  place,
  type Source,
  type Target
} from "./step.ts"
import { insideOf, lazily, lengthOf as stepLength, type Meta, placedOf, timeline } from "./timeline.ts"
import { durationOf } from "./tween.ts"

/** What a clip writes: a channel of each target, how it meets earlier writes and what it cuts of them. */
interface Writes {
  readonly channels: ReadonlyArray<Channel>
  readonly composite: Motion.Composite
  readonly overwrite: Motion.Overwrite
}

type Window = { readonly start: number; readonly end: number }

interface Placed extends Window {
  /** Where what follows it starts: a group's last clip's end. */
  readonly tail: number
  readonly label: boolean
}

interface Write extends Writes, Window {
  readonly id: string
  readonly name: string
}

interface Ctx {
  readonly options: Motion.TimelineOptions
  readonly out: Array<Motion.Step>
  readonly shows: Array<{ readonly start: number; readonly scene: Scene.Scene }>
  readonly labels: Map<string, number>
  readonly problems: Array<Problem.Problem>
  readonly writes: Array<Write>
  readonly clips: Array<{ readonly id: string; readonly start: number; readonly end: number }>
  readonly scenes: Array<() => Scene.Scene>
  override: { readonly composite?: Motion.Composite | undefined; readonly overwrite?: Motion.Overwrite | undefined }
  dynamic: boolean
  /** Steps that say whether they are dynamic only once a manifest asks. */
  readonly asks: Array<() => boolean>
  count: number
}

const isVisualRef = (u: unknown): u is Visual.Ref => Predicate.hasProperty(u, Visual.RefTypeId)
const isMany = (t: Target): t is ReadonlyArray<Visual.Ref | Part.Ref | string> => Array.isArray(t)
const isPartRef = (u: unknown): u is Part.Ref =>
  Predicate.hasProperty(u, "collection") && Predicate.hasProperty(u, "id") && Predicate.isString(u.id)
const isBox = (u: unknown): u is Scene.Box => Predicate.hasProperty(u, "width") && Predicate.hasProperty(u, "height")

/** A selection's marks on a scene: by id, role, class and collection (its model's `where` and `type` need a model). */
const selected = (select: Part.Select, scene: Scene.Scene): ReadonlyArray<string> =>
  Array.map(
    Array.filter(scene.marks, (m) =>
      (select.ids === undefined || select.ids.includes(m.id) ||
        (m.part !== undefined && select.ids.includes(m.part))) &&
      (select.role === undefined || m.role === select.role) &&
      (select.class === undefined || m.class === select.class) &&
      (select.collection === undefined || String.startsWith(`${select.collection}/`)(m.part ?? m.id))),
    (m) => m.id
  )

/** The names a target gives on a scene: ids of marks, parts and groups, as steps name them. */
export const namesOf = (target: Target | undefined, scene: Scene.Scene): ReadonlyArray<string> => {
  if (target === undefined) return []
  if (Predicate.isString(target)) return [target]
  if (isMany(target)) return Array.dedupe(Array.flatMap(target, (t) => namesOf(t, scene)))
  if (isVisualRef(target)) return [target.id]
  if (isPartRef(target)) return [`${target.collection}/${target.id}`]
  return selected(target, scene)
}

/** The marks a step's names pick on a scene, by mark id, part or group. */
const picked = (scene: Scene.Scene, names: ReadonlyArray<string>): ReadonlyArray<Scene.Mark> =>
  Array.filter(scene.marks, (m) => Array.some(names, (name) => answers(m, name) || m.group === name))

const pathMark = (id: string, outline: Scene.Outline, color: string, width: number): Scene.Mark => ({
  _tag: "Path",
  id,
  role: "decoration",
  outline,
  paint: { fill: "none", stroke: color, strokeWidth: width }
})

const ellipseOutline = (b: Scene.Box): Scene.Outline =>
  Scene.polyline(
    Array.makeBy(48, (i) => {
      const a = (2 * Math.PI * i) / 48
      return {
        x: b.x + b.width / 2 + (b.width / 2) * Math.cos(a),
        y: b.y + b.height / 2 + (b.height / 2) * Math.sin(a)
      }
    }),
    { closed: true }
  )

const rectOutline = (b: Scene.Box): Scene.Outline =>
  Scene.polyline([
    { x: b.x, y: b.y },
    { x: b.x + b.width, y: b.y },
    { x: b.x + b.width, y: b.y + b.height },
    { x: b.x, y: b.y + b.height }
  ], { closed: true })

type Leaf = Exclude<Node, { readonly _tag: "Label" | "All" | "Seq" | "Stagger" | "At" | "Steps" }>

/** The clips, told apart by tag (`All` and `Seq` share a node: `Match.when` on the tag takes each). */
const { $is: isNode } = /*#__PURE__*/ Data.taggedEnum<Node>()
const isAtNode = /*#__PURE__*/ isNode("At")
const isOverlay = /*#__PURE__*/ isNode("Overlay")
/** A reveal's or a hide's node: which of the two (they share a node). */
const isReveal = /*#__PURE__*/ Predicate.isTagged("Reveal")

const isShowStep = /*#__PURE__*/ isStep("Show")
const isAnimateStep = /*#__PURE__*/ isStep("Animate")
const isOverlayStep = /*#__PURE__*/ isStep("Overlay")
const isAtStart = /*#__PURE__*/ isStart("At")
const { $match: matchAnchor } = /*#__PURE__*/ Data.taggedEnum<Anchor>()

const VISIBILITY: ReadonlyArray<Channel> = ["visibility"]
const POSITION: ReadonlyArray<Channel> = ["position"]

/** What a leaf writes, when it writes what a timeline checks for overlaps. */
const writesOf: (node: Leaf) => Writes | undefined = /*#__PURE__*/ Match.type<Leaf>().pipe(
  /*#__PURE__*/ Match.tag(
    "Reveal",
    "Hide",
    (): Writes => ({ channels: VISIBILITY, composite: "replace", overwrite: "none" })
  ),
  /*#__PURE__*/ Match.tag("Animate", (node): Writes => ({
    channels: channelsOf(node.keyframes),
    composite: node.composite ?? "replace",
    overwrite: node.overwrite ?? "none"
  })),
  /*#__PURE__*/ Match.tag("Along", (): Writes => ({ channels: POSITION, composite: "replace", overwrite: "none" })),
  /*#__PURE__*/ Match.orElse(() => undefined)
)

/** What a leaf acts on, named on the scene showing when it is placed. */
const targetOf: (node: Leaf) => Target | undefined = /*#__PURE__*/ Match.type<Leaf>().pipe(
  /*#__PURE__*/ Match.tag("Show", "Hold", "Overlay", () => undefined),
  /*#__PURE__*/ Match.tag("Camera", (node) => {
    const focus = node.follow ?? node.focus
    return node.reset === true || focus === "all" || isBox(focus) ? undefined : focus
  }),
  /*#__PURE__*/ Match.orElse((node) => node.target)
)

/** A flash's span of its outline at `t` of `d` ms, its head `width` of the outline ahead of its tail. */
const flashed = (t: number, d: number, width: number): readonly [from: number, to: number] => {
  const head = (d > 0 ? t / d : 1) * (1 + width)
  return [clamp01(head - width), clamp01(head)]
}

/** A frame's span of its outline at `t` of `d` ms: drawn on over the first half, taken off over the second. */
const circled = (t: number, d: number): readonly [from: number, to: number] => {
  const x = d > 0 ? t / d : 1
  return x < 0.5 ? [0, clamp01(2 * x)] : [clamp01(2 * x - 1), 1]
}

type Of<T extends Leaf["_tag"]> = Extract<Leaf, { readonly _tag: T }>

const showStep = (node: Of<"Show">): Motion.Step => {
  const d = node.duration === undefined ? undefined : ms(node.duration)
  const transition = d === undefined ? node.transition : { ...node.transition, duration: d }
  return {
    _tag: "Show",
    scene: node.scene,
    ...(transition === undefined ? {} : { transition }),
    ...(node.preserveCamera === true ? { preserveCamera: true } : {})
  }
}

const entranceStep = (node: Of<"Reveal" | "Hide">, names: ReadonlyArray<string>): Motion.Step => {
  const d = ms(node.duration)
  const s = node.stagger
  const stagger = s === undefined ? undefined : Predicate.isNumber(s) ? ms(s) : Math.max(0, s.lagRatio) * d
  const common = {
    targets: names,
    duration: d,
    ...(node.preset === undefined ? {} : { preset: node.preset }),
    ...(node.curve === undefined ? {} : { easing: node.curve }),
    ...(stagger === undefined ? {} : { stagger })
  }
  return isReveal(node) ? { _tag: "Reveal", ...common } : { _tag: "Hide", ...common }
}

const flashStep = (node: Of<"PassingFlash">, names: ReadonlyArray<string>, scene: Scene.Scene, id: string) => {
  const d = ms(node.duration)
  const width = clamp01(node.width ?? 0.2)
  const color = node.color ?? "accent"
  const outlines = Array.map(picked(scene, names), (m) => Scene.outline(m))
  return overlayStep(d, (t) => {
    const [from, to] = flashed(t, d, width)
    return to <= from
      ? []
      : Array.map(outlines, (o, i) => pathMark(copyId(id, `flash${i}`), Scene.trim(o, from, to), color, 3))
  })
}

const circleStep = (node: Of<"Circumscribe">, names: ReadonlyArray<string>, scene: Scene.Scene, id: string) => {
  const d = ms(node.duration)
  const color = node.color ?? "accent"
  const marks = picked(scene, names)
  const box = marks.length === 0 ? undefined : Scene.bounds(marks)
  const pad = node.padding ?? 8
  const o = box === undefined
    ? undefined
    : (node.shape === "ellipse" ? ellipseOutline : rectOutline)({
      x: box.x - pad,
      y: box.y - pad,
      width: box.width + 2 * pad,
      height: box.height + 2 * pad
    })
  return overlayStep(d, (t) => {
    if (o === undefined) return []
    const [from, to] = circled(t, d)
    return to <= from ? [] : [pathMark(copyId(id, "circle"), Scene.trim(o, from, to), color, 2)]
  })
}

/** Marks a clip draws over the scene, none for less motion. */
const overlayStep = (duration: number, at: (t: number) => ReadonlyArray<Scene.Mark>): Motion.Step => ({
  _tag: "Overlay",
  duration,
  at,
  reduced: () => []
})

const cameraStep = (node: Of<"Camera">, names: ReadonlyArray<string>, scene: Scene.Scene): Motion.Step => {
  const d = ms(node.duration)
  if (node.reset === true) {
    return {
      _tag: "Camera",
      frame: { x: 0, y: 0, width: scene.width, height: scene.height },
      duration: d,
      padding: 0,
      ...(node.curve === undefined ? {} : { easing: node.curve })
    }
  }
  const focus = node.follow ?? node.focus
  const frame = focus === undefined || focus === "all"
    ? "all"
    : isBox(focus)
    ? focus
    : names.length === 0
    ? "all"
    : names
  return {
    _tag: "Camera",
    frame,
    duration: d,
    ...(node.padding === undefined ? {} : { padding: node.padding }),
    ...(node.zoom === undefined ? {} : { minZoom: node.zoom, maxZoom: node.zoom }),
    ...(node.rotate === undefined ? {} : { rotate: node.rotate }),
    ...(node.curve === undefined ? {} : { easing: node.curve }),
    ...(node.follow === undefined ? {} : { follow: true }),
    ...(node.mode === undefined ? {} : { mode: node.mode }),
    ...(node.rho === undefined ? {} : { rho: node.rho })
  }
}

const alongStep = (node: Of<"Along">, names: ReadonlyArray<string>): Motion.Step => {
  const d = ms(node.duration)
  const leg = (mark: string): Motion.Step => ({
    _tag: "Along",
    mark,
    through: node.path,
    duration: d,
    ...(node.from === undefined ? {} : { from: node.from }),
    ...(node.to === undefined ? {} : { to: node.to })
  })
  return names.length === 1 && names[0] !== undefined
    ? leg(names[0])
    : { _tag: "Parallel", steps: Array.map(names, leg) }
}

/** How a leaf becomes its step, given its target's names, the scene showing and its own id. */
type Build = (names: ReadonlyArray<string>, scene: Scene.Scene, id: string) => Motion.Step

/** Each leaf's build: the one compile switch. */
const buildOf: (node: Leaf) => Build = /*#__PURE__*/ Match.type<Leaf>().pipe(
  /*#__PURE__*/ Match.tag("Show", (node): Build => () => showStep(node)),
  /*#__PURE__*/ Match.tag("Hold", (node): Build => () => ({ _tag: "Hold", duration: ms(node.duration) })),
  /*#__PURE__*/ Match.tag("Reveal", "Hide", (node): Build => (names) => entranceStep(node, names)),
  /*#__PURE__*/ Match.tag("Animate", (node): Build => (names) => ({
    _tag: "Animate",
    targets: names,
    keyframes: node.keyframes,
    duration: ms(node.duration),
    composite: node.composite ?? "replace",
    overwrite: node.overwrite ?? "none",
    ...(node.curve === undefined ? {} : { easing: node.curve })
  })),
  /*#__PURE__*/ Match.tag("Emphasis", (node): Build => (names) => ({
    _tag: "Emphasis",
    targets: names,
    preset: node.preset,
    duration: ms(node.duration),
    ...(node.amount === undefined ? {} : { amount: node.amount })
  })),
  // A highlight dims the rest by `HIGHLIGHT_DIM` at amount 1: this amount leaves the rest at `dimOpacity`.
  /*#__PURE__*/ Match.tag("Spotlight", (node): Build => (names) => ({
    _tag: "Emphasis",
    targets: names,
    preset: "highlight",
    duration: ms(node.duration),
    amount: (1 - clamp01(node.dimOpacity ?? 0.3)) / HIGHLIGHT_DIM
  })),
  /*#__PURE__*/ Match.tag("PassingFlash", (node): Build => (names, scene, id) => flashStep(node, names, scene, id)),
  /*#__PURE__*/ Match.tag("Circumscribe", (node): Build => (names, scene, id) => circleStep(node, names, scene, id)),
  /*#__PURE__*/ Match.tag("Camera", (node): Build => (names, scene) => cameraStep(node, names, scene)),
  /*#__PURE__*/ Match.tag("Along", (node): Build => (names) => alongStep(node, names)),
  /*#__PURE__*/ Match.tag("Overlay", (node): Build => () => ({
    _tag: "Overlay",
    duration: node.duration,
    at: node.at,
    ...(node.reduced === undefined ? {} : { reduced: node.reduced }),
    ...(node.scene === undefined ? {} : { scene: node.scene })
  })),
  Match.exhaustive
)

/** The step a leaf is, once its target's names, the scene showing and its own id are known. */
const stepOf = (node: Leaf, names: ReadonlyArray<string>, scene: Scene.Scene, id: string): Motion.Step =>
  buildOf(node)(names, scene, id)

const shift = (s: Motion.Step, by: number): Motion.Step => {
  const moved = s.start !== undefined && isAtStart(s.start)
    ? { ...s, start: { _tag: "At" as const, time: s.start.time + by } }
    : s
  return isGroup(moved) ? { ...moved, steps: Array.map(moved.steps, (c) => shift(c, by)) } : moved
}

/** Where a placed step sits: placed as the step engine places it, a show lasting no time when it is the first. */
const windowOf = (s: Motion.Step, ctx: Ctx): Window => {
  const starts = Array.map(ctx.shows, (x) => x.start)
  const placed = place([s], ctx.options.narration ?? [], (leaf, start) => {
    if (!isShowStep(leaf)) return stepLength(leaf)
    const later = Array.some(starts, (t) => t <= start)
    starts.push(start)
    return later ? durationOf(leaf.transition) : 0
  })
  for (const spot of placed.spots) {
    if (isShowStep(spot.step)) ctx.shows.push({ start: spot.start, scene: spot.step.scene })
  }
  return placed.windows[0] ?? { start: 0, end: 0 }
}

/** The scene showing at a time, as compiled so far. */
const showingAt = (ctx: Ctx, time: number): Scene.Scene => {
  let scene: Scene.Scene | undefined
  for (const s of ctx.shows) if (s.start <= time) scene = s.scene
  return scene ?? ctx.shows[0]?.scene ?? Scene.empty(0, 0)
}

/** When an anchor puts a clip of `self` ms, after `prev` and with the timeline ending at `end` so far. */
const resolve = (anchor: Anchor | undefined, prev: Placed, end: number, self: number, ctx: Ctx, at: string): number => {
  const finite = (x: number) => (globalThis.Number.isFinite(x) ? x : 0)
  if (anchor === undefined) return prev.tail
  return matchAnchor(anchor, {
    AfterPrevious: (a) => prev.tail + finite(a.offsetMs),
    WithPrevious: (a) => prev.start + finite(a.offsetMs),
    AtEnd: (a) => end + finite(a.offsetMs),
    Absolute: (a) => finite(a.atMs),
    Percent: (a) =>
      a.of === "previous"
        ? prev.start + ((prev.end - prev.start) * finite(a.percent)) / 100
        : prev.tail + (self * finite(a.percent)) / 100,
    AtLabel: (a) => {
      const t = ctx.labels.get(a.label)
      if (t !== undefined) return t + finite(a.offsetMs)
      ctx.problems.push(Problem.make("motion/unknown-label", at, `no label is named ${a.label}`))
      return end
    },
    Cue: (a) => {
      const said = cueAt(ctx.options.narration ?? [], a.word)
      if (Option.isSome(said)) return said.value + finite(a.offsetMs)
      ctx.problems.push(Problem.make("motion/unknown-cue", at, `the narration never says ${a.word}`))
      return prev.tail
    }
  })
}

/** A step placed at `start` as clip `id`: out, and its window kept. */
const emit = (step: Motion.Step, id: string, start: number, ctx: Ctx): Window => {
  const placed: Motion.Step = { ...step, start: { _tag: "At", time: start } }
  ctx.out.push(placed)
  const w = windowOf(placed, ctx)
  ctx.clips.push({ id, ...w })
  return w
}

/** A leaf placed at `start`: its target named on the scene showing then, its step out, what it writes kept. */
const compileLeaf = (node: Leaf, start: number, ctx: Ctx): Placed => {
  const id = `${ctx.count++}:${nameOf(node)}`
  const scene = showingAt(ctx, start)
  const names = namesOf(targetOf(node), scene)
  const built = stepOf(node, names, scene, id)
  const step = isAnimateStep(built)
    ? {
      ...built,
      composite: ctx.override.composite ?? built.composite,
      overwrite: ctx.override.overwrite ?? built.overwrite
    }
    : built
  const w = emit(step, id, start, ctx)
  if (isOverlay(node)) {
    if (node.dynamic === true) ctx.dynamic = true
    else if (node.dynamic !== false) ctx.asks.push(node.dynamic)
    if (node.manifest !== undefined) ctx.scenes.push(node.manifest)
  }
  const writes = writesOf(node)
  if (writes !== undefined) {
    const composite = ctx.override.composite ?? writes.composite
    const overwrite = ctx.override.overwrite ?? writes.overwrite
    for (const name of names) ctx.writes.push({ ...writes, composite, overwrite, id, name, ...w })
  }
  return { ...w, tail: w.end, label: false }
}

/** Clips placed together from `start`, each `delays` ms on (none: all at `start`): `All`'s, and `Stagger`'s. */
const together = (
  clips: ReadonlyArray<Node>,
  delays: ReadonlyArray<number>,
  start: number,
  ctx: Ctx,
  at: string
): Placed => {
  let end = start
  Array.forEach(clips, (c, i) => {
    end = Math.max(end, compileAt(c, start + (delays[i] ?? 0), ctx, `${at}/clips/${i}`).end)
  })
  return { start, end, tail: end, label: false }
}

/** Clips placed one after another from `start`, each at its own anchor where it has one: `Seq`'s. */
const inTurn = (clips: ReadonlyArray<Node>, start: number, ctx: Ctx, at: string): Placed => {
  let prev: Placed = { start, end: start, tail: start, label: false }
  let end = start
  Array.forEach(clips, (c, i) => {
    const here = `${at}/clips/${i}`
    const t = isAtNode(c) ? resolve(c.anchor, prev, end, lengthOf(c), ctx, here) : prev.tail
    const p = compileAt(c, t, ctx, here)
    end = Math.max(end, p.end)
    if (!p.label) prev = p
  })
  return { start, end, tail: prev.tail, label: false }
}

/** How a clip is placed, given where it starts, what is compiled so far and where it is in the source. */
type Place = (start: number, ctx: Ctx, at: string) => Placed

/** Each clip's place: a group's clips in theirs, a leaf as its step. */
const placeOf: (node: Node) => Place = /*#__PURE__*/ Match.type<Node>().pipe(
  /*#__PURE__*/ Match.tag("Steps", (node): Place => (start, ctx) => {
    const steps = Array.map(node.steps, (s) => shift(s, start))
    const w = emit({ _tag: "Sequence", steps }, `${ctx.count++}:${nameOf(node)}`, start, ctx)
    if (Array.some(node.steps, isOverlayStep)) ctx.dynamic = true
    return { ...w, tail: w.end, label: false }
  }),
  /*#__PURE__*/ Match.tag("Label", (node): Place => (start, ctx) => {
    ctx.labels.set(node.name, start)
    return { start, end: start, tail: start, label: true }
  }),
  /*#__PURE__*/ Match.tag("At", (node): Place => (start, ctx, at) => compileAt(node.clip, start, ctx, at)),
  /*#__PURE__*/ Match.when(
    { _tag: "All" },
    (node): Place => (start, ctx, at) => together(node.clips, [], start, ctx, at)
  ),
  /*#__PURE__*/ Match.tag(
    "Stagger",
    (node): Place => (start, ctx, at) => together(node.clips, delaysOf(node), start, ctx, at)
  ),
  /*#__PURE__*/ Match.when({ _tag: "Seq" }, (node): Place => (start, ctx, at) => inTurn(node.clips, start, ctx, at)),
  /*#__PURE__*/ Match.orElse((node): Place => (start, ctx) => compileLeaf(node, start, ctx))
)

/** A clip placed at `start`: its steps out, its id and window kept, and its window and tail. */
const compileAt = (node: Node, start: number, ctx: Ctx, at: string): Placed => placeOf(node)(start, ctx, at)

const overlaps = (writes: ReadonlyArray<Write>): ReadonlyArray<Problem.Problem> => {
  const out: Array<Problem.Problem> = []
  Array.forEach(writes, (b, j) => {
    if (b.composite !== "replace" || b.overwrite !== "none") return
    for (const a of writes.slice(0, j)) {
      const from = Math.max(a.start, b.start)
      const to = Math.min(a.end, b.end)
      if (a.id === b.id || a.name !== b.name || a.composite !== "replace" || to <= from) continue
      const shared = Array.filter(b.channels, (c) => a.channels.includes(c))
      if (shared.length === 0) continue
      out.push(Problem.make(
        "motion/overlap",
        `/clips/${b.id}`,
        `${b.id} and ${a.id} both replace the ${Array.join(shared, " and ")} of ${b.name} from ${from} to ${to} ms: ` +
          `give the later one overwrite "auto" or "all", or composite "add"`
      ))
    }
  })
  return out
}

/** A source compiled: each clip placed, its steps handed to the step engine with what compiling found. */
export const compile = (source: Source): Motion.Timeline => {
  const ctx: Ctx = {
    options: source.options,
    out: [],
    shows: [],
    labels: new Map(),
    problems: [],
    writes: [],
    clips: [],
    scenes: [],
    override: {},
    dynamic: false,
    asks: [],
    count: 0
  }
  let prev: Placed = { start: 0, end: 0, tail: 0, label: false }
  let end = 0
  Array.forEach(source.entries, (e, i) => {
    const node = nodeOf(e.clip)
    const at = `/clips/${i}`
    const start = resolve(isAtNode(node) ? node.anchor : e.position, prev, end, e.clip.durationMs, ctx, at)
    ctx.override = { composite: e.composite, overwrite: e.overwrite }
    const p = compileAt(node, start, ctx, at)
    end = Math.max(end, p.end)
    if (!p.label) prev = p
  })
  const meta: Meta = {
    labels: ctx.labels,
    problems: [...ctx.problems, ...overlaps(ctx.writes)],
    clips: ctx.clips,
    dynamic: ctx.dynamic || ctx.asks.length === 0 ? ctx.dynamic : () => Array.some(ctx.asks, (ask) => ask()),
    scenes: ctx.scenes,
    source
  }
  return timeline(ctx.out, source.options, source.fade, undefined, meta)
}

// ── Building on a timeline ──────────────────────────────────────────────────────────────────────────

/** A change to the timeline before it: a clip added, or options over its own. */
type Link =
  | { readonly _tag: "Add"; readonly prev: Motion.Timeline; readonly entry: Entry }
  | { readonly _tag: "Options"; readonly prev: Motion.Timeline; readonly options: Partial<Motion.TimelineOptions> }

const isAdd = /*#__PURE__*/ Data.taggedEnum<Link>().$is("Add")

const LINK: unique symbol = /*#__PURE__*/ Symbol.for("effect-diagram/Motion/link")

interface Linked extends Motion.Timeline {
  readonly [LINK]: Link
}

const isLinked = (tl: Motion.Timeline): tl is Linked => Predicate.hasProperty(tl, LINK)

/** The source of a timeline compiled as it is; one built from steps is its steps as one clip, at 0. */
const compiledSource = (tl: Motion.Timeline): Source => {
  const inside = insideOf(tl)
  return inside.meta.source ?? {
    entries: tl.steps.length === 0 ? [] : [{ clip: clipOf(tl), position: { _tag: "Absolute", atMs: 0 } }],
    options: inside.options,
    ...(inside.fade === undefined ? {} : { fade: inside.fade })
  }
}

/** The source a chain of changes ends at: walked back to a compiled timeline, then replayed in order, once. */
const replay = (last: Link): Source => {
  const links: Array<Link> = [last]
  let at = last.prev
  while (isLinked(at)) {
    links.push(at[LINK])
    at = at[LINK].prev
  }
  const root = compiledSource(at)
  const entries = [...root.entries]
  let options = root.options
  for (const link of Array.reverse(links)) {
    if (isAdd(link)) entries.push(link.entry)
    else options = { ...options, ...link.options }
  }
  return { ...root, entries, options }
}

/** The source a timeline was compiled from, or will be once it is read. */
export const sourceOf = (tl: Motion.Timeline): Source => (isLinked(tl) ? replay(tl[LINK]) : compiledSource(tl))

/** The timeline a change makes: compiled when it is first read. */
const linked = (link: Link): Motion.Timeline => lazily(() => placedOf(compile(replay(link))), { [LINK]: link })

/** A clip added to a timeline at its place. */
export const append = (prev: Motion.Timeline, entry: Entry): Motion.Timeline => linked({ _tag: "Add", prev, entry })

/** A timeline with options over its own (its viewport, its narration). */
export const withOptions = (prev: Motion.Timeline, options: Partial<Motion.TimelineOptions>): Motion.Timeline =>
  linked({ _tag: "Options", prev, options })

/** A source with options over its own. */
export const sourceWith = (source: Source, options: Partial<Motion.TimelineOptions>): Source => ({
  ...source,
  options: { ...source.options, ...options }
})

/** A timeline from its spec, compiled as the clip constructors compile: each clip spec the node it is. */
export const fromSpec = (spec: Spec): Motion.Timeline =>
  compile({
    entries: Array.map(spec.clips, (e) => ({ clip: make(specNode(e.clip)), position: e.position })),
    options: {
      ...(spec.viewport === undefined ? {} : { viewport: spec.viewport }),
      ...(spec.narration === undefined ? {} : { narration: spec.narration })
    }
  })
