/**
 * Timelines: steps placed on one time line (`place.ts`), and the scene at any time of it: the show then, what the steps
 * do to it (`Act`), and the camera's frame; and the reduced form of every motion. A timeline is a pure function of time,
 * as a transition is.
 */
import * as Transitions from "@effect-diagram/morph/Transition"
import type * as Camera from "@effect-diagram/scene/Camera"
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Units from "@effect-diagram/scene/Units"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Inspectable from "effect/Inspectable"
import * as Number from "effect/Number"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as String from "effect/String"
import * as Struct from "effect/Struct"
import { framed, type Held, homeFrom, intoOf, mapped, midway, onto, shoot, type View, whole, zoomOf } from "./camera.ts"
import { clamp01, curveOf, nonNeg } from "./curve.ts"
import { overlapping, place, type Plan, type Spot, type Window } from "./place.ts"
import {
  BUILTIN,
  emphasis,
  entrance,
  heldIn,
  HIGHLIGHT_DIM,
  KEYFRAME_CHANNELS,
  type KeyframeChannel,
  keyframeChannels,
  keyframes,
  presetOf,
  REST,
  type State,
  still
} from "./presets.ts"
import { frameTime } from "./signal.ts"
import type * as Motion from "./step.ts"
import {
  copyId,
  type Drawn,
  freshCopyId,
  isGroup,
  isStep,
  matchStep,
  ms,
  type Of,
  picksIn,
  TimelineTypeId
} from "./step.ts"
import {
  byTurn,
  countWhile,
  laidAll,
  middleOf,
  type Named,
  namedIn,
  picker,
  plain,
  seen,
  sentTo,
  touched,
  type Vis,
  visible,
  type Wrap,
  wrapAll
} from "./targets.ts"
import { FADE } from "./tween.ts"

type Box = Scene.Box

/** A camera's room around what it frames (px), unless told. */
const PADDING = 24

const isShow = /*#__PURE__*/ isStep("Show")
const isCamera = /*#__PURE__*/ isStep("Camera")
const isOverlay = /*#__PURE__*/ isStep("Overlay")

const byStart = (a: Pick<Window, "start">, b: Pick<Window, "start">) => a.start - b.start

/** The spots of one kind of step, in order of start. */
const spotsOf = <S extends Motion.Step>(
  spots: ReadonlyArray<Spot>,
  is: (step: Motion.Step) => step is S
): ReadonlyArray<Spot<S>> => Array.filter(spots, (s): s is Spot<S> => is(s.step)).sort(byStart)

/** A window over as it starts: what less motion makes of a move. */
const atOnce = <W extends Window>(w: W): W => ({ ...w, end: w.start })

/** The share of a window a time has reached, 1 for a window with no length. */
const share = (w: Window, time: number) => (w.end > w.start ? Math.min(1, (time - w.start) / (w.end - w.start)) : 1)

/** A window counted from a time. */
const since = <W extends Window>(w: W, time: number): W => ({ ...w, start: w.start - time, end: w.end - time })

/** The last to have started by a time, of windows in order of start. */
const startedBy = <W extends Window>(windows: ReadonlyArray<W>, time: number): W | undefined =>
  windows[countWhile(windows, (w) => w.start <= time) - 1]

// ── What steps do to a scene ────────────────────────────────────────────────────────────────────────

/**
 * A step acting on a target after the reveals: how the target looks over its window, whether that holds after, and how
 * it meets the other animations of its target (`cutBy`).
 */
interface Anim extends Window {
  readonly _tag: "Anim"
  readonly name: string
  readonly id: string
  /** How it is at a share of its window, going on `from` how the ones it cuts have it. */
  readonly at: (x: number, from: () => State) => State
  readonly hold: boolean
  /** Its step, by its spot's id. */
  readonly by: string
  /** Whether it replaces what it writes, as far as its step says. */
  readonly replaces: boolean
  /** Whether its step leaves that unsaid: it then replaces only what plays at the same time. */
  readonly unsaid: boolean
  /** The channels it cuts of earlier animations from its start. */
  readonly cuts: ReadonlyArray<KeyframeChannel>
}

/** A highlight's dimming of every mark its step does not name. */
interface Dim extends Window {
  readonly _tag: "Dim"
  readonly names: ReadonlyArray<string>
  readonly at: (x: number) => number
}

/** What is drawn over the scene at a time into it, and what is for less motion. */
interface Over extends Window {
  readonly _tag: "Over"
  readonly at: (t: number) => Drawn
  readonly reduced: (t: number) => Drawn
}

/** A target sent along a path: where its middle is, by the share of the way. */
interface Sent extends Window {
  readonly _tag: "Sent"
  readonly name: string
  readonly at: (x: number) => Scene.Point
}

/** What a step does to the scenes that show, over a window: each kind is laid on by a layer of the frame. */
type Act = Vis | Anim | Dim | Over | Sent
const { $is: isAct, $match: matchAct, Anim, Dim, Over, Sent, Vis } = /*#__PURE__*/ Data.taggedEnum<Act>()

/** A preset made ready: a name the timeline's or the built-in presets know, else the default, else `draw`. */
const ready = (preset: Motion.Preset | undefined, options: Motion.TimelineOptions): Look.PosePreset => {
  const find = (p: Motion.Preset | undefined) =>
    p === undefined ? undefined : typeof p === "string" ? presetOf(p, options.presets) : p
  return find(preset) ?? find(options.reveal) ?? BUILTIN.draw
}

