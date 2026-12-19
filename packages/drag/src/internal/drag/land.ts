/**
 * Renders landing. Which state the engine draws next (the shown one, a vary's newest solution, a blend's members and
 * its join, then the nearest the pointer by a spatial index over the press's targets) and the model it draws; each
 * landed render's target, admitted at the pointer's pace; a `vary`'s probes and solutions; a switch's new start, which
 * is never a state whose render draws no held part (`goingOnFrom` refuses one: there would be nothing to hold). Plain.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Equal from "effect/Equal"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import type { Choice, Spec } from "./dragTypes.ts"
import { adopt } from "./glide.ts"
import { zoneGap } from "./hull.ts"
import { activeLeaf, checked, decide } from "./match.ts"
import {
  type Active,
  type BlendMemory,
  grabIn,
  heldAt,
  hyp,
  isBad,
  isDrawn,
  type Leaf,
  leafScene,
  type LeafTarget,
  mainMark,
  type Memory,
  partAfter,
  reading,
  type VaryMemory,
  zoneOf
} from "./memory.ts"
import { type Keys, make, nodeOf, type Params, resolve } from "./nodes.ts"
import { press } from "./press.ts"
import { predict, sameNumbers } from "./solve.ts"
import {
  isBlend,
  isBlended,
  isChecked,
  isDrawnStatus,
  isLeaf,
  isPending,
  isPointTarget,
  isRefused,
  isVary,
  isZoneTarget
} from "./tags.ts"

type Point = Scene.Point
type ZoneTarget = Extract<LeafTarget, { readonly _tag: "Zone" }>

/** A render to run: a leaf's state, a vary's numbers, a blend by its join. */
export type Job<M, A> =
  | { readonly _tag: "Leaf"; readonly leaf: Leaf<M, A> }
  | { readonly _tag: "Vary"; readonly vary: VaryMemory<A>; readonly params: Params }
  | { readonly _tag: "Blend"; readonly blend: BlendMemory<A>; readonly choice: Choice<A> }

/** `Job` over its model and action, for its matchers. */
interface JobDef extends Data.TaggedEnum.WithGenerics<2> {
  readonly taggedEnum: Job<this["A"], this["B"]>
}

/** A render job, matched over every kind (its guards, a kind each, are `tags.ts`'s). */
export const { $match: matchJob } = /*#__PURE__*/ Data.taggedEnum<JobDef>()

/** How far a leaf is from the grabbed point where held (`heldAt`), by what the match uses now: a keep evicts by it. */
export const distance = <M, A>(m: Memory<M, A>, leaf: Leaf<M, A>): number => {
  const g = leaf.geom
  const at = heldAt(m)
  if (isPointTarget(g)) return g.eff !== undefined ? hyp(g.eff, at) : 1e9
  const gap = g.eff !== undefined ? zoneGap(g.eff, at) : 1e9
  return g.reach !== undefined ? Math.min(gap, hyp(g.reach, at)) : gap
}

const undrawn = <M, A>(leaf: Leaf<M, A>): boolean => !isDrawn(leaf) && !isBad(leaf)

/**
 * The model a leaf's render draws, checked first (again, once its model was let go); undefined where it fails, or
 * where the check found it the start's own state, which is drawn already.
 */
export const nextModel = <M, A>(m: Memory<M, A>, leaf: Leaf<M, A>): M | undefined => {
  const st = leaf.status
  if (isRefused(st)) return undefined
  if (isChecked(st)) return st.next
  if (isDrawnStatus(st)) {
    if (st.next !== undefined) return st.next
    if (leaf.same) return m.model
    const r = m.check(m.model, leaf.choice.action)
    leaf.status = r === undefined ? { _tag: "Bad" } : { _tag: "Drawn", scene: st.scene, next: r.next }
    return r?.next
  }
  if (isPending(st)) return checked(m, leaf) && isChecked(leaf.status) ? leaf.status.next : undefined
  return st satisfies never
}

