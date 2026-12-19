/**
 * A scene checked as drawn, every group, pose and the camera applied: text over text, over lines or over another
 * part's shape (`overlapsOf`, which every draw reports); the lint (ids used twice, groups that loop or are missing,
 * see-through groups drawn in pieces, marks not finite or outside, small text and targets, text outside the safe area,
 * text contrast); and `legible`, which repaints the authored colours that words (4.5:1) or lines (3:1) cannot be read
 * on. No Schema and no Effect. Given a sink that takes `Observe.WIDE`, each tells what it checked and found in one wide
 * event (`scene/overlaps`, `scene/lint`, `scene/legible`), timed by the sink's clock.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as String from "effect/String"
import * as Color from "../../Color.ts"
import type * as Look from "../look/lookTypes.ts"
import * as Palettes from "../look/palettes.ts"
import { around, candidates } from "./hit.ts"
import { safeImageHref } from "./image.ts"
import { boxesOf, inFrame, sweepBehind } from "./index.ts"
import {
  allPoints,
  apply,
  boxed,
  boxOf,
  cornersOf,
  finite,
  flat,
  flatten,
  ID,
  inside,
  isOpen,
  loose,
  outlineOf,
  segmentsOf,
  textBox,
  times,
  transformBox
} from "./outline.ts"
import type * as Scene from "./sceneTypes.ts"
import { isBoxed, isEllipse, isIcon, isImage, isPath, isText, matchMark } from "./sceneTypes.ts"
import { cameraFor, groupsOf, placed, worldMatrix } from "./space.ts"

type Mark = Scene.Mark
type Point = Scene.Point
type Box = Scene.Box
type Group = Scene.Group

const overlaps = (a: Box, b: Box, s = 0.5) =>
  a.x < b.x + b.width - s && b.x < a.x + a.width - s && a.y < b.y + b.height - s && b.y < a.y + a.height - s

// pattern-exception: PAT-04 — whether two segments cross, for every pair of segments that may (bench: corpus draw 1.110 with effect/Number on this and the other per-call paths, 0.977 native, A/A 1.004)
/* oxlint-disable effecttsgo/prefer-effect-number */
const meets = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number) => {
  const den = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx)
  const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / den
  if (den === 0 || !(t >= 0 && t <= 1)) return false
  const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / den
  return u >= 0 && u <= 1
}
/* oxlint-enable effecttsgo/prefer-effect-number */

const SPAN = 32
const spans = /*#__PURE__*/ new WeakMap<ReadonlyArray<number>, ReadonlyArray<number>>()
const spansOf = (p: ReadonlyArray<number>): ReadonlyArray<number> => {
  const known = spans.get(p)
  if (known !== undefined) return known
  const out: Array<number> = []
  for (let i = 0; i < p.length; i += SPAN) {
    const q = p.slice(i, i + SPAN + 2)
    const x = Array.filter(q, (_, j) => j % 2 === 0)
    const y = Array.filter(q, (_, j) => j % 2 === 1)
    out.push(
      Number.ReducerMin.combineAll(x),
      Number.ReducerMin.combineAll(y),
      Number.ReducerMax.combineAll(x),
      Number.ReducerMax.combineAll(y)
    )
  }
  spans.set(p, out)
  return out
}

const crosses = (p: ReadonlyArray<number>, b: Box): boolean => {
  const x1 = b.x + b.width
  const y1 = b.y + b.height
  const s = spansOf(p)
  const miss = (ax: number, ay: number, bx: number, by: number) => bx < b.x || ax > x1 || by < b.y || ay > y1
  for (let i = 0; i + 1 < p.length; i += 2) {
    const k = (4 * i) / SPAN
    if (i % SPAN === 0 && miss(s[k] ?? NaN, s[k + 1] ?? NaN, s[k + 2] ?? NaN, s[k + 3] ?? NaN)) {
      i += SPAN - 2
      continue
    }
    const ax = p[i] ?? 0
    const ay = p[i + 1] ?? 0
    const bx = p[i + 2] ?? ax
    const by = p[i + 3] ?? ay
    if (miss(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by))) continue
    if (
      !miss(ax, ay, ax, ay) ||
      meets(ax, ay, bx, by, b.x, b.y, x1, y1) ||
      meets(ax, ay, bx, by, b.x, y1, x1, b.y)
    ) return true
  }
  return false
}

/** Whether a point lies in a mark, where its own shape tells (a box's or picture's, an ellipse, a closed path). */
const within = (m: Mark, at: Point): boolean | undefined => {
  if (m.transform !== undefined) return undefined
  if (isBoxed(m)) {
    const dx = Math.min(at.x - m.x, m.x + m.width - at.x)
    const dy = Math.min(at.y - m.y, m.y + m.height - at.y)
    return dx < 0 || dy < 0 ? false : dx >= (m.radius ?? 0) || dy >= (m.radius ?? 0) ? true : undefined
  }
  if (isEllipse(m)) {
    return m.rx > 0 && m.ry > 0 && ((at.x - m.cx) / m.rx) ** 2 + ((at.y - m.cy) / m.ry) ** 2 <= 1
  }
  if (!isPath(m)) return undefined
  const ray = (c: ReadonlyArray<number>) => {
    const b = boxOf(c)
    return b.y <= at.y + 1 && b.y + b.height >= at.y - 1 && b.x + b.width >= at.x - 1
  }
  return !isOpen(m.outline) && overlaps(boxOf(allPoints(m.outline)), around(at), -1) &&
    inside(flatten(m.outline, undefined, ray), m.outline.fillRule, at.x, at.y)
}