const line = (id: string, outline: Scene.Outline, color: string | undefined, width: number): Scene.Mark => ({
  _tag: "Path",
  id,
  role: "decoration",
  outline,
  paint: { fill: "none", stroke: color ?? "accent", strokeWidth: width }
})

/** The marks a step's names pick on a scene, by mark id, part or group. */
const picked = (scene: Scene.Scene, names: ReadonlyArray<string>): ReadonlyArray<Scene.Mark> => {
  const picks = Array.map(names, (name) => picker(scene, name))
  return Array.filter(scene.marks, (m) => Array.some(picks, (picksOne) => picksOne(m)))
}

/** A flash along each target's outline: at `x` of the way, its head `width` of the outline ahead of its tail. */
const flashOf = (step: Of<"PassingFlash">, { id, names }: Spot, scene: Scene.Scene): Over["at"] => {
  const width = clamp01(step.width ?? 0.2)
  const outlines = Array.map(picked(scene, names), (m) => Scene.outline(m))
  return (t) => {
    const head = (step.duration > 0 ? t / step.duration : 1) * (1 + width)
    const from = clamp01(head - width)
    const to = clamp01(head)
    return to <= from
      ? []
      : Array.map(outlines, (o, i) => line(copyId(id, `flash${i}`), Scene.trim(o, from, to), step.color, 3))
  }
}

/** A frame around the targets, a box or an ellipse in it: drawn on over the first half, taken off over the second. */
const circleOf = (step: Of<"Circumscribe">, { id, names }: Spot, scene: Scene.Scene): Over["at"] => {
  const marks = picked(scene, names)
  if (marks.length === 0) return () => []
  const pad = step.padding ?? 8
  const b = Scene.bounds(marks)
  const box = { x: b.x - pad, y: b.y - pad, width: b.width + 2 * pad, height: b.height + 2 * pad }
  const rx = box.width / 2
  const ry = box.height / 2
  const own = { id: "", role: "decoration" } as const
  const outline = Scene.outline(
    step.shape === "ellipse"
      ? { ...own, _tag: "Ellipse", cx: box.x + rx, cy: box.y + ry, rx, ry }
      : { ...own, _tag: "Rect", ...box }
  )
  return (t) => {
    const x = step.duration > 0 ? t / step.duration : 1
    const [from, to] = x < 0.5 ? [0, clamp01(2 * x)] : [clamp01(2 * x - 1), 1]
    return to <= from ? [] : [line(copyId(id, "circle"), Scene.trim(outline, from, to), step.color, 2)]
  }
}

/** The path a step sends its targets along, through points and what a scene draws by name or along an outline, if any. */
const wayOf = ({ from = 0, through, to = 1 }: Of<"Along">, scene: Scene.Scene): Sent["at"] | undefined => {
  const stops = "contours" in through
    ? []
    : Array.flatMap(through, (name) => Array.fromNullishOr(scene.points[name] ?? middleOf(scene, name)))
  const whole = "contours" in through ? through : Scene.polyline(stops)
  if (stops.length === 0 && Array.every(whole.contours, (c) => c.points.length < 2)) return undefined
  const outline = from === 0 && to === 1 ? whole : Scene.trim(whole, Math.min(from, to), Math.max(from, to))
  return (x) => Scene.pointAt(outline, { share: from > to ? 1 - x : x }).point
}

/**
 * Ids for a timeline's animations, from `<target>~a<start>`: one that is taken, by another of that target from that time
 * or by what a cut left (`Cut`), gets `~2` after it, the next `~3`.
 */
const animIds = (taken: ReadonlyArray<string>) => {
  const seen = new Set(taken)
  return (name: string, start: number): string => {
    const base = copyId(name, `a${start}`)
    let id = base
    for (let n = 2; seen.has(id); n++) id = copyId(base, n)
    seen.add(id)
    return id
  }
}

