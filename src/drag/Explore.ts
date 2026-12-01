/**
 * Every drag of a page, walked with no browser, as dragology's fuzzer walks a draggable. From the first state it
 * draws the picture, finds each mark a reader can press that has a drag, and plans drags of it: to the middle of
 * every mark, to each place the drag's own states put the grab, and short and long nudges each way, from the
 * mark's middle and from a point off it, so a drag that turns or grows a part does something. Each drag presses,
 * moves in a few steps through Drag.move, as a page's update does, chains where the drag says to, blends each
 * change of branch, and releases. Every state a release drops joins the walk, so the walk reaches states only a
 * run of drags reaches.
 *
 * It finds three kinds of trouble, each with the drag that found it: a step, a preview or a blend that throws; a
 * release that drops a state the page's check fails; and a press that moves the part held, which the plan rules
 * out, since the state as it stands is always a candidate.
 *
 * @since 0.1.0
 */
import { Result } from "effect"
import * as Mark from "../model/Mark.ts"
import type { Picture, Point } from "../model/Mark.ts"
import * as PictureOps from "../picture/Picture.ts"
import * as Drag from "./Drag.ts"
import { messageOf } from "../internal/Thrown.ts"

/**
 * A page to walk: its first state, its draw, its drags, and the check every state it keeps must pass.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Subject<S> = Readonly<{
  initial: S
  draw: (state: S) => Picture
  drag: (state: S, part: string) => Drag.Spec<S> | undefined
  check?: ((state: S) => boolean) | undefined
  place?: Drag.Context<S>["place"]
  /** Tells two states apart; JSON with numbers to three figures when left out. */
  key?: ((state: S) => string) | undefined
}>

/**
 * How far a walk goes: the most states, drags and troubles, the steps and moves of each drag, where a part is held,
 * and where the shuffles start.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Options = Readonly<{
  /** The most states to plan drags from. 50 by default. */
  states?: number | undefined
  /** The most drags in all. 2,000 by default. */
  actions?: number | undefined
  /** Drags from each state on each pass over the states. 4 by default. */
  perPass?: number | undefined
  /** Steps from the press to the release. 3 by default. */
  steps?: number | undefined
  /** Moves from the press tried on each part, besides every mark's middle. Nudges of 30 and 100 each way by default. */
  offsets?: ReadonlyArray<Point> | undefined
  /** Where a part is held, as fractions of its box. Its middle and three quarters across and down by default. */
  grabs?: ReadonlyArray<Point> | undefined
  /** The most places a drag's own states put the grab that it tries. 10 by default. */
  places?: number | undefined
  /** The most drags of one part from one state. 40 by default. */
  perPart?: number | undefined
  /** The most troubles before it stops. 10 by default. */
  errors?: number | undefined
  /** Where the shuffles start. 1 by default. */
  seed?: number | undefined
}>

/**
 * One drag: the part, where it was held, and where the pointer went.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Action = Readonly<{ part: string; anchor: Point; from: Point; to: Point; toward: string }>

/**
 * Something wrong a walk found: a draw or a drag that threw, a release that drops a state the check fails, or a
 * press that moves the part held, with the state, the drag and how many drops deep it was.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Trouble = Readonly<{
  kind: "threw" | "fails check" | "moves at the press"
  state: unknown
  depth: number
  action: Action | undefined
  message: string
}>

/**
 * What a walk did and found: the states it reached and drew, the drags, steps, drops, chains and blends it ran, how
 * deep it went, its troubles, and why it stopped.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Report = Readonly<{
  /** States drawn and planned from. */
  states: number
  /** States found, planned or not. */
  found: number
  /** Drags run. */
  actions: number
  /** Steps run, each a Drag.move. */
  steps: number
  /** Releases checked. */
  drops: number
  /** Moves that started the drag again from the state reached. */
  chains: number
  /** Changes of branch blended. */
  blends: number
  depth: number
  troubles: ReadonlyArray<Trouble>
  /** Why it stopped: every drag tried, or a limit. */
  stop: "exhaustive" | "states" | "actions" | "errors"
}>