const center = (b: Box): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
const schemesOf = (palette: Scene.Scene["palette"]) =>
  Array.some(Record.values(palette), (s) => s.dark !== undefined) ? (["light", "dark"] as const) : (["light"] as const)

const filled = (f: string | undefined) => f !== undefined && f !== "none" && f !== "transparent"
/** Whether a point lies on a mark's area: by its box or shape when that tells, else by its drawn outline. */
const on = (m: Mark, at: Point) =>
  within(m, at) ?? (flat(m).closed && inside(flat(m).rings, flat(m).fillRule, at.x, at.y))
const yes = () => true
const no = () => false
/** Whether a mark's fill hides what is under it: any but words and pictures, whose colours are not one. */
const hides = /*#__PURE__*/ matchMark({ Rect: yes, Ellipse: yes, Path: yes, Icon: yes, Text: no, Image: no })
const covers = (m: Mark | undefined, at: Point) => m !== undefined && filled(m.paint?.fill) && hides(m) && on(m, at)
/**
 * Whether what shows at a point, of `under` in drawing order, has colours that are not known: an image, or a fill
 * that names one of `fills` (a gradient or a pattern), with no opaque fill of one colour drawn over it there.
 */
const pictured = (
  under: ReadonlyArray<Mark | undefined>,
  at: Point,
  fills: Readonly<Record<string, unknown>> | undefined
): boolean => {
  let seen = false
  for (const o of under) {
    if (o === undefined) continue
    const fill = o.paint?.fill
    if (isImage(o) || (fills !== undefined && fill !== undefined && Record.has(fills, fill))) seen ||= on(o, at)
    else if (seen && (o.paint?.opacity ?? 1) >= 1 && covers(o, at)) seen = false
  }
  return seen
}

/** The effects `names` names that the scene's defs lack. */
const undefinedEffects = (scene: Scene.Scene, names: string | ReadonlyArray<string>): ReadonlyArray<string> =>
  Array.filter(Array.ensure(names), (n) => scene.defs?.effects === undefined || !Record.has(scene.defs.effects, n))

/** What a mark names that no writer draws: a picture's address it refuses, effects the scene does not define. */
const checkNames = (out: Array<Problem.Problem>, scene: Scene.Scene, m: Mark): void => {
  if (isImage(m) && safeImageHref(m.href) === undefined) {
    report(out, "missing-image", m, `image ${m.id} has an address no writer loads; it draws as a placeholder`)
  }
  for (const e of m.paint?.effect === undefined ? [] : undefinedEffects(scene, m.paint.effect)) {
    report(out, "unknown-effect", m, `${m.id} names the effect ${e}, which the scene does not define`)
  }
}
/** Whether a mark's middle lies on one of `shapes`' fills. */
export const lies = (m: Mark, shapes: ReadonlyArray<Mark>): boolean =>
  Array.some(shapes, (o) => covers(o, center(loose(m))))

const GROUND: ReadonlySet<Scene.Role> = /*#__PURE__*/ new Set(["group", "lane", "grid", "axis", "edge"])
const body = (o: Mark) => filled(o.paint?.fill) && !GROUND.has(o.role) && o.part !== undefined
const groundOn = (under: ReadonlyArray<Mark>, colour: (c: string) => string) =>
  Array.reduce(under, colour("canvas"), (on, o) => {
    const fg = colour(o.paint?.fill ?? "canvas")
    if (Option.isNone(Color.rgba(on))) {
      const f = Color.rgba(fg)
      const alpha = o.paint?.opacity
      const op = alpha !== undefined && globalThis.Number.isFinite(alpha) ? alpha : 1
      return Option.isSome(f) && op * f.value[3] >= 1 ? fg : on
    }
    return Color.over(fg, on, o.paint?.opacity)
  })

/** Where words are tested for a shape under them, in quarters of the overlap: the middle, then the four corners. */
const PROBES: ReadonlyArray<readonly [number, number]> = [[2, 2], [1, 1], [3, 1], [1, 3], [3, 3]]

const shapesUnder = (scene: Scene.Scene, can: ReadonlyArray<number>) => {
  const marks = scene.marks
  const bodies: Array<number> = []
  const boxAt: Array<Box | undefined> = []
  for (let j = 0; j < can.length; j++) {
    const o = can[j] === 3 ? marks[j] : undefined
    if (o !== undefined) {
      bodies.push(j)
      boxAt[j] = loose(o)
    }
  }
  const middles = new Map<string, Point | undefined>()
  const middle = (part: string) => {
    if (!middles.has(part)) {
      const own = Array.map(Array.filter(marks, (k) => k.part === part && !isText(k)), (k) => loose(k))
      middles.set(part, own.length === 0 ? undefined : center(boxOf(cornersOf(own))))
    }
    return middles.get(part)
  }
  return (i: number, m: Scene.Text, b: Box, behind: ReadonlyArray<number>): Mark | undefined => {
    const ink: Box = { x: b.x + 0.05 * b.width, y: b.y + 0.2 * b.height, width: 0.9 * b.width, height: 0.6 * b.height }
    const pool = marks.length > 128 ? behind : bodies
    let found: Mark | undefined
    for (let t = 0; t < pool.length && (pool[t] ?? i) < i; t++) {
      const j = pool[t] ?? i
      const o = marks[j]
      const c = boxAt[j]
      if (o === undefined || c === undefined || o.part === m.part || !overlaps(ink, c, 0)) continue
      const own = (m.part === undefined ? undefined : middle(m.part)) ?? center(b)
      if (m.parts?.includes(o.part ?? "") === true || covers(o, own)) continue
      const rx = Math.max(ink.x, c.x)
      const ry = Math.max(ink.y, c.y)
      const rw = Math.min(ink.x + ink.width, c.x + c.width) - rx
      const rh = Math.min(ink.y + ink.height, c.y + c.height) - ry
      const hit = Array.some(PROBES, ([u, v]) => {
        const q = { x: rx + (u / 4) * rw, y: ry + (v / 4) * rh }
        return covers(o, q) &&
          !Array.some(
            behind,
            (h) => h > j && !(marks[h]?.role === "label" && marks[h]?.part === m.part) && covers(marks[h], q)
          )
      })
      if (hit) found = o
    }
    return found
  }
}