/** What each placed step does to the scenes that show: one entry a kind of step. */
const actsOf = (
  spots: ReadonlyArray<Spot>,
  options: Inside,
  sceneAt: (time: number) => Scene.Scene
): ReadonlyArray<Act> => {
  const idOf = animIds(Array.map(options.cut?.anims ?? [], (a) => a.id))
  let order = 1 + Array.reduce(Array.flatten(options.cut?.vis ?? []), -1, (last, v) => Math.max(last, v.order))
  return Array.flatMap(spots, (spot): ReadonlyArray<Act> => {
    const { end, names, start } = spot
    const each = (f: (name: string, w: Window, i: number) => Act) =>
      Array.map(names, (name, i) => f(name, spot.turns[i] ?? spot, i))
    const enter = (kind: Vis["kind"]) => (step: Of<"Reveal" | "Hide">) =>
      each((name, w, i) => {
        const made = entrance(ready(step.preset, spot.options), w.end - w.start, i, step.curve)
        return Vis({ ...w, kind, name, order: order++, entrance: made })
      })
    const stress = (preset: Motion.EmphasisName, duration: number, amount: number, most?: number) => {
      const f = emphasis(preset, nonNeg(duration, 0), amount, most)
      const at = (x: number) => ({ ...REST, pose: f(x).pose })
      const how = { at, hold: false, by: spot.id, replaces: false, unsaid: false, cuts: [] }
      const posed = each((name, w) => Anim({ ...w, ...how, name, id: idOf(name, w.start) }))
      return preset === "highlight" ? [...posed, Dim({ start, end, names, at: (x) => f(x).dim })] : posed
    }
    const over = (at: Over["at"], reduced: Over["at"] = () => []) => [Over({ start, end, at, reduced })]
    const nothing = () => []
    return matchStep(spot.step, {
      Show: nothing,
      Hold: nothing,
      Label: nothing,
      Camera: nothing,
      Parallel: nothing,
      Sequence: nothing,
      Reveal: enter("reveal"),
      Hide: enter("hide"),
      Animate: ({ composite, curve, keyframes: frames, overwrite = "none" }) => {
        const replaces = (composite ?? "replace") === "replace"
        const own = replaces || overwrite === "auto" ? keyframeChannels(frames) : []
        const cuts = overwrite === "all" ? KEYFRAME_CHANNELS : own
        const unsaid = composite === undefined && overwrite === "none"
        const how = { hold: true, by: spot.id, replaces, unsaid, cuts }
        return each((name, w) => {
          const at = keyframes(frames, w.end - w.start, curve)
          return Anim({ ...w, ...how, name, id: idOf(name, w.start), at })
        })
      },
      Emphasis: ({ amount, duration, preset }) => stress(preset, duration, nonNeg(amount, 1)),
      // A highlight dims the rest by `HIGHLIGHT_DIM` at amount 1: this amount leaves the rest at `dimOpacity`.
      Spotlight: ({ dimOpacity = 0.3, duration }) =>
        stress("highlight", duration, (1 - clamp01(dimOpacity)) / HIGHLIGHT_DIM, 1),
      PassingFlash: (step) => over(flashOf(step, spot, sceneAt(start))),
      Circumscribe: (step) => over(circleOf(step, spot, sceneAt(start))),
      Overlay: ({ at, reduced = at }) => over(at, reduced),
      Along: (step) => {
        const at = wayOf(step, sceneAt(start))
        return at === undefined ? [] : each((name, w) => Sent({ ...w, name, at }))
      }
    })
  })
}

/** An act as less motion has it: what moves becomes a short fade, or is at its end at once; a stress is left out. */
const lessened = (fade: number): (act: Act) => ReadonlyArray<Act> =>
  matchAct({
    // Lines fade instead of drawing.
    Vis: (v) => {
      const dur = v.end - v.start
      return v.entrance.kinetic
        ? [{ ...v, end: v.start + Math.min(fade, dur), entrance: entrance(BUILTIN.fade, dur, 0, undefined) }]
        : [{ ...v, entrance: { ...v.entrance, draw: false } }]
    },
    Anim: (a) => (a.hold
      ? [{ ...a, at: (x: number, from: () => State) => ({ ...a.at(1, from), opacity: a.at(x, from).opacity }) }]
      : []),
    Dim: (d) => [d],
    Over: (o) => [{ ...o, at: o.reduced }],
    Sent: (s) => [atOnce(s)]
  })

// ── A frame's layers ────────────────────────────────────────────────────────────────────────────────

/** What one layer of a frame makes of a scene at a time; `drawn` is the one that shows then, before any layer. */
type Layer = (scene: Scene.Scene, time: number, drawn: Scene.Scene) => Scene.Scene

/**
 * The channels an animation loses to a later one of its target: those the later one cuts. One whose step does not say
 * how it meets others cuts what another step replaces at the same time, which the timeline tells (`motion/overlap`),
 * and adds to what is over: two moves in turn go on from each other.
 */
const cutBy = (later: Anim, a: Anim): ReadonlyArray<KeyframeChannel> => {
  const told = a.replaces && a.by !== later.by && overlapping(a, later)
  return later.unsaid && !told ? [] : later.cuts
}

/** Whether an animation leaves its target as it is drawn. */
const resting = (state: State): boolean => Array.every(KEYFRAME_CHANNELS, (c) => state[c] === REST[c])

/**
 * How each animation that plays or holds at a time, of those in order of start, has its target: less the channels a
 * later one of that target cuts. That one goes on from what it cuts, as it is at that very time, so a frame needs no
 * other frame. One that has lost all it wrote is past, so many moves in turn cost what one does.
 */
const statesAt = (anims: ReadonlyArray<Anim>, time: number): ReadonlyMap<Anim, State> => {
  const states = new Map<Anim, State>()
  const going = new Map<string, ReadonlyArray<Anim>>()
  for (const b of anims) {
    if (b.start > time || (!b.hold && time >= b.end)) continue
    const on: Array<Anim> = []
    const lost: Array<State> = []
    for (const a of going.get(b.name) ?? []) {
      const cut = cutBy(b, a)
      const was = states.get(a) ?? REST
      const now = cut.length === 0 ? was : { ...was, ...Struct.pick(REST, cut) }
      if (now !== was) {
        lost.push({ ...REST, ...Struct.pick(was, cut) })
        states.set(a, now)
      }
      if (!resting(now)) on.push(a)
    }
    on.push(b)
    going.set(b.name, on)
    states.set(b, b.at(share(b, time), () => Array.reduce(lost, REST, (inner, outer) => heldIn(outer, inner))))
  }
  return states
}

/**
 * The animations that last at a time, each held for good as it is then. One that only moves what the one before it has,
 * and that nothing later tells from it (it adds, or is over), is one with it: moves added cut after cut cost what one does.
 */