const significant = (value: number): number =>
  !Number.isFinite(value) || Number.isInteger(value) ? value : Math.abs(value) < 1e-6 ? 0 : Number(value.toPrecision(3))

/**
 * A state as JSON, with every number not whole to three figures, so drags that land a hair apart are one state.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const keyOf = (state: unknown): string => JSON.stringify(state, (_key, value: unknown) => (typeof value === "number" ? significant(value) : value))

/** Mulberry32: a small seeded generator, so a walk runs the same each time. */
const random = (seed: number): (() => number) => {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const OFFSETS: ReadonlyArray<Point> = [
  { x: 30, y: 0 },
  { x: -30, y: 0 },
  { x: 0, y: 30 },
  { x: 0, y: -30 },
  { x: 100, y: 0 },
  { x: -100, y: 0 },
  { x: 0, y: 100 },
  { x: 0, y: -100 }
]

const GRABS: ReadonlyArray<Point> = [{ x: 0.5, y: 0.5 }, { x: 0.75, y: 0.75 }]


type Planned = Readonly<{ part: string; anchor: Point; from: Point; to: Point | (() => Point | undefined); toward: string }>

type Visited<S> = { state: S; depth: number; pending: Array<Planned> }

type WalkConfig<S> = Readonly<{
  subject: Subject<S>
  steps: number
  offsets: ReadonlyArray<Point>
  grabs: ReadonlyArray<Point>
  places: number
  perPart: number
  shuffle: <X>(items: ReadonlyArray<X>) => Array<X>
  contextOf: (state: S, part: string, anchor: Point) => Drag.Context<S>
  reportTrouble: (trouble: Trouble) => void
}>

const planState = <S>(config: WalkConfig<S>, state: S, depth: number): Visited<S> | undefined => {
  const drawn = Result.try(() => config.subject.draw(state))
  if (Result.isFailure(drawn)) {
    config.reportTrouble({ kind: "threw", state, depth, action: undefined, message: `drawing: ${messageOf(drawn.failure)}` })
    return undefined
  }
  const picture = drawn.success
  // Every mark's middle, once per place.
  const middles: Array<{ point: Point; toward: string }> = []
  const placed = new Set<string>()
  for (const mark of picture.marks) {
    const point = Mark.middle(mark)
    const at = `${Math.round(point.x)},${Math.round(point.y)}`
    if (placed.has(at)) continue
    placed.add(at)
    middles.push({ point, toward: `the middle of ${mark.id}` })
  }
  const groups: Array<Array<Planned>> = []
  for (const mark of picture.marks) {
    if (mark.press !== true) continue
    const specResult = Result.try(() => config.subject.drag(state, mark.id))
    if (Result.isFailure(specResult)) {
      config.reportTrouble({ kind: "threw", state, depth, action: undefined, message: `making ${mark.id}'s drag: ${messageOf(specResult.failure)}` })
      continue
    }
    const made = specResult.success
    if (made === undefined) continue
    const main = config.grabs[0] ?? { x: 0.5, y: 0.5 }
    const from = Drag.grabIn(mark, main)
    let found: ReadonlyArray<Point> | undefined
    // The places the drag's own states put the grab, found when the first drag to one runs.
    const placesOf = (): ReadonlyArray<Point> => {
      if (found !== undefined) return found
      found = Result.getOrElse(
        Result.try(() => {
          const held = Drag.press(made, config.contextOf(state, mark.id, main))
          const first = Drag.step(made, held.context, held.memory, from)
          const points = Drag.targets(first.memory).map((target) => target.point).filter((point) => Math.hypot(point.x - from.x, point.y - from.y) > 1)
          const unique = new Map(points.map((point) => [`${Math.round(point.x)},${Math.round(point.y)}`, point]))
          return config.shuffle([...unique.values()])
        }),
        () => []
      )
      return found
    }
    const candidates: Array<Planned> = [
      ...middles.map(({ point, toward }) => ({ part: mark.id, anchor: main, from, to: point, toward })),
      ...Array.from({ length: config.places }, (_, slot): Planned => ({
        part: mark.id,
        anchor: main,
        from,
        to: () => placesOf()[slot],
        toward: `place ${slot} of the drag's states`
      })),
      ...config.grabs.flatMap((anchor) => {
        const start = Drag.grabIn(mark, anchor)
        return config.offsets.map((offset): Planned => ({
          part: mark.id,
          anchor,
          from: start,
          to: { x: start.x + offset.x, y: start.y + offset.y },
          toward: `${offset.x}, ${offset.y} from the press`
        }))
      })
    ]
    groups.push(config.shuffle(candidates).slice(0, config.perPart))
  }
  // One drag of each part in turn, so a state's first drags touch different parts.
  const order = config.shuffle(groups)
  const pending: Array<Planned> = []
  const longest = Math.max(0, ...groups.map((group) => group.length))
  for (let index = 0; index < longest; index++) {
    for (const group of order) {
      const planned = group[index]
      if (planned !== undefined) pending.push(planned)
    }
  }
  return { state, depth, pending }
}

const runAction = <S>(config: WalkConfig<S>, state: S, depth: number, planned: Planned, to: Point): Readonly<{ steps: number; drops: number; chains: number; blends: number; dropped: S | undefined }> => {
  const action: Action = { part: planned.part, anchor: planned.anchor, from: planned.from, to, toward: planned.toward }
  const spec = config.subject.drag(state, planned.part)
  if (spec === undefined) return { steps: 0, drops: 0, chains: 0, blends: 0, dropped: undefined }
  const context = config.contextOf(state, planned.part, planned.anchor)
  let held = Drag.press(spec, context)
  const pressed = Drag.step(held.spec, held.context, held.memory, planned.from)
  let stepCount = 1
  let chains = 0
  let blends = 0
  if (pressed.grab !== undefined && Math.hypot(pressed.grab.x - planned.from.x, pressed.grab.y - planned.from.y) > 0.5) {
    config.reportTrouble({
      kind: "moves at the press",
      state,
      depth,
      action,
      message: `the press puts ${planned.part} at ${pressed.grab.x.toFixed(1)}, ${pressed.grab.y.toFixed(1)}, not under the pointer at ${planned.from.x.toFixed(1)}, ${planned.from.y.toFixed(1)}`
    })
  }
  let last = pressed
  let shown = pressed.preview()
  for (let index = 1; index <= config.steps; index++) {
    const t = index / config.steps
    const pointer = { x: planned.from.x + (to.x - planned.from.x) * t, y: planned.from.y + (to.y - planned.from.y) * t }
    const moved = Drag.move(held, pointer)
    stepCount++
    held = moved.held
    if (moved.chained) chains++
    const preview = moved.step.preview()
    if (moved.chained || moved.step.path !== last.path) {
      PictureOps.lerp(shown, preview, 0.5)
      blends++
    }
    shown = preview
    last = moved.step
  }
  const dropped = last.drop
  PictureOps.lerp(shown, config.subject.draw(dropped), 0.5)
  if (config.subject.check !== undefined && !config.subject.check(dropped)) {
    config.reportTrouble({ kind: "fails check", state, depth, action, message: `releasing ${planned.part} drops a state the check fails` })
    return { steps: stepCount, drops: 1, chains, blends, dropped: undefined }
  }
  return { steps: stepCount, drops: 1, chains, blends, dropped }
}

/**
 * Walk every drag of a page from its first state, as far as the limits let it.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const walk = <S>(subject: Subject<S>, options: Options = {}): Report => {
  const maxStates = options.states ?? 50
  const maxActions = options.actions ?? 2000
  const perPass = options.perPass ?? 4
  const maxErrors = options.errors ?? 10
  const next = random(options.seed ?? 1)
  const key = subject.key ?? keyOf
  const shuffle = <X>(items: ReadonlyArray<X>): Array<X> =>
    items.map((item) => [next(), item] as const).sort((a, b) => a[0] - b[0]).map(([, item]) => item)

  const troubles: Array<Trouble> = []
  let actions = 0
  let stepCount = 0
  let drops = 0
  let chains = 0
  let blends = 0
  let depthSeen = 0
  let stop: Report["stop"] | undefined

  const frontier: Array<{ state: S; depth: number }> = [{ state: subject.initial, depth: 0 }]
  const seen = new Set<string>([key(subject.initial)])
  const visited: Array<Visited<S>> = []

  const config: WalkConfig<S> = {
    subject,
    steps: Math.max(1, options.steps ?? 3),
    offsets: options.offsets ?? OFFSETS,
    grabs: options.grabs ?? GRABS,
    places: options.places ?? 10,
    perPart: options.perPart ?? 40,
    shuffle,
    contextOf: (state, part, anchor) => ({
      draw: subject.draw,
      part,
      anchor,
      start: state,
      check: subject.check,
      place: subject.place,
      drag: subject.drag
    }),
    reportTrouble: (trouble) => troubles.push(trouble)
  }

  const visitFrontier = (): void => {
    while (visited.length < maxStates) {
      const nextItem = frontier.shift()
      if (nextItem === undefined) return
      depthSeen = Math.max(depthSeen, nextItem.depth)
      const planned = planState(config, nextItem.state, nextItem.depth)
      if (planned !== undefined) visited.push(planned)
    }
  }

  const enqueue = (state: S, depth: number): void => {
    const k = key(state)
    if (seen.has(k)) return
    seen.add(k)
    frontier.push({ state, depth })
  }

  const outOfBudget = (): boolean => {
    if (stop !== undefined) return true
    if (troubles.length >= maxErrors) stop = "errors"
    else if (actions >= maxActions) stop = "actions"
    return stop !== undefined
  }

  visitFrontier()
  passes: while (visited.some((node) => node.pending.length > 0)) {
    // Each state planned while the pass runs is visited in it too, as the list grows under the loop.
    for (const node of visited) {
      for (let k = 0; k < perPass; k++) {
        const [planned] = node.pending
        if (planned === undefined) break
        if (outOfBudget()) break passes
        node.pending.shift()
        const resolved = Result.try(() => (typeof planned.to === "function" ? planned.to() : planned.to))
        if (Result.isFailure(resolved)) {
          troubles.push({ kind: "threw", state: node.state, depth: node.depth, action: undefined, message: messageOf(resolved.failure) })
          continue
        }
        const to = resolved.success
        if (to === undefined) continue
        actions++
        const outcome = Result.try(() => runAction(config, node.state, node.depth, planned, to))
        if (Result.isFailure(outcome)) {
          troubles.push({
            kind: "threw",
            state: node.state,
            depth: node.depth,
            action: { part: planned.part, anchor: planned.anchor, from: planned.from, to, toward: planned.toward },
            message: messageOf(outcome.failure)
          })
          continue
        }
        stepCount += outcome.success.steps
        drops += outcome.success.drops
        chains += outcome.success.chains
        blends += outcome.success.blends
        if (outcome.success.dropped !== undefined) enqueue(outcome.success.dropped, node.depth + 1)
      }
      visitFrontier()
    }
  }
  if (stop === undefined && frontier.length > 0) stop = "states"
  return {
    states: visited.length,
    found: seen.size,
    actions,
    steps: stepCount,
    drops,
    chains,
    blends,
    depth: depthSeen,
    troubles,
    stop: stop ?? "exhaustive"
  }
}

/**
 * A trouble in a line: how deep, the drag, and what went wrong.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const describe = (trouble: Trouble): string => {
  const action = trouble.action
  const what = action === undefined
    ? "planning"
    : `dragging ${action.part} from ${action.from.x.toFixed(0)}, ${action.from.y.toFixed(0)} to ${action.toward}`
  return `[depth ${trouble.depth}] ${what}: ${trouble.kind}: ${trouble.message}`
}
