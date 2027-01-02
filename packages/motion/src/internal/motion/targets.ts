/**
 * Steps acting on the parts of whatever scene is showing. A name picks a mark by id, a part by key, or a group by id
 * (all it holds). Marks are hidden, faded and drawn one by one; a target that moves is held, for the moment, in a
 * group made for it: posed about its box, faded once, blurred, cut by a wipe, outside any such group an earlier step
 * made. Pure.
 */
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import { memoize } from "effect/Function"
import * as Option from "effect/Option"
import * as Struct from "effect/Struct"
import { clamp01 } from "./curve.ts"
import { alphaOf, entering, type Entrance, REST, type State } from "./presets.ts"
import { answers, copyId, freshCopyId } from "./step.ts"
import { faded } from "./tween.ts"

type Mark = Scene.Mark
type Group = Scene.Group

/** A target entering or leaving from `start` to `end`. */
export interface Vis {
  readonly _tag: "Vis"
  readonly kind: "reveal" | "hide"
  readonly start: number
  readonly end: number
  readonly name: string
  readonly entrance: Entrance
  /** Its place among every reveal and hide of the timeline, which keeps two at one time in the order given. */
  readonly order: number
}

/** A target held in a group made for the moment, `id` naming it. */
export interface Wrap {
  readonly name: string
  readonly id: string
  readonly state: State
}

/** A target on its way: the turn it is in, and how much of it shows (0 none, 1 as drawn). */
interface Midway {
  readonly vis: Vis
  readonly x: number
}

/**
 * How a target is seen: shown as drawn (`true`), gone (`false`), or on its way. Plain, not tagged: `visible` asks it
 * of every mark each frame, and `typeof` tells it apart at half the cost of a tag's guard (bench/micro stage2, a
 * timeline's frame of 10 turns: 1.7M frames/s told apart by `Data.taggedEnum` guards, 3.4M by `typeof`, as by the tag
 * read raw).
 */
type Seen = boolean | Midway

/**
 * How many of a list, from its start, hold: the ones that do come first (those that have started, of a list in order
 * of start), so it halves its way to the first that doesn't.
 */
export const countWhile = <A>(list: ReadonlyArray<A>, holds: (a: A) => boolean): number => {
  let lo = 0
  let hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    const a = list[mid]
    if (a !== undefined && holds(a)) lo = mid + 1
    else hi = mid
  }
  return lo
}

/**
 * The reveals and hides, in order, that change a target: a reveal of what shows (or is showing) does nothing, nor does
 * a hide of what is gone (or going), so each one of a kind after another of its kind is left out.
 */
const turnsOf = (events: ReadonlyArray<Vis>): ReadonlyArray<Vis> =>
  Array.filter(events, (ev, i) => ev.kind !== events[i - 1]?.kind)

/** How a target is at `time`, by its turns: hidden before its first if that is a reveal. */
export const seen = (turns: ReadonlyArray<Vis>, time: number): Seen => {
  const g = turns[countWhile(turns, (v) => !(v.start > time)) - 1]
  if (g === undefined) return turns[0]?.kind !== "reveal"
  if (time >= g.end) return g.kind === "reveal"
  const h = (time - g.start) / (g.end - g.start)
  return { vis: g, x: g.kind === "reveal" ? h : 1 - h }
}

/** In order of start, two at one time in the order given. */
export const byTurn = (a: Vis, b: Vis): number => a.start - b.start || a.order - b.order

/** The groups a mark sits in, innermost first, a loop cut where it closes. */
const chainOf = (byId: ReadonlyMap<string, Group>, m: Mark): ReadonlyArray<string> => {
  const out: Array<string> = []
  for (let g = m.group === undefined ? undefined : byId.get(m.group); g !== undefined && !out.includes(g.id);) {
    out.push(g.id)
    g = g.parent === undefined ? undefined : byId.get(g.parent)
  }
  return out
}

/** The turns of any of a mark's names (its id, its parts, the groups it sits in), in order; none when none has any. */
const marksTurns = (
  vis: ReadonlyMap<string, ReadonlyArray<Vis>>,
  m: Mark,
  chain: ReadonlyArray<string> | undefined
): ReadonlyArray<Vis> | undefined => {
  // A name's list is taken once: a box's id is often its part's key.
  const lists: Array<ReadonlyArray<Vis>> = []
  const add = (name: string | undefined) => {
    const evs = name === undefined ? undefined : vis.get(name)
    if (evs !== undefined && !lists.includes(evs)) lists.push(evs)
  }
  add(m.id)
  add(m.part)
  for (const p of m.parts ?? []) add(p)
  for (const g of chain ?? []) add(g)
  const first = lists[0]
  return first === undefined ? undefined : turnsOf(lists.length < 2 ? first : Array.flatten(lists).sort(byTurn))
}