const heldAt = (
  anims: ReadonlyArray<Anim>,
  states: ReadonlyMap<Anim, State>,
  time: number
): ReadonlyArray<Anim> => {
  const held: Array<{ readonly anim: Anim; readonly state: State }> = []
  const last = new Map<string, number>()
  for (const anim of anims) {
    const state = states.get(anim)
    if (state === undefined || (plain(state) && state.trim === undefined)) continue
    const i = last.get(anim.name) ?? held.length
    const on = held[i]
    const pose: Scene.Pose = state.pose ?? {}
    const moves = pose.origin === undefined && still({ ...pose, x: 0, y: 0 })
    const one = on !== undefined && moves && Array.every([on.anim, anim], (a) => !a.replaces || a.end <= time)
    const at = one ? i : held.length
    held[at] = one ? { anim: on.anim, state: heldIn(state, on.state) } : { anim, state }
    last.set(anim.name, at)
  }
  return Array.map(held, ({ anim, state }) => ({ ...since(anim, time), at: () => state, hold: true, by: "" }))
}

/** The scene with the lines some animations draw drawn as far, and what holds their targets. */
const movedBy = (scene: Scene.Scene, anims: ReadonlyArray<Anim>, states: ReadonlyMap<Anim, State>) => {
  const wraps = Array.flatMap(anims, (a): ReadonlyArray<Wrap> => {
    const state = states.get(a)
    return state === undefined ? [] : [{ name: a.name, id: a.id, state }]
  })
  const drawn = Array.reduce(
    wraps,
    scene,
    (out, { name, state }) => state.trim === undefined ? out : touched(out, picker(out, name), state.trim, 0)
  )
  return { scene: drawn, wraps }
}

/** Reveals and hides by what they name, in order. */
const turnsBy = (vis: ReadonlyArray<Vis>): ReadonlyMap<string, ReadonlyArray<Vis>> =>
  new Map(Record.toEntries(Array.groupBy(Array.copy(vis).sort(byTurn), (v) => v.name)))

/**
 * What a timeline leaves, cut into at a time, to the one that cuts in: the scene on screen then without its reveals, its
 * hides and its animations, and these as they were, for good (reveals and hides are read at 0). So what comes goes on
 * from each as from an earlier step of its own, for as long as that scene shows.
 */
export interface Cut extends Held {
  /** What it reveals and hides, over what was left to it. */
  readonly vis: ReadonlyArray<ReadonlyArray<Vis>>
  readonly anims: ReadonlyArray<Anim>
}

/** What a timeline is built with, and what the one it cuts into left it. */
export interface Inside extends Motion.TimelineOptions {
  readonly cut?: Cut | undefined
}

/**
 * A cut under the acts of what comes: its marks as they were seen (`seen`) and what holds them (`wraps`). How it left a
 * mark that is revealed anew is forgotten, so that one ends as it is drawn.
 */
const standing = (cut: Cut, acts: ReadonlyArray<Act>) => {
  const first = Array.filter([...turnsBy(Array.filter(acts, isAct("Vis")))], ([, turns]) => turns[0]?.kind === "reveal")
  const anew = new Set(picked(cut.scene, Array.map(first, ([name]) => name)))
  const kept = (v: Vis) => !Array.every(picked(cut.scene, [v.name]), (m) => anew.has(m))
  const vis = Array.filter(Array.map(cut.vis, (list) => Array.filter(list, kept)), Array.isArrayNonEmpty)
  let seen = cut.scene
  const wraps = Array.flatMap(vis, (list) => {
    const shown = visible(seen, namedIn(seen, turnsBy(list)), 0)
    seen = shown.scene
    return shown.wraps
  })
  return { ...cut, vis, seen, wraps }
}

/** Reveals and hides, then what moves held in groups made for it, then dimming; on the scene of a cut, over that. */
const acting = (acts: ReadonlyArray<Act>, under?: ReturnType<typeof standing>): Layer => {
  const vis = Array.filter(acts, isAct("Vis"))
  const own = Array.filter(acts, isAct("Anim"))
  const anims = [...(under?.anims ?? []), ...own]
  const inTime = Array.copy(anims).sort(byStart)
  const dims = Array.filter(acts, isAct("Dim"))
  const turns = turnsBy(vis)
  // Reveals and hides are done after the last reveal, unless something hides (what is hidden stays hidden).
  const until = Array.some(vis, (v) => v.kind === "hide")
    ? Infinity
    : Number.ReducerMax.combineAll(Array.map(vis, (v) => v.end))
  // A scene is named once while it shows: its marks' events and the groups they name stay what they are.
  const kept = new WeakMap<Scene.Scene, Named>()
  const namedOf = (scene: Scene.Scene): Named => {
    const known = kept.get(scene)
    if (known !== undefined) return known
    const made = namedIn(scene, turns)
    kept.set(scene, made)
    return made
  }
  return (scene, time) => {
    const left = scene === under?.seen ? under : undefined
    if (time >= until && anims.length === 0 && dims.length === 0 && left === undefined) return scene
    const shown = time < until ? visible(scene, namedOf(scene), time) : { scene, wraps: [] }
    const moved = movedBy(shown.scene, left === undefined ? own : anims, statesAt(inTime, time))
    let out = moved.scene
    for (const d of dims) {
      if (d.start > time || time >= d.end) continue
      const picks = Array.map(d.names, (n) => picker(out, n))
      out = touched(out, (m) => Array.some(picks, (p) => p(m)), undefined, d.at(share(d, time)))
    }
    return wrapAll(out, [...moved.wraps, ...(left?.wraps ?? []), ...shown.wraps])
  }
}

/**
 * An overlay's scene with each group the host has a group of the same name renamed `id~o1` (`~o2` and on where that
 * is taken), its marks and its groups' parents following: a host's group is never one an overlay draws into.
 */