/** Whether a job is the one running: the same leaf, the same vary at the same numbers, the same blend. */
const sameJob = <M, A>(a: Job<M, A>, b: Job<M, A> | undefined): boolean => {
  if (b === undefined) return false
  if (isLeaf(a)) return isLeaf(b) && a.leaf === b.leaf
  if (isVary(a)) return isVary(b) && a.vary === b.vary && a.params === b.params
  if (isBlend(a)) return isBlend(b) && a.blend === b.blend && a.choice === b.choice
  return a satisfies never
}

const open = <M, A>(leaf: Leaf<M, A>, running: Job<M, A> | undefined): boolean =>
  undrawn(leaf) && !(running !== undefined && isLeaf(running) && running.leaf === leaf)

/**
 * The nearest leaf undrawn and not running to the grabbed point where held, by the press's spatial index over the
 * targets known then; past those, the leaves with no target known, in the spec's order.
 */
const nearest = <M, A>(m: Memory<M, A>, running: Job<M, A> | undefined): Leaf<M, A> | undefined => {
  const keep = (key: string) => {
    const leaf = m.leaves.get(key)
    return leaf !== undefined && open(leaf, running)
  }
  const [key] = Scene.index(m.targets).kNearest(heldAt(m), 1, keep)
  const indexed = key === undefined ? undefined : m.leaves.get(key)
  return indexed ?? Option.getOrUndefined(Array.findFirst(m.list, (l) => open(l, running)))
}

/** A job of the shown state's, a vary's newest numbers, a blend's members and then its join, in that order. */
const urgent = <M, A>(m: Memory<M, A>, running: Job<M, A> | undefined): Job<M, A> | undefined => {
  // The shown state's render, also where its scene was let go past `keep`.
  const shown = activeLeaf(m.shown.active)
  const runs = running !== undefined && isLeaf(running) && running.leaf === shown
  if (shown !== undefined && !isBad(shown) && leafScene(shown) === undefined && !runs) {
    return { _tag: "Leaf", leaf: shown }
  }
  for (const vary of m.varies.values()) {
    const job: Job<M, A> | undefined = vary.wanted === undefined
      ? undefined
      : { _tag: "Vary", vary, params: vary.wanted }
    if (job !== undefined && !sameJob(job, running)) return job
  }
  const member = Array.findFirst(m.list, (l) => l.blended && open(l, running))
  if (Option.isSome(member)) return { _tag: "Leaf", leaf: member.value }
  for (const blend of m.blends.values()) {
    const job: Job<M, A> | undefined = blend.wanted === undefined
      ? undefined
      : { _tag: "Blend", blend, choice: blend.wanted }
    if (job !== undefined && !sameJob(job, running)) return job
  }
  return undefined
}

/**
 * The next render, other than the one running. Checks each leaf it considers first: one the target refuses is out,
 * and one that is the start's own state is drawn already, as the start.
 */
export const next = <M, A>(m: Memory<M, A>, running: Job<M, A> | undefined): Job<M, A> | undefined => {
  for (;;) {
    const job = urgent(m, running)
    if (job !== undefined && !isLeaf(job)) return job
    const leaf = job?.leaf ?? nearest(m, running)
    if (leaf === undefined) return undefined
    if (nextModel(m, leaf) !== undefined && leafScene(leaf) === undefined) return { _tag: "Leaf", leaf }
  }
}

/** A blend's render landed: it is shown from now on, till a newer one lands. */
export const landBlend = <A>(b: BlendMemory<A>, choice: Choice<A>, scene: Scene.Scene | undefined): void => {
  if (b.wanted === choice) b.wanted = undefined
  if (scene !== undefined) {
    b.scene = scene
    b.sceneChoice = choice
  }
}

/** A switch, a chain and a blend by a join go on from a state's model, once it is drawn; any other lets it go. */
const keepsModel = <M, A>(m: Memory<M, A>, leaf: Leaf<M, A>): boolean =>
  leaf.follow !== undefined || m.chains || leaf.blended