type Code = Problem.Problem["code"]
const report = (out: Array<Problem.Problem>, code: Code, m: Mark, message: string, more?: Partial<Problem.Problem>) =>
  out.push(Problem.make(code, m.part ? `/${m.part}` : "", message, more))

/** The text marks of a scene. */
const textsIn = (scene: Scene.Scene): number => Array.reduce(scene.marks, 0, (n, m) => (isText(m) ? n + 1 : n))

/**
 * One check told as a wide event: its unit, its time, `ok` when it found nothing, and what it checked (`fields`, made
 * for it and filled in here) with how many problems it found, in all (`findings`) and by code (`code.overlap`).
 */
/** Maximum located findings attached to one check wide event (keeps wide events bounded). */
const MAX_LOCATED_FINDINGS = 16

const tellCheck = (
  sink: Observe.Sink,
  unit: string,
  ms: number,
  problems: ReadonlyArray<Problem.Problem>,
  fields: Record<string, number | string>
): void => {
  fields["findings"] = problems.length
  let located = 0
  for (const p of problems) {
    const key = `code.${p.code}`
    const prev = fields[key]
    fields[key] = (typeof prev === "number" ? prev : 0) + 1
    if (p.at !== "" && located < MAX_LOCATED_FINDINGS) {
      fields[`finding.${located}.code`] = p.code
      fields[`finding.${located}.at`] = p.at
      fields[`finding.${located}.msg`] = p.message
      located++
    }
  }
  sink.emit({ _tag: "WideEvent", unit, ms, ok: problems.length === 0, fields })
}

const NO_BEHIND: ReadonlyArray<number> = []

const classifyMarks = (marks: ReadonlyArray<Mark>, large: boolean) => {
  const n = marks.length
  const can = new globalThis.Array<number>(n)
  const targets = large ? new Uint8Array(n) : new Uint8Array(0)
  const relevant = large ? new Uint8Array(n) : new Uint8Array(0)
  const lines = new globalThis.Array<Scene.Outline | undefined>(n)
  let hasText = false
  for (let i = 0; i < n; i++) {
    const o = marks[i]
    if (o === undefined) {
      can[i] = 0
    } else if (isText(o)) {
      can[i] = 1
      hasText = true
      if (large) {
        targets[i] = 1
        relevant[i] = 1
      }
    } else if (isPath(o) && isOpen(o.outline)) {
      can[i] = 2
      lines[i] = o.outline
      if (large) relevant[i] = 1
    } else {
      const isBody = body(o)
      can[i] = isBody ? 3 : 0
      if (large && (isBody || (!isImage(o) && filled(o.paint?.fill)))) relevant[i] = 1
    }
  }
  return { can, targets, relevant, lines, hasText }
}

/** The pairs of a text and a mark behind it an overlaps check looked at, counted while a sink takes its event. */
type Looked = { pairs: number }

/** Counts a text against each mark `behind` it, when the check is counted. */
const look = (looked: Looked | undefined, behind: ReadonlyArray<number>): void => {
  if (looked !== undefined) looked.pairs += behind.length
}

/**
 * Text over text, lines or another part's shape, the one check a draw reports (the pipeline's finish). Given a sink
 * that takes `Observe.WIDE`, one `scene/overlaps` event: the marks and texts checked, the pairs of a text and a mark
 * behind it looked at, and the overlaps found.
 */
export const overlapsOf = (authored: Scene.Scene, sink?: Observe.Sink): ReadonlyArray<Problem.Problem> => {
  if (sink === undefined || (sink.mask & Observe.WIDE) === 0) return overlapsIn(authored)
  const now = Observe.clockOf(sink)
  const t0 = now()
  const looked: Looked = { pairs: 0 }
  const out = overlapsIn(authored, looked)
  const ms = now() - t0
  tellCheck(sink, "scene/overlaps", ms, out, { marks: authored.marks.length, texts: textsIn(authored), ...looked })
  return out
}