/** What a scene's marks are to the reveals and hides: each mark's turns, by its place; and the groups they name. */
export interface Named {
  readonly lists: ReadonlyArray<ReadonlyArray<Vis> | undefined>
  readonly groups: ReadonlySet<string>
}

/** Each mark's turns, by its place in the scene, and the groups the events name; what a scene keeps while it shows. */
export const namedIn = (scene: Scene.Scene, vis: ReadonlyMap<string, ReadonlyArray<Vis>>): Named => {
  const named = scene.groups === undefined ? [] : Array.filter(scene.groups, (g) => vis.has(g.id))
  const byId = named.length === 0 ? undefined : new Map(Array.map(scene.groups ?? [], (g) => [g.id, g] as const))
  return {
    lists: Array.map(
      scene.marks,
      (m) => marksTurns(vis, m, byId === undefined || m.group === undefined ? undefined : chainOf(byId, m))
    ),
    groups: new Set(Array.map(named, (g) => g.id))
  }
}

const NONE: ReadonlyArray<Wrap> = []

/**
 * The scene with each target as its reveals and hides leave it at `time` (`named`, the scene's): gone, as drawn, or
 * on its way. Marks fade and lines draw one by one; a target that moves, or a group, is asked of `wraps` instead.
 */
export const visible = (
  scene: Scene.Scene,
  named: Named,
  time: number
): { readonly scene: Scene.Scene; readonly wraps: ReadonlyArray<Wrap> } => {
  const marks: Array<Mark> = []
  let wraps: Map<Vis, Wrap> | undefined
  for (let i = 0; i < scene.marks.length; i++) {
    const m = scene.marks[i]
    const turns = named.lists[i]
    if (m === undefined) continue
    // A mark no turn names shows as drawn.
    const s = turns === undefined || seen(turns, time)
    if (typeof s === "boolean") {
      if (s) marks.push(m)
      continue
    }
    const { vis: v, x } = s
    const held = v.entrance.kinetic || named.groups.has(v.name)
    if (held && wraps?.has(v) !== true) {
      wraps ??= new Map()
      wraps.set(v, { name: v.name, id: copyId(v.name, v.order), state: entering(v.entrance, x) })
    }
    if (v.entrance.draw && Scene.isLine(m)) {
      marks.push({ ...m, outline: Scene.trim(m.outline, 0, clamp01(v.entrance.ease(x))) })
      // A finish may give a surface a line of its own: it is told how far to draw it, and fades the rest itself, but for
      // what a group on its way already fades.
    } else if (v.entrance.draw && scene.finish !== undefined && !Scene.isText(m)) {
      marks.push({ ...m, drawn: clamp01(v.entrance.ease(x)), ...(held && { shown: 1 }) })
    } else marks.push(held ? m : faded(m, alphaOf(v.entrance, x)))
  }
  return { scene: { ...scene, marks }, wraps: wraps === undefined ? NONE : [...wraps.values()] }
}

/** Whether a state leaves a target as it is drawn, but for how much of its lines is. */
export const plain = (s: State): boolean =>
  s.pose === undefined && s.opacity >= 1 && s.blur <= 0 && (s.wipe === undefined || s.wipe.share >= 1)

const blurName = (radius: number) => copyId("", `blur-${radius}`)

/** The cut a wipe makes of `b` (a few px wider, so strokes on its edge show), `share` of it shown. */
const wiped = (b: Scene.Box, wipe: NonNullable<State["wipe"]>): Scene.ClipShape => {
  const x = b.x - 4
  const y = b.y - 4
  const w = b.width + 8
  const h = b.height + 8
  const s = wipe.share
  switch (wipe.direction) {
    case "right":
      return { _tag: "Rect", x, y, width: w * s, height: h }
    case "left":
      return { _tag: "Rect", x: x + w * (1 - s), y, width: w * s, height: h }
    case "down":
      return { _tag: "Rect", x, y, width: w, height: h * s }
    case "up":
      return { _tag: "Rect", x, y: y + h * (1 - s), width: w, height: h * s }
  }
}