/** Whether the match shows a leaf: as the state shown, or as a member of the blend shown. */
const shows = <M, A>(a: Active<M, A>, leaf: Leaf<M, A>): boolean =>
  activeLeaf(a) === leaf ||
  (isBlended(a) && Array.some(a.weights, ([member]) => isLeaf(member) && member.leaf === leaf))

/**
 * A state refused (its render failed): out. Where the match shows it, the match is made again at once without it,
 * under tremor's hold so nothing else it shows changes: a drop never lands on a refused state.
 */
const refuse = <M, A>(m: Memory<M, A>, leaf: Leaf<M, A>): void => {
  leaf.status = { _tag: "Bad" }
  if (shows(m.shown.active, leaf)) m.shown = decide(m, m.pointer, { commit: true, hold: true })
}

/**
 * A zone's render landed: its ground where its state draws it (`in: "state"`), and its reach, where it draws the grabbed
 * point; each first known so enters owing the admission, as an unguessed target does.
 */
const landZone = <M, A>(m: Memory<M, A>, leaf: Leaf<M, A>, g: ZoneTarget, scene: Scene.Scene): void => {
  if (g.zoneIn === "state") {
    g.drawn = zoneOf(scene, g.zone)
    if (g.eff === undefined && g.drawn !== undefined) {
      g.eff = g.drawn
      leaf.penalty = m.feel.admit
    }
  }
  const reach = grabIn(scene, leaf.part, m.grab)
  if (g.reach === undefined && reach !== undefined) leaf.penalty = m.feel.admit
  g.reach = reach
}

/**
 * A leaf's render landed (undefined: it failed, so the state is refused): its target is read from the scene, a zone's
 * ground and reach too (`landZone`). Nothing the match uses moves until the pointer does: a guessed target glides from its
 * guess, an unguessed one enters owing the admission, and a blend's weight fades in. Scenes are kept for the nearest
 * `keep` states only.
 */
export const land = <M, A>(m: Memory<M, A>, leaf: Leaf<M, A>, scene: Scene.Scene | undefined): void => {
  if (scene === undefined) return refuse(m, leaf)
  const st = leaf.status
  const prevNext = isChecked(st) || isDrawnStatus(st) ? st.next : undefined
  leaf.status = { _tag: "Drawn", scene, next: keepsModel(m, leaf) ? prevNext : undefined }
  const g = leaf.geom
  if (isZoneTarget(g)) {
    landZone(m, leaf, g, scene)
  } else {
    g.target = grabIn(scene, leaf.part, m.grab)
    if (g.eff === undefined && g.target !== undefined) {
      g.eff = g.target
      leaf.penalty = m.feel.admit
    }
  }
  // A render that draws no held part leaves the move nowhere to show: refused, as one that fails (PLACELESS).
  if ((isZoneTarget(g) ? g.reach : g.target) === undefined) return refuse(m, leaf)
  adopt(m, leaf)
  const shown = activeLeaf(m.shown.active)
  let held = 0
  let farD = -1
  let far: Leaf<M, A> | undefined
  for (const l of m.list) {
    if (leafScene(l) === undefined || l.same) continue
    held++
    const d = l === shown ? -1 : distance(m, l)
    if (d > farD) {
      farD = d
      far = l
    }
  }
  if (held > m.keep && far !== undefined && isDrawnStatus(far.status)) {
    far.status = { _tag: "Drawn", scene: undefined, next: far.status.next }
  }
}

const nextMissingProbe = <A>(v: VaryMemory<A>): Params | undefined => {
  for (let i = 0; i < v.slope.length; i++) {
    if (v.slope[i] !== undefined) continue
    const candidate = reading(v.node, i, v.probed[i] ?? 0)
    if (candidate !== undefined) return candidate
  }
  return undefined
}