/** `overlapsOf`'s work, counting the pairs it looks at into `looked` when given. */
const overlapsIn = (authored: Scene.Scene, looked?: Looked): ReadonlyArray<Problem.Problem> => {
  const sceneBoxes = boxesOf(authored)
  const { boxes, drawn: scene } = sceneBoxes
  const marks = scene.marks
  const n = marks.length
  const out: Array<Problem.Problem> = []
  const large = n > 128
  const { can, hasText, lines, relevant, targets } = classifyMarks(marks, large)
  if (!hasText) return out
  const hulls: Array<Box> = []
  const order = large ? NO_BEHIND : Array.map(marks, (_, i) => i)
  const swept = large ? sweepBehind(sceneBoxes, targets, relevant) : undefined
  const under = shapesUnder(scene, can)
  const box = (j: number, mark: Mark) => boxes[j] ?? boxed(mark)
  // A text passes; an open path (a line) where its control points' hull meets the text's box.
  const rough = (j: number, o: Mark, b: Box) => {
    const line = lines[j]
    return line === undefined || o.transform !== undefined || overlaps(b, hulls[j] ??= boxOf(allPoints(line)), -1)
  }
  for (let i = 0; i < n; i++) {
    const m = marks[i]
    if (!isText(m)) continue
    const b = box(i, m)
    if (!finite(b)) continue
    const centre = center(b)
    const behind = swept === undefined ? order.slice(0, i) : (swept.get(i) ?? NO_BEHIND)
    look(looked, behind)
    let top: number | undefined
    const over = () => (top ??= Option.getOrElse(
      Array.findLast(behind, (k) => covers(marks[k], centre)),
      () => -1
    ))
    for (const j of behind) {
      const o = marks[j]
      if (o === undefined || !(can[j] === 1 || can[j] === 2) || !rough(j, o, b) || !overlaps(b, box(j, o))) continue
      if (can[j] === 1) report(out, "overlap", m, `${m.id} overlaps the text ${o.id}`, { related: [o.id] })
      else if (Array.some(flat(o).rings, (r) => crosses(r.points, b)) && over() <= j) {
        report(out, "overlap", m, `${m.id} lies over the line ${o.id}`, { related: [o.id] })
      }
    }
    const shape = under(i, m, b, behind)
    if (shape !== undefined) {
      report(out, "overlap", m, `${m.id} lies over ${shape.id}, another part's`, { related: [shape.id] })
    }
  }
  return out
}

/**
 * The groups' parent loops, each once, keyed by its least id and walked up from it: one walk up from each group not yet
 * seen, stopping at the first seen, so every group is visited once (O(G)). A walk that stops on its own group closes a
 * loop; the groups on the way into it are not in it.
 */
const loopsOf = (byId: ReadonlyMap<string, Group>): ReadonlyMap<string, ReadonlyArray<string>> => {
  const parentOf = (g: Group) => (g.parent === undefined ? undefined : byId.get(g.parent))
  const walkOf = new Map<string, number>()
  const loops = new Map<string, ReadonlyArray<string>>()
  let walk = 0
  for (const start of byId.values()) {
    walk++
    let g: Group | undefined = start
    while (g !== undefined && !walkOf.has(g.id)) {
      walkOf.set(g.id, walk)
      g = parentOf(g)
    }
    if (g === undefined || walkOf.get(g.id) !== walk) continue
    let least: Group = g
    for (let p = parentOf(g); p !== undefined && p !== g; p = parentOf(p)) if (p.id < least.id) least = p
    const loop = [least.id]
    for (let p = parentOf(least); p !== undefined && p !== least; p = parentOf(p)) loop.push(p.id)
    loops.set(least.id, loop)
  }
  return loops
}

/** Groups by id, each id's first; with the ids used twice, the parents missing and the loops (once each) reported. */
const groupsById = (groups: ReadonlyArray<Group>, out: Array<Problem.Problem>): ReadonlyMap<string, Group> => {
  const byId = new Map<string, Group>()
  for (const g of groups) {
    if (byId.has(g.id)) out.push(Problem.make("duplicate-id", "", `group id ${g.id} is used twice`))
    else byId.set(g.id, g)
  }
  const loops = loopsOf(byId)
  for (const g of byId.values()) {
    if (g.parent !== undefined && !byId.has(g.parent)) {
      out.push(Problem.make("dangling-ref", "", `group ${g.id} names the parent ${g.parent}, which the scene lacks`))
    }
    const loop = loops.get(g.id)
    if (loop !== undefined) {
      const path = Array.join([...loop, g.id], " → ")
      out.push(Problem.make("cycle", "", `the groups ${path} loop: each is its own ancestor`, { related: loop }))
    }
  }
  return byId
}

/**
 * A scene's groups checked: ids used twice, parents and groups named but missing, parents that loop, and see-through
 * groups drawn in more than one run, where the runs overlap and each shows through the other.
 */
const groupsLint = (scene: Scene.Scene): ReadonlyArray<Problem.Problem> => {
  const groups = scene.groups ?? []
  if (groups.length === 0 && !Array.some(scene.marks, (m) => m.group !== undefined)) return []
  const out: Array<Problem.Problem> = []
  const byId = groupsById(groups, out)
  const missing = new Set<string>()
  const runs = new Map<string, { first: number; last: number; count: number }>()
  for (const [i, m] of scene.marks.entries()) {
    if (m.group !== undefined && !byId.has(m.group) && !missing.has(m.group)) {
      missing.add(m.group)
      report(out, "dangling-ref", m, `${m.id} names the group ${m.group}, which the scene lacks`)
    }
    for (const g of groupsOf(scene, m)) {
      const run = runs.get(g.id)
      if (run === undefined) runs.set(g.id, { first: i, last: i, count: 1 })
      else {
        run.last = i
        run.count = run.count + 1
      }
    }
  }
  for (const g of byId.values()) {
    for (const e of g.effect === undefined ? [] : undefinedEffects(scene, g.effect)) {
      out.push(
        Problem.make("unknown-effect", "", `group ${g.id} names the effect ${e}, which the scene does not define`)
      )
    }
    const run = runs.get(g.id)
    if ((g.opacity ?? 1) < 1 && run !== undefined && run.last - run.first + 1 > run.count) {
      out.push(Problem.make("split-group", "", `group ${g.id} is see-through and drawn in more than one run`))
    }
  }
  return out
}