const apart = (host: Scene.Scene, over: Scene.Scene): Scene.Scene => {
  const hosts = new Set(Array.map(host.groups ?? [], (g) => g.id))
  const own = over.groups ?? []
  if (!Array.some(own, (g) => hosts.has(g.id))) return over
  const taken = new Set([...hosts, ...Array.map(own, (g) => g.id)])
  const names = new Map<string, string>()
  for (const g of own) {
    if (!hosts.has(g.id)) continue
    const fresh = freshCopyId(g.id, "o", taken)
    taken.add(fresh)
    names.set(g.id, fresh)
  }
  const to = (id: string): string => names.get(id) ?? id
  return {
    ...over,
    groups: Array.map(own, (g) => ({ ...g, id: to(g.id), ...(g.parent !== undefined && { parent: to(g.parent) }) })),
    marks: Array.map(over.marks, (m) => (m.group === undefined ? m : { ...m, group: to(m.group) }))
  }
}

/** A scene with what an overlay draws over it: marks, or a scene's marks with its groups, palette, defs and finish. */
const drawnOver = (host: Scene.Scene, drawn: Drawn): Scene.Scene => {
  if (!Scene.isScene(drawn)) return Scene.overlay(host, drawn)
  const over = apart(host, drawn)
  const groups = over.groups === undefined || over.groups.length === 0
    ? host.groups
    : [...(host.groups ?? []), ...over.groups]
  const defs = over.defs === undefined ? host.defs : {
    fills: { ...over.defs.fills, ...host.defs?.fills },
    effects: { ...over.defs.effects, ...host.defs?.effects }
  }
  const finish = host.finish ?? over.finish
  return {
    ...Scene.overlay(host, over.marks),
    ...(groups === undefined ? {} : { groups }),
    palette: { ...over.palette, ...host.palette },
    ...(finish === undefined ? {} : { finish }),
    ...(defs === undefined ? {} : { defs })
  }
}

/** Overlays drawn over the scene while they last. */
const drawing = (acts: ReadonlyArray<Act>): Layer => {
  const overs = Array.filter(acts, isAct("Over"))
  return (scene, time) =>
    Array.reduce(
      Array.filter(overs, (o) => Number.between(time, { minimum: o.start, maximum: o.end })),
      scene,
      (host, o) => drawnOver(host, o.at(time - o.start))
    )
}

/** Each target sent along a path where it is by now, where it arrived after: of its ways, on the last to start. */
const sending = (acts: ReadonlyArray<Act>): Layer => {
  const sent = Array.filter(acts, isAct("Sent")).sort(byStart)
  return (scene, time, drawn) => {
    const started = Array.filter(sent, (s) => s.start <= time)
    const on = new Map(Array.map(started, (s) => [s.name, s] as const))
    return Array.reduce(on.values(), scene, (now, s) => sentTo(now, drawn, s.name, s.at(share(s, time))))
  }
}

// ── Shows and cameras ───────────────────────────────────────────────────────────────────────────────

/** A show where it plays: its scene in the frame, the frame it left, and the transition from the show before it. */
interface Shown extends Window, Held {
  readonly transition: Motion.Transition | undefined
  /** Whether it starts a fresh camera, unless it keeps the one before (`preserveCamera`). */
  readonly fresh: boolean
}

/**
 * Each show in order of start, by its spot's id, its end as its transition (for less motion, its cut) makes it. The first
 * after a cut is its scene: `left` is the way home from it, and that scene as a show after it finds it.
 */
const showsOf = (
  spots: ReadonlyArray<Spot>,
  frame: Motion.TimelineOptions["viewport"],
  fade: number | undefined,
  left: { readonly home: View; readonly at: (time: number) => Scene.Scene } | undefined
): ReadonlyMap<string, Shown> => {
  const shows = new Map<string, Shown>()
  let last: Scene.Scene | undefined
  for (const { id, start, step } of spotsOf(spots, isShow)) {
    const held = framed(step.scene, frame)
    const home = (shows.size === 0 ? left?.home : undefined) ?? held.home
    const from = (shows.size === 1 ? left?.at(start) : undefined) ?? last
    const full = from === undefined ? undefined : Transitions.between(from, held.scene, step.transition)
    const transition = full === undefined || fade === undefined ? full : Transitions.reduced(full, { fade })
    const fresh = last !== undefined && step.preserveCamera !== true
    shows.set(id, { scene: held.scene, home, start, end: start + (transition?.durationMs ?? 0), transition, fresh })
    last = held.scene
  }
  return shows
}

/** Spots with their ends: a show's as its transition makes it, and so a group's, its last step's. */
const ended = (spots: ReadonlyArray<Spot>, shows: ReadonlyMap<string, Shown>): ReadonlyArray<Spot> => {
  const own = Array.map(spots, (s) => ({ ...s, end: shows.get(s.id)?.end ?? s.end }))
  const endIn = ({ end, path }: Spot): number =>
    Array.reduce(own, end, (last, s) => (String.startsWith(`${path}/`)(s.path) ? Math.max(last, s.end) : last))
  return Array.map(own, (s) => (isGroup(s.step) ? { ...s, end: endIn(s) } : s))
}

/** Where the view goes over a window: to a camera's frame, or home, as a show starts a fresh one. */
interface Shot extends Window {
  readonly home: boolean
  readonly from: View
  readonly to: View
  /** Where it goes in a scene as drawn: `to`, or for a camera that follows, where its targets are now. */
  readonly aim: (scene: Scene.Scene) => View
  readonly follows: boolean
  readonly ease: (x: number) => number
  readonly flight: Camera.InterpolateOptions | undefined
  /** What it zooms in on past home (spec 03 §5), if it does: a view on its way home, what the one before did. */
  readonly subject: ReadonlyArray<string> | undefined
}