const markProbe = <A>(v: VaryMemory<A>, probe: number, delta: number, slope?: Point): void => {
  v.probed[probe] = (v.probed[probe] ?? 0) | (delta > 0 ? 1 : 2)
  if (slope !== undefined) v.slope[probe] = slope
  v.wanted = nextMissingProbe(v)
}

/**
 * How far a render may round where it draws the grabbed point, px, on the scene or on screen, whichever is more: the
 * free layout pins a node to a tenth of a px. A landing that moves the guess's offset less corrects nothing.
 */
const ROUNDING = 0.1

/**
 * What a vary's render landing says of it: the offset (or, with no guess, the slope) the next solves correct by; an
 * offset only where it moves past the render's rounding (`ROUNDING`).
 */
const calibrate = <M, A>(
  m: Memory<M, A>,
  v: VaryMemory<A>,
  params: Params,
  scene: Scene.Scene | undefined
): void => {
  if (v.wanted === params) v.wanted = undefined
  const a = v.anchor
  const dq = a === undefined ? undefined : Array.map(a.params, (x, i) => (params[i] ?? 0) - x)
  // A probe's render: the one number that moved since the anchor, while its slope is unknown.
  const probe = dq === undefined ? Option.none<number>() : Option.filter(
    Array.findFirstIndex(dq, (d) => d !== 0),
    (k) => v.slope[k] === undefined && Array.every(dq, (d, i) => i === k || d === 0)
  )
  if (scene === undefined) {
    if (v.node.guess === undefined && Option.isSome(probe)) markProbe(v, probe.value, dq?.[probe.value] ?? 0)
    return
  }
  v.scene = scene
  v.sceneParams = params
  const g = v.grab = grabIn(scene, partAfter(m, m.part, v.node.state(params)), m.grab)
  if (g === undefined) return
  if (v.node.guess !== undefined) {
    const at = v.node.guess(params)
    const offset = { x: g.x - at.x, y: g.y - at.y }
    // A correction within the render's rounding is none (REST_CYCLE): each would send the next solve a rounding off.
    if (hyp(offset, v.offset) >= Math.max(ROUNDING, ROUNDING / m.feel.scale)) v.offset = offset
    return
  }
  if (a === undefined || dq === undefined) return
  if (Option.isSome(probe)) {
    const d = dq[probe.value] ?? 1
    return markProbe(v, probe.value, d, { x: (g.x - a.grab.x) / d, y: (g.y - a.grab.y) / d })
  }
  const p = predict(v, params)
  const dd = Number.sumAll(Array.map(dq, (d) => d * d))
  if (p !== undefined && dd > 0) {
    v.slope = Array.map(v.slope, (s, i) => ({
      x: (s?.x ?? 0) + ((g.x - p.x) * (dq[i] ?? 0)) / dd,
      y: (s?.y ?? 0) + ((g.y - p.y) * (dq[i] ?? 0)) / dd
    }))
  }
  v.anchor = { params, grab: g }
}

/**
 * A vary's render landed (`calibrate`). Where it was of numbers the solve has since left, as the first is (it
 * calibrates the guess, and lands after the solve has gone on), and nothing else is asked for, the newest numbers are:
 * a solve that stays where it is moves nothing, so no render would ever draw them.
 */
export const landVary = <M, A>(
  m: Memory<M, A>,
  v: VaryMemory<A>,
  params: Params,
  scene: Scene.Scene | undefined
): void => {
  calibrate(m, v, params, scene)
  if (v.wanted === undefined && params !== v.params && !sameNumbers(v, params, v.params)) v.wanted = v.params
}

/** A start the drag went on from: its state, and the action from the press to it and its keys. */
export interface Frame<M, A> {
  readonly model: M
  readonly before: A | undefined
  readonly beforeKeys: ReadonlyArray<string>
}

/** The most starts a drag keeps to go back to: a chain through states without end goes on, and holds no more. */
const MOST_FRAMES = 128