/** What a lint asks beyond its defaults. */
export interface LintOptions {
  /** The smallest text it passes, in pixels as drawn (each map, the camera and the fit's scale applied): 11. */
  readonly minText?: number | undefined
  /** Where text must stay, in the scene's pixels: a frame's safe box, clear of a player's controls. */
  readonly safeArea?: Box | undefined
  /**
   * Subset of checks to run; omitted runs every check. Lets callers such as `Motion.audit` check only `small-text` and
   * `outside-safe-area` without running overlaps, contrast, or group validation.
   */
  readonly checks?:
    | ReadonlyArray<
      | "groups"
      | "ids"
      | "names"
      | "bounds"
      | "small-text"
      | "outside-safe-area"
      | "contrast"
      | "small-target"
      | "overlaps"
    >
    | undefined
  /** When true, text marks wholly outside the scene's frame `(0, 0, width, height)` are skipped. */
  readonly inFrame?: boolean | undefined
  /**
   * Where the lint says what it checked (`Observe.Sink`): when it takes `Observe.WIDE`, one `scene/lint` wide event
   * with the marks, texts and groups checked and the problems found by code. Absent, it says nothing.
   */
  readonly sink?: Observe.Sink | undefined
}

const holds = (outer: Box, b: Box) =>
  b.x >= outer.x - 0.5 && b.y >= outer.y - 0.5 && b.x + b.width <= outer.x + outer.width + 0.5 &&
  b.y + b.height <= outer.y + outer.height + 0.5

/**
 * A palette's own swatch for a token, never what a plain object inherits: a colour a model names `toString` or
 * `constructor` is no token, and is read as the CSS colour it fails to be.
 */
const own = (palette: Scene.Scene["palette"], token: string): Scene.Swatch | undefined =>
  Record.has(palette, token) ? palette[token] : undefined

const textWorldBox = (m: Scene.Text, t: Scene.Matrix | undefined): Box => {
  if (m.clip !== undefined) {
    const clean = t === m.transform && m.pose === undefined && m.group === undefined
      ? m
      : { ...m, transform: t, pose: undefined, group: undefined }
    return boxed(clean)
  }
  const raw = textBox(m)
  return t === undefined ? raw : transformBox(raw, t)
}

/** Fast path for `lint` when only `small-text` / `outside-safe-area` are requested: skips non-text marks and scene cloning. */
const textOnlyLint = (
  authored: Scene.Scene,
  minText: number,
  safe: Box | undefined,
  wantSmall: boolean,
  wantSafe: boolean,
  crop: boolean
): ReadonlyArray<Problem.Problem> => {
  const out: Array<Problem.Problem> = []
  const scale = authored.fit.scale
  const hasGroups = (authored.groups?.length ?? 0) > 0
  const cam = authored.camera
  for (const m of authored.marks) {
    if (!isText(m)) continue
    const t = !hasGroups && m.pose === undefined
      ? cam === undefined ? m.transform : m.transform === undefined ? cam : times(cam, m.transform)
      : worldMatrix(authored, m)
    const b = textWorldBox(m, t)
    if (!finite(b) || (crop && !inFrame(authored, b))) continue
    if (wantSmall) {
      const mat = t ?? ID
      const size = m.font.size * scale * Math.min(Math.hypot(mat[0], mat[1]), Math.hypot(mat[2], mat[3]))
      if (size < minText) report(out, "small-text", m, `${m.id} is ${size.toFixed(1)} px, under ${minText}`)
    }
    if (wantSafe && safe !== undefined && !holds(safe, b)) {
      report(out, "outside-safe-area", m, `${m.id} runs outside the safe area`)
    }
  }
  return out
}

interface LintFlags {
  readonly groups: boolean
  readonly ids: boolean
  readonly names: boolean
  readonly bounds: boolean
  readonly smallText: boolean
  readonly safeArea: boolean
  readonly contrast: boolean
  readonly smallTarget: boolean
  readonly overlaps: boolean
}

const lintFlags = (options: LintOptions): LintFlags => {
  const checks = options.checks === undefined ? undefined : new Set(options.checks)
  const has = (name: NonNullable<LintOptions["checks"]>[number]) => checks === undefined || checks.has(name)
  return {
    groups: has("groups"),
    ids: has("ids"),
    names: has("names"),
    bounds: has("bounds"),
    smallText: has("small-text"),
    safeArea: has("outside-safe-area") && options.safeArea !== undefined,
    contrast: has("contrast"),
    smallTarget: has("small-target"),
    overlaps: has("overlaps")
  }
}