const isBox = (f: Of<"Camera">["frame"]): f is Box => typeof f === "object" && "width" in f

/** Whether some names pick a mark, a part or a group of the scene. */
const anyIn = (scene: Scene.Scene, names: ReadonlyArray<string>): boolean =>
  Array.some(names, (name) => picksIn(scene, name))

/** What a camera frames in the scene showing as it starts: `home` when it names nothing there. */
const viewOf = ({ names, step }: Spot<Of<"Camera">>, scene: Scene.Scene, home: View): View => {
  const pad = nonNeg(step.padding, PADDING)
  const f = step.frame
  const box = f === "home"
    ? undefined
    // A selection that picks nothing frames everything.
    : f === "all" || (names.length === 0 && !isBox(f) && !Array.isArray(f))
    ? Scene.boundsOf(scene, undefined, pad)
    : isBox(f)
    ? mapped({ x: f.x - pad, y: f.y - pad, width: f.width + 2 * pad, height: f.height + 2 * pad }, scene.camera)
    : anyIn(scene, names)
    ? Scene.boundsOf(scene, names, pad)
    : undefined
  const view = box !== undefined && box.width > 0 && box.height > 0 ? onto(box) : home
  const maxZoom = Math.min(view.maxZoom, step.maxZoom !== undefined && step.maxZoom > 0 ? step.maxZoom : Infinity)
  return {
    box: view.box,
    rotate: step.rotate !== undefined && globalThis.Number.isFinite(step.rotate) ? step.rotate : view.rotate,
    minZoom: Number.clamp(nonNeg(step.minZoom, 0), { minimum: view.minZoom, maximum: maxZoom }),
    maxZoom
  }
}

/** The view's way through a timeline: each camera's shot, and one home for the first fresh show after a camera. */
const shotsOf = (
  spots: ReadonlyArray<Spot>,
  shows: ReadonlyArray<Shown>,
  settled: Score["settled"],
  drawnAt: (time: number) => Scene.Scene,
  into: Box | undefined
): ReadonlyArray<Shot> => {
  const still = (scene: Scene.Scene): View => onto(into ?? whole(scene))
  /** Where a shot has the view as another takes it over: on its way, or where it went. */
  const left = (shot: Shot, time: number): View => {
    const to = shot.follows ? shot.aim(drawnAt(time)) : shot.to
    const p = share(shot, time)
    return p === 1 ? to : midway(shot.from, to, shot.ease(p), into ?? whole(settled(time).scene), shot.flight)
  }
  const film = (spot: Spot<Of<"Camera">>) => (before: Shot | undefined): Shot => {
    const { end, names, start, step } = spot
    const { home, scene } = settled(start)
    const to = viewOf(spot, scene, home)
    const follows = step.follow === true
    return {
      start,
      end,
      home: false,
      from: before === undefined || before.home ? still(scene) : left(before, start),
      to,
      aim: follows ? (now) => viewOf(spot, now, home) : () => to,
      follows,
      ease: curveOf(step.curve, end - start),
      flight: step.mode === undefined ? undefined : { mode: step.mode, rho: step.rho },
      subject: anyIn(scene, names) && zoomOf(to, into, scene) > 1 ? names : undefined
    }
  }
  const goHome = ({ end, scene, start }: Shown) => (before: Shot | undefined): Shot | undefined =>
    before === undefined || before.home ? undefined : {
      start,
      end,
      home: true,
      from: left(before, start),
      to: still(scene),
      aim: still,
      follows: false,
      ease: (x) => x,
      flight: undefined,
      subject: before.subject
    }
  // A show and a camera at one time: the camera is the one after.
  const turns = [
    ...Array.map(Array.filter(shows, (s) => s.fresh), (show) => ({ start: show.start, shot: goHome(show) })),
    ...Array.map(spotsOf(spots, isCamera), (spot) => ({ start: spot.start, shot: film(spot) }))
  ]
  const shots: Array<Shot> = []
  for (const turn of turns.sort(byStart)) {
    const shot = turn.shot(shots[shots.length - 1])
    if (shot !== undefined) shots.push(shot)
  }
  return shots
}

/** The scene through the view as it is by now, going where its shot goes; as it is drawn once the view is home. */
const filming = (shots: ReadonlyArray<Shot>, into: Box | undefined): Layer => (scene, time) => {
  const shot = startedBy(shots, time)
  if (shot === undefined) return scene
  const p = share(shot, time)
  if (shot.home && p === 1) return scene
  return shoot(scene, shot.from, shot.aim(scene), p === 1 ? 1 : shot.ease(p), into, shot.flight)
}

// ── The timeline ────────────────────────────────────────────────────────────────────────────────────

/** A timeline worked out: its steps placed, and what plays them. */
export interface Score extends Plan {
  readonly durationMs: number
  /** The scene showing when a time comes, settled. */
  readonly settled: (time: number) => Held
  /**
   * The names the camera at a time focuses on, zoomed in past home (spec 03 §5), from its start till the next camera,
   * or till a show that starts a fresh camera has eased it home: none for a camera that frames a box, all or home, or
   * names at a zoom of 1 or less.
   */
  readonly focus: (time: number) => ReadonlyArray<string> | undefined
  readonly sample: (time: number) => Scene.Scene
  readonly manifest: () => Scene.Manifest
  /** What it leaves to a timeline that cuts in at a time. */
  readonly cutAt: (time: number) => Cut
}