/** A group made to hold a target: its pose, its opacity, its blur (by name) and its cut. */
const holder = (id: string, parent: Group | undefined, s: State, box: () => Scene.Box): Group => {
  const radius = Math.round(s.blur * 4) / 4
  return {
    id,
    ...(parent?.id !== undefined && { parent: parent.id }),
    ...(s.pose !== undefined && { pose: s.pose }),
    ...(s.opacity < 1 && { opacity: Math.max(0, s.opacity) }),
    ...(radius > 0 && { effect: blurName(radius) }),
    ...(s.wipe !== undefined && s.wipe.share < 1 && { clip: wiped(box(), s.wipe) })
  }
}

/** What wrapping has made so far: the scene, its groups by id, and the groups that hold each target now. */
interface Wrapping {
  current: Scene.Scene
  readonly groups: Map<string, Group>
  readonly outer: Map<string, ReadonlyArray<string>>
}

const idOf = (w: Wrap, k: number) => (k === 0 ? w.id : `${w.id}/${k}`)

/** Each group that holds a target now held in turn, in the same parent (a root's place in the world passed on). */
const wrapGroups = (at: Wrapping, w: Wrap, holders: ReadonlyArray<string>): ReadonlyArray<string> =>
  Array.map(holders, (id, k) => {
    const inner = at.groups.get(id)
    const parent = inner?.parent === undefined ? undefined : at.groups.get(inner.parent)
    const made = holder(idOf(w, k), parent, w.state, () => Scene.groupBounds(at.current, id))
    const root = inner !== undefined && inner.parent === undefined
    at.groups.set(
      made.id,
      root
        ? {
          ...made,
          ...(inner.space && { space: inner.space }),
          ...(inner.parallax !== undefined && { parallax: inner.parallax })
        }
        : made
    )
    if (inner !== undefined) at.groups.set(id, { ...inner, parent: made.id })
    at.current = { ...at.current, groups: [...at.groups.values()] }
    return made.id
  })

/** Marks by id or part held in a group made for them, one per group they sit in; none when the name picks none. */
const wrapMarks = (at: Wrapping, w: Wrap): ReadonlyArray<string> | undefined => {
  const picked = Array.filter(at.current.marks, (m) => answers(m, w.name))
  if (picked.length === 0) return undefined
  const parents = Array.dedupe(Array.map(picked, (m) => m.group))
  const into = new Map(Array.map(parents, (p, k) => [p, idOf(w, k)] as const))
  for (const [p, id] of into) {
    const marks = Array.filter(picked, (m) => m.group === p)
    at.groups.set(id, holder(id, p === undefined ? undefined : at.groups.get(p), w.state, () => Scene.bounds(marks)))
  }
  const chosen = new Set(picked)
  at.current = {
    ...at.current,
    groups: [...at.groups.values()],
    marks: Array.map(at.current.marks, (m) => (chosen.has(m) ? { ...m, group: into.get(m.group) ?? w.id } : m))
  }
  return [...into.values()]
}

/**
 * The scene with each target held in a group made for it, in order: a later one holds an earlier one. A target that
 * names nothing in the scene is left.
 */
export const wrapAll = (scene: Scene.Scene, list: ReadonlyArray<Wrap>): Scene.Scene => {
  if (list.length === 0) return scene
  const todo = Array.filter(list, (w) => !plain(w.state))
  if (todo.length === 0) return scene
  const at: Wrapping = {
    current: scene,
    groups: new Map(Array.map(scene.groups ?? [], (g) => [g.id, g] as const)),
    outer: new Map()
  }
  const blurs = new Set<number>()
  for (const w of todo) {
    const radius = Math.round(w.state.blur * 4) / 4
    if (radius > 0) blurs.add(radius)
    const known = at.outer.get(w.name) ?? (at.groups.has(w.name) ? [w.name] : undefined)
    const now = known === undefined ? wrapMarks(at, w) : wrapGroups(at, w, known)
    if (now !== undefined) at.outer.set(w.name, now)
  }
  if (blurs.size === 0) return at.current
  const effects = { ...at.current.defs?.effects }
  for (const r of blurs) effects[blurName(r)] = { _tag: "Blur", radius: r }
  return { ...at.current, defs: { ...at.current.defs, effects } }
}

/**
 * The scene drawn as `wrapAll` draws it, but by its marks' own transforms and opacities: what a transition starts from,
 * so each mark moves on to the next scene, which has no group made for it. What is blurred or cut stays in its group.
 */