const checkTextContrast = (
  out: Array<Problem.Problem>,
  scene: Scene.Scene,
  i: number,
  m: Scene.Text,
  b: Box,
  pictures: boolean,
  schemes: ReadonlyArray<"light" | "dark">
): void => {
  const colour = (token: string, scheme: "light" | "dark") => {
    const swatch = own(scene.palette, token)
    return swatch === undefined ? token : scheme === "dark" ? swatch.dark ?? swatch.light : swatch.light
  }
  const centre = center(b)
  const below = Array.flatMap(candidates(scene, b, 0), (k) => {
    const o = k < i ? scene.marks[k] : undefined
    return o === undefined ? [] : [o]
  })
  if (pictures && pictured(below, centre, scene.defs?.fills)) return
  const unders = Array.filter(below, (o) => covers(o, centre))
  for (const scheme of schemes) {
    const bg = groundOn(unders, (c) => colour(c, scheme))
    const fg = Color.over(colour(m.paint?.fill ?? "text", scheme), bg, m.paint?.opacity)
    const r = Option.getOrUndefined(Color.ratio(fg, bg))
    if (r !== undefined && r < 4.5) {
      report(out, "low-contrast", m, `${m.id} (${fg}) on ${bg} in ${scheme} is ${r.toFixed(2)}:1, under 4.5:1`, {
        expected: 4.5
      })
    }
  }
}

const roomyParts = (scene: Scene.Scene, boxes: ReadonlyArray<Box>): ReadonlySet<string> => {
  const roomy = new Set<string>()
  const scale = scene.fit.scale
  for (let i = 0; i < scene.marks.length; i++) {
    const m = scene.marks[i]
    if (m === undefined || m.role !== "node" || m.part === undefined || isText(m)) continue
    const b = boxes[i] ?? boxed(m)
    if (Math.min(b.width, b.height) * scale >= 24) roomy.add(m.part)
  }
  return roomy
}

const isTextOnly = (want: LintFlags): boolean =>
  !want.groups && !want.ids && !want.names && !want.bounds && !want.contrast && !want.smallTarget && !want.overlaps

interface LintCtx {
  readonly authored: Scene.Scene
  readonly scene: Scene.Scene
  readonly want: LintFlags
  readonly minText: number
  readonly safe: Box | undefined
  readonly crop: boolean
  readonly schemes: ReadonlyArray<"light" | "dark">
  readonly pictures: boolean
  readonly ids: Set<string>
  readonly roomy: ReadonlySet<string>
  readonly out: Array<Problem.Problem>
}

const checkLintText = (ctx: LintCtx, i: number, m: Scene.Text, b: Box): void => {
  if (ctx.crop && !inFrame(ctx.authored, b)) return
  if (ctx.want.smallText) {
    const t = m.transform ?? ID
    const size = m.font.size * ctx.scene.fit.scale * Math.min(Math.hypot(t[0], t[1]), Math.hypot(t[2], t[3]))
    if (size < ctx.minText) report(ctx.out, "small-text", m, `${m.id} is ${size.toFixed(1)} px, under ${ctx.minText}`)
  }
  if (ctx.want.safeArea && ctx.safe !== undefined && !holds(ctx.safe, b)) {
    report(ctx.out, "outside-safe-area", m, `${m.id} runs outside the safe area`)
  }
  if (ctx.want.contrast) checkTextContrast(ctx.out, ctx.scene, i, m, b, ctx.pictures, ctx.schemes)
}

const isOutside = (scene: Scene.Scene, b: Box): boolean =>
  b.x < -1 || b.y < -1 || b.x + b.width > scene.width + 1 || b.y + b.height > scene.height + 1

const isSmallTarget = (ctx: LintCtx, m: Mark, b: Box): boolean =>
  m.part !== undefined && (m.role === "handle" || (m.role === "node" && !ctx.roomy.has(m.part))) &&
  Math.min(b.width, b.height) * ctx.scene.fit.scale < 24

const checkLintMark = (ctx: LintCtx, i: number, m: Mark, b: Box): void => {
  const { authored, out, scene, want } = ctx
  if (want.ids) {
    if (ctx.ids.has(m.id)) report(out, "duplicate-id", m, `mark id ${m.id} is used twice`)
    ctx.ids.add(m.id)
  }
  if (want.names) checkNames(out, scene, m)
  if (!finite(b)) {
    if (want.bounds) report(out, "wrong-value", m, `mark ${m.id} has a number that is not finite`)
    return
  }
  if (want.bounds && isOutside(scene, b)) {
    const framed = authored.camera === undefined ||
      cameraFor(authored, groupsOf(authored, authored.marks[i] ?? m)[0]) === undefined
    if (framed) report(out, "wrong-value", m, `mark ${m.id} runs outside the scene`)
  }
  if (isText(m)) checkLintText(ctx, i, m, b)
  else if (want.smallTarget && isSmallTarget(ctx, m, b)) {
    report(out, "small-target", m, `${m.id} is under 24 px to press`)
  }
}

/**
 * Checks any scene as drawn: duplicate ids, groups that loop or are missing, see-through groups drawn in pieces,
 * non-finite or outside marks, overlaps, small text and targets, text outside the safe area, and text contrast.
 */
export const lint = (authored: Scene.Scene, options: LintOptions = {}): ReadonlyArray<Problem.Problem> => {
  const sink = options.sink
  if (sink === undefined || (sink.mask & Observe.WIDE) === 0) return lintOf(authored, options)
  const now = Observe.clockOf(sink)
  const t0 = now()
  const problems = lintOf(authored, options)
  const ms = now() - t0
  const groups = authored.groups?.length ?? 0
  tellCheck(sink, "scene/lint", ms, problems, { marks: authored.marks.length, texts: textsIn(authored), groups })
  return problems
}