/** Steps placed and played: for less motion, with cuts and fades of `fade` ms. */
const score = (steps: ReadonlyArray<Motion.Step>, options: Inside, fade: number | undefined): Score => {
  const { cut, viewport: frame } = options
  const plan = place(steps, options)
  // What reveals, hides and animates reads no scene, so it is known before the shows are.
  const before = cut === undefined ? [] : actsOf(plan.spots, options, () => cut.scene)
  const under = cut === undefined ? undefined : standing(cut, before)
  const left = under && {
    home: under.home,
    at: (time: number): Scene.Scene => {
      const inTime = [...under.anims, ...Array.filter(before, isAct("Anim"))].sort(byStart)
      const { scene, wraps } = movedBy(under.seen, under.anims, statesAt(inTime, time))
      return laidAll(scene, [...wraps, ...under.wraps])
    }
  }
  const byId = showsOf(plan.spots, frame, fade, left)
  const shows = Array.fromIterable(byId.values())
  const spots = ended(plan.spots, byId)
  const empty = Scene.empty(frame?.width ?? 0, frame?.height ?? 0)
  const settled = (time: number): Held => startedBy(shows, time) ?? shows[0] ?? framed(empty, undefined)
  /** The show at a time, on its way in; before the first, that one if it starts with the timeline, else nothing. */
  const showing = (time: number): Scene.Scene => {
    const show = startedBy(shows, time)
    if (show === undefined) return shows[0] !== undefined && shows[0].start <= 0 ? shows[0].scene : empty
    return show.transition !== undefined && time < show.end ? show.transition.sample(time - show.start) : show.scene
  }
  const full = actsOf(spots, options, (time) => settled(time).scene)
  const acts = fade === undefined ? full : Array.flatMap(full, lessened(fade))
  /** What a cut left, while the scene it cut into shows. */
  const underAt = (drawn: Scene.Scene) => (drawn === shows[0]?.scene ? under : undefined)
  const through =
    (layers: ReadonlyArray<Layer>, base = (drawn: Scene.Scene) => underAt(drawn)?.seen ?? drawn) => (asked: number) => {
      const time = globalThis.Number.isNaN(asked) ? 0 : asked
      const drawn = showing(time)
      return Array.reduce(layers, base(drawn), (scene, layer) => layer(scene, time, drawn))
    }
  const act = acting(acts, under)
  const draw = drawing(acts)
  const send = sending(acts)
  const into = intoOf(frame)
  const moves = shotsOf(spots, shows, settled, through([act, draw, send]), into)
  const shots = fade === undefined ? moves : Array.map(moves, atOnce)
  const film = filming(shots, into)
  // What its frames need: each shown scene, each camera's framing where it starts and where it rests (its zoom's
  // ends, so a picture is kept at the most pixels a camera shows it), and the scenes its overlays say they draw.
  const manifest = (): Scene.Manifest => {
    const undrawn = through([act, send, film])
    const over = Array.map(spotsOf(spots, isOverlay), (s) => s.step)
    return Scene.manifestOf(
      [
        ...Array.map(shows, (s) => s.scene),
        ...Array.flatMap(shots, (v) => (v.home ? [] : [undrawn(v.start), undrawn(v.end)])),
        ...Array.flatMap(over, (o) => (o.reads === undefined ? [] : [o.reads]))
      ],
      Array.some(over, (o) => o.dynamic !== false)
    )
  }
  const sample = through([act, draw, send, film])
  const bare = through(
    [acting(Array.filter(acts, isAct("Dim"))), draw, send],
    (drawn) => underAt(drawn)?.scene ?? drawn
  )
  const cutAt = (time: number): Cut => {
    const was = underAt(showing(time))
    const drawn = sample(time)
    const vis = Array.filter(acts, isAct("Vis"))
    const turns = turnsBy(vis)
    // What it has hidden by then is gone, however it was left.
    const lasting = (v: Vis) => seen(turns.get(v.name) ?? [], time) !== false
    const own = Array.filter(acts, isAct("Anim"))
    const states = statesAt([...(under?.anims ?? []), ...own].sort(byStart), time)
    return {
      scene: { ...bare(time), ...(drawn.camera !== undefined && { camera: drawn.camera }) },
      home: homeFrom(drawn, settled(time), into),
      vis: [...Array.map(was?.vis ?? [], (list) => Array.filter(list, lasting)), Array.map(vis, (v) => since(v, time))],
      anims: heldAt([...(was?.anims ?? []), ...own], states, time)
    }
  }
  return {
    ...plan,
    spots,
    cutAt,
    durationMs: Math.max(0, Number.ReducerMax.combineAll(Array.map(spots, (s) => s.end))),
    settled,
    focus: (time) => {
      const shot = startedBy(shots, time)
      return shot?.home === true && share(shot, time) === 1 ? undefined : shot?.subject
    },
    sample,
    manifest
  }
}