/** The starts gone on from with one more, the press's own always among them: past the most, the next oldest is let go. */
const goneOn = <M, A>(stack: ReadonlyArray<Frame<M, A>>, here: Frame<M, A>): ReadonlyArray<Frame<M, A>> =>
  stack.length < MOST_FRAMES ? [...stack, here] : [...stack.slice(0, 1), ...stack.slice(2), here]

/** Two actions in turn, where the target says nothing of chaining them: the later. */
const later = <A>(_before: A, after: A): A => after

/**
 * The shown state the drag goes on from, drawn: a switch, or any state under chaining. One whose render draws no held
 * part is refused, as a state whose render fails is (C2's rebase aborts on such a scene too): gone on from, it would
 * hold nothing and know no target of its own, so a chain could switch through it and back forever. The match is made
 * again without it, and what it shows then is gone on from in its stead, where it may be.
 */
const goingOnFrom = <M, A>(
  m: Memory<M, A>
): { readonly leaf: Leaf<M, A>; readonly model: M; readonly scene: Scene.Scene } | undefined => {
  const a = m.shown.active
  if (!isLeaf(a)) return undefined
  const leaf = a.leaf
  const st = leaf.status
  if (leaf.same || !isDrawnStatus(st) || st.scene === undefined || st.next === undefined) return undefined
  if (leaf.follow === undefined && !m.shown.chaining) return undefined
  if (mainMark(st.scene, leaf.part) !== undefined) return { leaf, model: st.next, scene: st.scene }
  refuse(m, leaf)
  return goingOnFrom(m)
}

/**
 * When the shown state is a switch (or the spec chains) and its render has landed, the drag goes on from it: a new
 * memory whose start is that state, matched at once, so what is shown stays the same state and nothing jumps, and
 * the spec it goes on with (the switch's `follow`, or the target's own for a chain). A switch back to a start the
 * drag went through pops the stack to it, so A → B → A is A again, with A's actions; one let go since (`MOST_FRAMES`)
 * is gone on to as any other is, its action after the rest.
 */
export const switched = <M, A>(
  m: Memory<M, A>,
  stack: ReadonlyArray<Frame<M, A>>,
  respec: (model: M, scene: Scene.Scene, part: string) => Spec<M, A>,
  keys: Keys<A>
):
  | { readonly memory: Memory<M, A>; readonly stack: ReadonlyArray<Frame<M, A>>; readonly spec: Spec<M, A> }
  | undefined =>
{
  const from = goingOnFrom(m)
  if (from === undefined) return undefined
  const { leaf, model, scene } = from
  const spec = leaf.follow !== undefined ? make(leaf.follow(model)) : respec(model, scene, leaf.part)
  const here: Frame<M, A> = { model: m.model, before: m.before, beforeKeys: m.beforeKeys }
  const frames = goneOn(stack, here)
  const back = Array.findFirstIndex(frames, (f) => Equal.equals(f.model, model))
  const frame = Option.match(back, {
    onNone: () => ({
      before: m.before === undefined ? leaf.choice.action : (m.chain ?? later)(m.before, leaf.choice.action),
      beforeKeys: [...m.beforeKeys, leaf.key],
      stack: frames
    }),
    onSome: (i) => ({ before: frames[i]?.before, beforeKeys: frames[i]?.beforeKeys ?? [], stack: frames.slice(0, i) })
  })
  const memory = press({
    model,
    scene,
    part: leaf.part,
    at: m.pointer,
    t: m.t,
    root: resolve(nodeOf(spec), keys),
    check: m.check,
    keep: m.keep,
    grab: m.grab,
    offset: m.offset,
    feel: m.feel,
    solver: m.solver,
    kernel: m.kernel,
    before: frame.before,
    beforeKeys: frame.beforeKeys,
    chain: m.chain,
    heldAfter: m.heldAfter,
    decide: true
  })
  memory.anchor = m.anchor
  memory.trail = m.trail
  memory.switched = m.switched
  return { memory, stack: frame.stack, spec }
}