/** `lint`'s work. */
const lintOf = (authored: Scene.Scene, options: LintOptions): ReadonlyArray<Problem.Problem> => {
  const minText = options.minText ?? 11
  const safe = options.safeArea
  const crop = options.inFrame === true
  const want = lintFlags(options)
  if (isTextOnly(want)) {
    return want.smallText || want.safeArea
      ? textOnlyLint(authored, minText, safe, want.smallText, want.safeArea, crop)
      : []
  }
  const { boxes, drawn: scene } = boxesOf(authored)
  const out: Array<Problem.Problem> = want.groups ? [...groupsLint(authored)] : []
  const ctx: LintCtx = {
    authored,
    scene,
    want,
    minText,
    safe,
    crop,
    schemes: want.contrast ? schemesOf(scene.palette) : [],
    pictures: want.contrast &&
      (scene.defs?.fills !== undefined || Array.some(scene.marks, isImage)),
    ids: new Set<string>(),
    roomy: want.smallTarget ? roomyParts(scene, boxes) : new Set<string>(),
    out
  }
  for (let i = 0; i < scene.marks.length; i++) {
    const m = scene.marks[i]
    if (m !== undefined) checkLintMark(ctx, i, m, boxes[i] ?? boxed(m))
  }
  return want.overlaps ? [...out, ...overlapsOf(scene)] : out
}

const spots = (m: Mark): { readonly line: boolean; readonly at: ReadonlyArray<Point> } | undefined => {
  const { fill, stroke, strokeWidth = 1 } = m.paint ?? {}
  const text = isText(m)
  if (
    text
      ? Array.every(m.lines, String.isEmpty)
      : isIcon(m) || isImage(m) || m.role === "grid" || !(strokeWidth > 0)
  ) return
  if (!text && (stroke === undefined || stroke === "none" || stroke === "canvas" || stroke === fill)) return
  if (text || filled(fill)) return { line: false, at: [center(loose(m))] }
  const o = outlineOf(m).contours[0] ?? { points: [], closed: false }
  const n = segmentsOf(o)
  const v = (k: number, j: number) => o.points[6 * k + j] ?? 0
  const mid = (k: number, d: number) => (v(k, d) + 3 * v(k, d + 2) + 3 * v(k, d + 4) + v(k, d + 6)) / 8
  const ks = Array.dedupe(Array.map([1, 3, 5], (t) => Math.floor((t * n) / 6)))
  return n < 1 ? undefined : { line: true, at: Array.map(ks, (k) => apply(m.transform, mid(k, 0), mid(k, 1))) }
}

/**
 * Words (4.5:1) and lines/borders (3:1) on authored colours (WCAG 1.4.3, 1.4.11), run in every draw's finish. Measured
 * where the marks are drawn; the colours chosen go back onto the marks as authored. Given a sink that takes
 * `Observe.WIDE`, one `scene/legible` event: the marks checked, those repainted, the colours added to the palette, and
 * the problems found.
 */
export const legible = (
  scene: Scene.Scene,
  look: Look.Look,
  sink?: Observe.Sink
): [Scene.Scene, Array<Problem.Problem>] => {
  if (sink === undefined || (sink.mask & Observe.WIDE) === 0) return legibleOf(scene, look)
  const now = Observe.clockOf(sink)
  const t0 = now()
  const done = legibleOf(scene, look)
  const ms = now() - t0
  const [out, problems] = done
  let repainted = 0
  if (out.marks !== scene.marks) {
    for (let i = 0; i < out.marks.length; i++) if (out.marks[i] !== scene.marks[i]) repainted++
  }
  const swatches = out.palette === scene.palette ? 0 : Record.size(out.palette) - Record.size(scene.palette)
  tellCheck(sink, "scene/legible", ms, problems, { marks: scene.marks.length, repainted, swatches })
  return done
}