/** A timeline: its steps and options, played when something of it is first read (so building on one costs nothing). */
class TimelineImpl extends Inspectable.Class implements Motion.Timeline {
  readonly [TimelineTypeId]: typeof TimelineTypeId = TimelineTypeId
  readonly steps: ReadonlyArray<Motion.Step>
  readonly options: Inside
  /** Whether its steps were written as one: what is added comes after all of them, not after the last (`extended`). */
  readonly whole: boolean
  readonly fade: number | undefined
  private played: Score | undefined
  constructor(steps: ReadonlyArray<Motion.Step>, options: Inside, whole: boolean, fade?: number) {
    super()
    this.steps = steps
    this.options = options
    this.whole = whole
    this.fade = fade
  }
  get score(): Score {
    return (this.played ??= score(this.steps, this.options, this.fade))
  }
  get durationMs() {
    return this.score.durationMs
  }
  get duration() {
    return Duration.millis(this.durationMs)
  }
  get viewport() {
    return this.options.viewport
  }
  get labels() {
    return this.score.labels
  }
  get problems() {
    return this.score.problems
  }
  readonly manifest = () => this.score.manifest()
  readonly sample = (time: number) => this.score.sample(time)
  readonly at = (time: Duration.Input) => this.score.sample(ms(time, "offset"))
  readonly atFrame = (i: number, fps: Units.Fps) => this.score.sample(frameTime(i, fps))
  pipe() {
    return Pipeable.pipeArguments(this, arguments)
  }
  toJSON() {
    return {
      _id: "Timeline",
      durationMs: this.durationMs,
      steps: this.steps.length,
      labels: Record.fromEntries(this.labels),
      problems: this.problems.length
    }
  }
}

/** Whether a value is a timeline: it carries the brand. Total: any value may be asked. */
export const isTimeline = (u: unknown): u is Motion.Timeline =>
  Predicate.hasProperty(u, TimelineTypeId) && u[TimelineTypeId] === TimelineTypeId

/** A timeline written as a whole, of the steps as they are now (a list changed later changes nothing). */
export const timeline = (steps: ReadonlyArray<Motion.Step>, options: Motion.TimelineOptions = {}): Motion.Timeline =>
  new TimelineImpl(Array.copy(steps), options, true)

/** The timeline with nothing on it: what is built a step at a time starts from it (`extended`). */
export const empty: Motion.Timeline = /*#__PURE__*/ timeline([])

/** A timeline as made here; one another copy of the package made, made again from its steps. */
const implOf = (tl: Motion.Timeline): TimelineImpl =>
  tl instanceof TimelineImpl ? tl : new TimelineImpl(tl.steps, { viewport: tl.viewport }, true)

/** What a timeline was built with, and its steps as they play. */
export const insideOf = (tl: Motion.Timeline): Score & { readonly options: Inside } => {
  const { options, score } = implOf(tl)
  return { ...score, options }
}

/** Steps as one, from where it is placed: what follows starts once all of them are over, not once the last is. */
const asOne = (steps: ReadonlyArray<Motion.Step>, name?: string): Of<"Parallel"> => ({
  _tag: "Parallel",
  name,
  steps: [{ _tag: "Sequence", steps }]
})

/**
 * A timeline with steps after its own, and options over its own, but for a preset of its own, which is found before
 * another of that name. One written as a whole is one step before them, as a clip is; one built a step at a time goes on
 * from its last.
 */
export const extended = (
  tl: Motion.Timeline,
  steps: ReadonlyArray<Motion.Step>,
  options?: Inside
): Motion.Timeline => {
  const own = implOf(tl)
  const presets = options?.presets && { ...options.presets, ...own.options.presets }
  const on = { ...own.options, ...options, ...(presets && { presets }) }
  if (steps.length === 0) return new TimelineImpl(own.steps, on, own.whole, own.fade)
  const before = own.whole && own.steps.length > 0 ? [asOne(own.steps)] : own.steps
  return new TimelineImpl([...before, ...steps], on, false, own.fade)
}

/** Steps where they play in their timeline: its labels, then its leaves, those of a group with a name in that group. */
const inPlace = (steps: ReadonlyArray<Motion.Step>, { labels, spots }: Score): ReadonlyArray<Motion.Step> => {
  const spotAt = new Map(Array.map(spots, (s) => [s.path, s] as const))
  const within = (list: ReadonlyArray<Motion.Step>, at: string, from: number): ReadonlyArray<Motion.Step> =>
    Array.flatMap(list, (step, i): ReadonlyArray<Motion.Step> => {
      const path = `${at}/steps/${i}`
      const spot = spotAt.get(path)
      const time = spot?.start ?? from
      const start = { _tag: "At", time: time - from } as const
      if (!isGroup(step)) return spot === undefined ? [] : [{ ...step, start }]
      const own = within(step.steps, path, time)
      return spot === undefined ? own : [{ ...step, steps: own, start }]
    })
  return [
    ...Array.map([...labels], ([name, time]): Motion.Step => ({ _tag: "Label", name, start: { _tag: "At", time } })),
    ...within(steps, "", 0)
  ]
}

/**
 * A timeline as one step, named `timeline`, with what it was built with: the steps of one written as a whole as they
 * are written, those of one built a step at a time where they play in it.
 */
export const stepOf = (tl: Motion.Timeline): Motion.Step => {
  const own = implOf(tl)
  const { narration, presets, reveal } = own.options
  const step = asOne(own.whole ? own.steps : inPlace(own.steps, own.score), "timeline")
  const given: Motion.Given = { ...step, options: { narration, presets, reveal } }
  return (narration ?? presets ?? reveal) === undefined ? step : given
}

/** The timeline for less motion: its moves cuts, or fades of `fade` ms (`FADE` unless given). */
export const reduced = (tl: Motion.Timeline, fade: number = FADE): Motion.Timeline => {
  const own = implOf(tl)
  return new TimelineImpl(own.steps, own.options, own.whole, nonNeg(fade, FADE))
}
