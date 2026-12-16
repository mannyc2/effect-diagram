/**
 * Clips and the timelines they compile to (spec 03 §3.5). A clip is a piece of motion with no place yet: a step to be
 * placed, a group of clips (`all`, `seq`, `stagger`), a label, or a clip with a place of its own (`m.at`, `m.onCue`).
 * A timeline is its clips in the order they were added, each with a `Position`; compiling places each at a time,
 * resolves its targets on the scene showing then, and hands the placed steps to the step engine (`timeline.ts`),
 * so a timeline of clips draws exactly what the same steps draw.
 *
 * Every clip placed gets an id of its own, `<n>:<name>`, numbered in the order clips are placed: two identical clips
 * at one time are two clips. Two `replace` clips writing one channel of one target over overlapping times are a
 * problem the timeline reports (`motion/overlap`) unless the later one says how it overwrites.
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import { type Anchor, type Impl, implOf, namesOf, type Spec, stepsClip, type Writes } from "./clipCore.ts"
import type * as Motion from "./motionTypes.ts"
import { place } from "./place.ts"
import { insideOf, lengthOf, type Meta, placedOf, timeline } from "./timeline.ts"
import { durationOf } from "./tween.ts"

export * from "./clipCore.ts"
export * from "./clipSignal.ts"
export * from "./clipSteps.ts"

// ── Compiling ───────────────────────────────────────────────────────────────────

interface Placed {
  readonly start: number
  readonly end: number
  /** Where what follows it starts: a group's last clip's end. */
  readonly tail: number
  readonly label: boolean
}