/** `legible`'s work, on the scene as drawn when it is not already. */
const legibleOf = (scene: Scene.Scene, look: Look.Look): [Scene.Scene, Array<Problem.Problem>] => {
  const drawn = placed(scene)
  if (drawn !== scene) {
    const [out, problems] = legibleOf(drawn, look)
    if (out === drawn) return [scene, problems]
    const marks = Array.map(scene.marks, (m, i) => {
      const was = drawn.marks[i]?.paint
      const now = out.marks[i]?.paint
      return now === was || now === undefined ? m : { ...m, paint: { ...m.paint, fill: now.fill, stroke: now.stroke } }
    })
    return [{ ...scene, marks, palette: out.palette }, problems]
  }
  const named = (c: string | undefined, by = scene.palette) => c === undefined || c === "none" || Record.has(by, c)
  if (Array.every(scene.marks, (m) => named(m.paint?.fill) && named(m.paint?.stroke))) return [scene, []]
  const marks = [...scene.marks]
  const palette = { ...scene.palette }
  const said = new Set<string>()
  const problems: Array<Problem.Problem> = []
  const swatch = (c: string) => own(palette, c) ?? Palettes.swatchOf(look, c)
  const colour = (c: string, s?: string) => (s === "dark" ? swatch(c)?.dark : undefined) ?? swatch(c)?.light ?? c
  const schemes = schemesOf(palette)
  const pictures = scene.defs?.fills !== undefined || Array.some(scene.marks, isImage)
  const authored = Array.flatMap(
    scene.marks,
    (m, j) => isText(m) || named(m.paint?.fill) ? [] : [{ j, m, box: loose(m) }]
  )
  Array.forEach(scene.marks, (first, i) => {
    const m = marks[i] ?? first
    const mp = m.paint ?? {}
    const text = isText(m)
    const ink = text && mp.fill === "ink"
    const clearInk = () => {
      if (!ink) return
      marks[i] = { ...m, paint: { ...mp, fill: "text" } }
      if (!Record.has(palette, "text")) {
        const sw = swatch("text")
        if (sw !== undefined) palette["text"] = sw
      }
    }
    const c = text ? (ink ? "text" : mp.fill ?? "text") : mp.stroke ?? "none"
    const isLook = named(c, palette) && !ink
    const where = isLook && (authored[0]?.j ?? i) >= i ? undefined : spots(m)
    if (where === undefined) {
      clearInk()
      return
    }
    const box = loose(m)
    const behind = (q: Point) => Array.some(authored, (a) => a.j < i && overlaps(a.box, box, -1) && covers(a.m, q))
    if (isLook && !Array.some(where.at, behind)) {
      clearInk()
      return
    }
    // On a picture the ground is not known, so neither is the contrast.
    if (pictures && Array.some(where.at, (q) => pictured(Array.take(scene.marks, i), q, scene.defs?.fills))) {
      clearInk()
      return
    }
    const r = (mp.strokeWidth ?? 1) / 2 + 1
    const sides: ReadonlyArray<readonly [number, number]> = [[r, 0], [-r, 0], [0, r], [0, -r]]
    const onEdge = (o: Mark, q: Point) => Array.some(sides, ([dx, dy]) => !covers(o, { x: q.x + dx, y: q.y + dy }))
    const grounds = Array.map(where.at, (q) => {
      const under = Array.filter(
        Array.take(scene.marks, i),
        (o) => covers(o, q) && !(where.line && m.part !== undefined && o.part === m.part && onEdge(o, q))
      )
      return Array.map(schemes, (s) => groundOn(under, (k) => colour(k, s)))
    })
    // The lowest contrast of `k` over the grounds in scheme `s`, and that ground. A ground that is no colour has no
    // contrast to keep, so it scores NaN, which no floor passes; a colour that does not read is not judged (Infinity).
    const score = (k: string, s: number): readonly [number, string] => {
      let min = Infinity
      let bg = grounds[0]?.[s] ?? ""
      for (const g of grounds) {
        const on = g[s] ?? ""
        if (Option.isNone(Color.rgba(on))) return [NaN, on]
        const v = Option.getOrElse(Color.ratio(Color.over(colour(k, schemes[s]), on, mp.opacity), on), () => Infinity)
        if (v < min) {
          min = v
          bg = on
        }
      }
      return [min, bg]
    }
    const pick = () => {
      const floor = text ? 4.5 : 3
      const border = !text && !where.line && mp.fill !== undefined
      const short = (k: string, s: number) => !(score(k, s)[0] >= floor) && !(border && score(mp.fill ?? "", s)[0] >= 3)
      if (!ink && Array.every(schemes, (_, s) => !short(c, s))) return
      const tried = isLook || ink
        ? [c, ...(text ? ["text"] : ["edge", "strong"]), "textOnAccent", "#000000", "#ffffff"]
        : [c]
      // In each scheme the first colour tried that keeps the floor, else the one that comes closest.
      const best = (s: number) => Array.reduce(tried, c, (a, b) => (score(b, s)[0] > score(a, s)[0] ? b : a))
      const picks = Array.map(
        schemes,
        (_, s) => Option.getOrElse(Array.findFirst(tried, (t) => !short(t, s)), () => best(s))
      )
      const s = Option.getOrElse(Array.findFirstIndex(picks, (t, idx) => short(t, idx)), () => -1)
      const k = picks[s] ?? c
      const at = m.part ? `/${m.part}` : ""
      if (s >= 0 && !said.has(`${floor}${at}`)) {
        const [v, on] = score(k, s)
        report(
          problems,
          "low-contrast",
          m,
          `${m.id} (${k}) on ${on} in ${schemes[s]} is ${
            globalThis.Number.isNaN(v) ? "of no known contrast (the ground is no colour)" : `${v.toFixed(2)}:1`
          }, under ${floor}:1`
        )
        said.add(`${floor}${at}`)
      }
      return tried.length === 1 ? undefined : picks
    }
    const picks = pick()
    if (picks === undefined) return
    const paint = () => {
      const l = Array.headNonEmpty(picks)
      const d = Array.lastNonEmpty(picks)
      const light = colour(l, "light")
      const dark = colour(d, "dark")
      const token = l === d ? l : `ink-${String.replace(light + dark, /\W/g, "")}`
      if (!String.startsWith(token, "#") && !Record.has(palette, token)) {
        palette[token] = swatch(token) ?? { light, dark }
      }
      const rep = (x?: string) => (x === c ? token : x)
      const part = text ? undefined : m.part
      for (let j = i; j === i || (part !== undefined && marks[j]?.part === part); j++) {
        const o = marks[j]
        if (o === undefined || (j > i && (o.paint === undefined || isText(o)))) continue
        const p = o.paint ?? {}
        const fill = text ? token : j > i ? rep(p.fill) : p.fill
        marks[j] = { ...o, paint: { ...p, fill, ...(!text && { stroke: rep(p.stroke) }) } }
      }
    }
    paint()
  })
  return [{ ...scene, marks, palette }, problems]
}