export const laidAll = (scene: Scene.Scene, list: ReadonlyArray<Wrap>): Scene.Scene => {
  const held = wrapAll(scene, list)
  if (held === scene || Array.some(list, ({ state }) => state.blur > 0 || (state.wipe?.share ?? 1) < 1)) return held
  const placeOf = (drawn: Scene.Scene, m: Mark) =>
    Scene.worldTransform(drawn, { ...m, transform: undefined, pose: undefined })
  const marks = Array.map(scene.marks, (m, i) => {
    const as = held.marks[i] ?? m
    const [was, now] = [placeOf(scene, m), placeOf(held, as)]
    const [full, shown] = [Scene.effectiveOpacity(scene, m), Scene.effectiveOpacity(held, as)]
    const back = Geometry.invert(was)
    if (back === undefined || (shown === full && Array.every(now, (v, k) => v === was[k]))) return m
    const transform = Geometry.times(Geometry.times(back, now), m.transform ?? Geometry.ID)
    return faded({ ...m, transform }, full > 0 ? shown / full : 1)
  })
  return { ...scene, marks }
}

/** The scene with `trim` of the open lines of what a name picks drawn, and every other mark dimmed by `dim`. */
export const touched = (
  scene: Scene.Scene,
  picks: (m: Mark) => boolean,
  trim: number | undefined,
  dim: number
): Scene.Scene => {
  if (trim === undefined && dim <= 0) return scene
  return {
    ...scene,
    marks: Array.map(scene.marks, (m) => {
      if (!picks(m)) return dim > 0 ? faded(m, 1 - dim) : m
      return trim !== undefined && Scene.isLine(m) ? { ...m, outline: Scene.trim(m.outline, 0, clamp01(trim)) } : m
    })
  }
}

/** Whether a mark is picked by a name: its id, a part it shows, or a group it sits in. */
export const picker = (scene: Scene.Scene, name: string): (m: Mark) => boolean => {
  const isGroup = scene.groups !== undefined && Array.some(scene.groups, (g) => g.id === name)
  const byId = isGroup ? new Map(Array.map(scene.groups ?? [], (g) => [g.id, g] as const)) : undefined
  return (m) => answers(m, name) || (byId !== undefined && chainOf(byId, m).includes(name))
}

/** A scene with no camera: where its marks and points are among themselves. */
const unfilmed = /*#__PURE__*/ memoize((scene: Scene.Scene): Scene.Scene =>
  scene.camera === undefined ? scene : Struct.omit(scene, ["camera"])
)

/** The middle of what a name picks where it is drawn, the camera aside; none when nothing drawn answers to it. */
export const middleOf = (scene: Scene.Scene, name: string): Scene.Point | undefined =>
  Array.some(scene.marks, picker(scene, name))
    ? Geometry.center(Scene.boundsOf(unfilmed(scene), [name]))
    : undefined

/** A mark that is nothing but in a group: its map is the group's. */
const NOTHING: Mark = { _tag: "Rect", id: "", role: "decoration", x: 0, y: 0, width: 0, height: 0 }

/**
 * The scene with what a name picks moved so that its middle comes to a point: a mark itself, a group or a part of
 * several marks as one, held in a group made for it. Its middle is that of `drawn`, the scene before any step acts on
 * it (what only a step draws has its own), so what turns or is still hidden in it does not shift it.
 */
export const sentTo = (scene: Scene.Scene, drawn: Scene.Scene, name: string, to: Scene.Point): Scene.Scene => {
  const asDrawn = middleOf(drawn, name)
  const from = asDrawn ?? middleOf(scene, name)
  if (from === undefined) return scene
  const host = asDrawn === undefined ? scene : drawn
  const named = (m: Mark) => answers(m, name)
  const group = Option.getOrUndefined(Array.findFirst(host.groups ?? [], (g) => g.id === name))
  const outer = group === undefined ? Array.filter(host.marks, named)[0]?.group : group.parent
  // The group it sits in may be posed: how far it goes is told in there.
  const back = Geometry.invert(Scene.worldTransform(unfilmed(host), { ...NOTHING, group: outer }))
  const at = Geometry.apply(back, from)
  const goal = Geometry.apply(back, to)
  const by = { x: goal.x - at.x, y: goal.y - at.y }
  const marks = group === undefined ? Array.filter(scene.marks, named) : []
  if (marks.length === 1) {
    return { ...scene, marks: Array.map(scene.marks, (m) => (m === marks[0] ? Scene.move(m, by) : m)) }
  }
  const taken = new Set(Array.map(scene.groups ?? [], (g) => g.id))
  return wrapAll(scene, [{ name, id: freshCopyId(name, "path", taken), state: { ...REST, pose: by } }])
}