interface Write extends Writes {
  readonly id: string
  readonly name: string
  readonly start: number
  readonly end: number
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

const shift = (s: Motion.Step, by: number): Motion.Step => {
  const moved = s.start?._tag === "At" ? { ...s, start: { _tag: "At" as const, time: s.start.time + by } } : s
  return moved._tag === "Parallel" || moved._tag === "Sequence"
    ? { ...moved, steps: Array.map(moved.steps, (c) => shift(c, by)) }
    : moved
}

/** Where a placed step sits: placed as the step engine places it, a show lasting no time when it is the first. */
const windowOf = (s: Motion.Step, ctx: Ctx): { readonly start: number; readonly end: number } => {
  const starts = Array.map(ctx.shows, (x) => x.start)
  const placed = place([s], ctx.options.narration ?? [], (leaf, start) =>
    leaf._tag === "Show"
      ? Array.some(starts, (t) => t <= start) ? durationOf(leaf.transition) : 0
      : lengthOf(leaf))
  for (const spot of placed.spots) {
    if (spot.step._tag === "Show") ctx.shows.push({ start: spot.start, scene: spot.step.scene })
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
  switch (anchor._tag) {
    case "AfterPrevious":
      return prev.tail + finite(anchor.offsetMs)
    case "WithPrevious":
      return prev.start + finite(anchor.offsetMs)
    case "AtEnd":
      return end + finite(anchor.offsetMs)
    case "Absolute":
      return finite(anchor.atMs)
    case "Percent":
      return anchor.of === "previous"
        ? prev.start + ((prev.end - prev.start) * finite(anchor.percent)) / 100
        : prev.tail + (self * finite(anchor.percent)) / 100
    case "AtLabel": {
      const t = ctx.labels.get(anchor.label)
      if (t !== undefined) return t + finite(anchor.offsetMs)
      ctx.problems.push(Problem.make("motion/unknown-label", at, `no label is named ${anchor.label}`))
      return end
    }
    case "Cue": {
      const said = Array.findFirst(ctx.options.narration ?? [], (w) => w.word === anchor.word)
      if (said._tag === "Some") return said.value.time + finite(anchor.offsetMs)
      ctx.problems.push(Problem.make("motion/unknown-cue", at, `the narration never says ${anchor.word}`))
      return prev.tail
    }
  }
}

/** A clip placed at `start`: its steps out, its id and window kept, and its window and tail. */
const compileAt = (clip: Impl, start: number, ctx: Ctx, at: string): Placed => {
  const body = clip.body
  switch (body._tag) {
    case "Step": {
      const id = `${ctx.count++}:${clip.id}`
      const scene = showingAt(ctx, start)
      const names = namesOf(body.target, scene)
      const built = body.build(names, scene, id)
      const s = built._tag === "Animate"
        ? {
          ...built,
          composite: ctx.override.composite ?? built.composite,
          overwrite: ctx.override.overwrite ?? built.overwrite
        }
        : built
      const placed: Motion.Step = { ...s, start: { _tag: "At", time: start } }
      ctx.out.push(placed)
      const w = windowOf(placed, ctx)
      ctx.clips.push({ id, ...w })
      if (body.dynamic === true) ctx.dynamic = true
      else if (body.dynamic !== false) ctx.asks.push(body.dynamic)
      if (body.scene !== undefined) ctx.scenes.push(body.scene)
      if (body.writes !== undefined) {
        const writes = {
          ...body.writes,
          composite: ctx.override.composite ?? body.writes.composite,
          overwrite: ctx.override.overwrite ?? body.writes.overwrite
        }
        for (const name of names) ctx.writes.push({ ...writes, id, name, ...w })
      }
      return { ...w, tail: w.end, label: false }
    }
    case "Steps": {
      const id = `${ctx.count++}:${clip.id}`
      const placed: Motion.Step = {
        _tag: "Sequence",
        steps: Array.map(body.steps, (s) => shift(s, start)),
        start: { _tag: "At", time: start }
      }
      ctx.out.push(placed)
      const w = windowOf(placed, ctx)
      ctx.clips.push({ id, ...w })
      if (Array.some(body.steps, (s) => s._tag === "Overlay")) ctx.dynamic = true
      return { ...w, tail: w.end, label: false }
    }
    case "Label":
      ctx.labels.set(body.name, start)
      return { start, end: start, tail: start, label: true }
    case "At":
      return compileAt(body.clip, start, ctx, at)
    case "All":
    case "Stagger": {
      let end = start
      Array.forEach(body.clips, (c, i) => {
        const delay = body._tag === "Stagger" ? body.delays[i] ?? 0 : 0
        end = Math.max(end, compileAt(c, start + delay, ctx, `${at}/clips/${i}`).end)
      })
      return { start, end, tail: end, label: false }
    }
    case "Seq": {
      let prev: Placed = { start, end: start, tail: start, label: false }
      let end = start
      Array.forEach(body.clips, (c, i) => {
        const here = `${at}/clips/${i}`
        const t = c.body._tag === "At" ? resolve(c.body.anchor, prev, end, c.durationMs, ctx, here) : prev.tail
        const p = compileAt(c, t, ctx, here)
        end = Math.max(end, p.end)
        if (!p.label) prev = p
      })
      return { start, end, tail: prev.tail, label: false }
    }
  }
}

const overlaps = (writes: ReadonlyArray<Write>): ReadonlyArray<Problem.Problem> => {
  const out: Array<Problem.Problem> = []
  Array.forEach(writes, (b, j) => {
    if (b.composite !== "replace" || b.overwrite !== "none") return
    for (const a of writes.slice(0, j)) {
      const [from, to] = [Math.max(a.start, b.start), Math.min(a.end, b.end)]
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

/** A spec compiled: each clip placed, its steps handed to the step engine with what compiling found. */
export const compile = (spec: Spec): Motion.Timeline => {
  const ctx: Ctx = {
    options: spec.options,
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
  Array.forEach(spec.entries, (e, i) => {
    const clip = implOf(e.clip)
    const at = `/clips/${i}`
    const anchor = clip.body._tag === "At" ? clip.body.anchor : e.position
    const start = resolve(anchor, prev, end, clip.durationMs, ctx, at)
    ctx.override = { composite: e.composite, overwrite: e.overwrite }
    const p = compileAt(clip, start, ctx, at)
    end = Math.max(end, p.end)
    if (!p.label) prev = p
  })
  const meta: Meta = {
    labels: ctx.labels,
    problems: [...ctx.problems, ...overlaps(ctx.writes)],
    clips: ctx.clips,
    dynamic: ctx.dynamic || ctx.asks.length === 0 ? ctx.dynamic : () => Array.some(ctx.asks, (ask) => ask()),
    scenes: ctx.scenes,
    spec
  }
  return timeline(ctx.out, spec.options, spec.fade, undefined, meta)
}

/** The spec a timeline was compiled from; one built from steps is its steps as one clip, at 0. */
export const specOf = (tl: Motion.Timeline): Spec => {
  const inside = insideOf(tl)
  const spec = inside.meta.spec
  return spec ?? {
    entries: tl.steps.length === 0 ? [] : [{ clip: stepsClip(tl), position: { _tag: "Absolute", atMs: 0 } }],
    options: inside.options
  }
}

/** The clips' ids and windows of a timeline, as compiled; for one built from steps, each top-level step's. */
export const clipsOf = (
  tl: Motion.Timeline
): ReadonlyArray<{ readonly id: string; readonly start: number; readonly end: number }> => {
  const placed = placedOf(tl)
  const inside = insideOf(placed)
  return inside.meta.clips ?? Array.map(placed.windows, (w, i) => ({ id: `${i}:${tl.steps[i]?._tag ?? "step"}`, ...w }))
}

/** Viewport and narration, as specs carry them. */
export const withOptions = (spec: Spec, options: Partial<Motion.TimelineOptions>): Spec => ({
  ...spec,
  options: { ...spec.options, ...options }
})
