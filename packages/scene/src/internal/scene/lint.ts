/**
 * A scene checked as drawn, every group, pose and the camera applied: text over text, over lines or over another
 * part's shape (`overlapsOf`, which every draw reports); the lint (ids used twice, groups that loop or are missing,
 * see-through groups drawn in pieces, pictures, effects and colours no writer draws, marks not finite or outside, small
 * text and targets, text outside the safe area, text contrast). No Schema and no Effect. Given a sink that takes
 * `Observe.WIDE`, each tells what it checked and found in one wide event (`scene/overlaps`, `scene/lint`), timed by the
 * sink's clock.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Problem from "@effect-diagram/doc/Problem"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as String from "effect/String"
import * as Color from "../../Color.ts"
import { center, contains, overlaps, spot, union } from "../geometry/box.ts"
import { coloursIn, finished } from "./finish.ts"
import { covers, filled, groundAt, reading, schemesOf, shade, shown } from "./ground.ts"
import { isImage, isPath, isText } from "./guards.ts"
import { safeImageHref } from "./image.ts"
import { boxesOf, lookupOf, search } from "./marks.ts"
import { finite, flat, ID, isOpen, loose, meet } from "./outline.ts"
import { effectColours, fillColours } from "./scene.ts"
import type * as Scene from "./sceneTypes.ts"
import { cameraFor, groupsOf } from "./space.ts"

type Mark = Scene.Mark
type Point = Scene.Point
type Box = Scene.Box
type Found = Array<Problem.Problem>

/** Where a mark is said to be: at its part, or at the whole when it draws none. */
const placeOf = (m: Mark): string => m.part ? `/${m.part}` : ""

const report = (out: Found, code: Problem.Problem["code"], m: Mark, message: string, more?: Partial<Problem.Problem>) =>
  out.push(Problem.make(code, placeOf(m), message, more))

/** The most problems one event says the place of. */
const LOCATED = 16

/**
 * A check run, and told as one wide event when the sink takes them: its time, `ok` when it found nothing, what it
 * checked, how many problems it found in all and by code, and where the first of them are.
 */
export const told = <A extends { readonly problems: ReadonlyArray<Problem.Problem> }>(
  given: Observe.Sink | undefined,
  unit: string,
  run: () => A,
  checked: (a: A) => Readonly<Record<string, number>>
): A => {
  const sink = Observe.taking(given, Observe.WIDE)
  if (sink === undefined) return run()
  const now = Observe.clockOf(sink)
  const t0 = now()
  const out = run()
  const ms = now() - t0
  const fields: Record<string, number | string> = { ...checked(out), findings: out.problems.length }
  for (const { code } of out.problems) fields[`code.${code}`] = Array.countBy(out.problems, (p) => p.code === code)
  Array.forEach(Array.take(Array.filter(out.problems, (p) => p.at !== ""), LOCATED), ({ at, code, message }, i) => {
    Object.assign(fields, { [`finding.${i}.code`]: code, [`finding.${i}.at`]: at, [`finding.${i}.msg`]: message })
  })
  sink.emit({ _tag: "WideEvent", unit, ms, ok: out.problems.length === 0, fields })
  return out
}

const texts = (scene: Scene.Scene): number => Array.countBy(scene.marks, isText)

// ── What is where ────────────────────────────────────────────────────────────

/** The stretch of a side, as shares of its length, where one coordinate is from 0 to `size`: none ends before it starts. */
const stretch = (from: number, by: number, size: number): readonly [start: number, end: number] => {
  if (by === 0) return Number.between(from, { minimum: 0, maximum: size }) ? [0, 1] : [1, 0]
  const a = -from / by
  const b = (size - from) / by
  return a < b ? [a, b] : [b, a]
}

/** Whether a polyline passes through a box: some side of it, none wholly to one side of the box, has a stretch inside. */
const crosses = (p: ReadonlyArray<number>, { height, width, x, y }: Box): boolean => {
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ax = (p[i] ?? 0) - x
    const ay = (p[i + 1] ?? 0) - y
    const bx = (p[i + 2] ?? 0) - x
    const by = (p[i + 3] ?? 0) - y
    if ((ax < 0 && bx < 0) || (ay < 0 && by < 0) || (ax > width && bx > width) || (ay > height && by > height)) continue
    const across = stretch(ax, bx - ax, width)
    const down = stretch(ay, by - ay, height)
    if (Math.max(0, across[0], down[0]) <= Math.min(1, across[1], down[1])) return true
  }
  return false
}

// ── Overlaps ─────────────────────────────────────────────────────────────────

const GROUND: ReadonlySet<Scene.Role> = /*#__PURE__*/ new Set(["group", "lane", "grid", "axis", "edge"])

/** Where words are tested for a shape under them, as shares of the overlap: the middle, then towards each corner. */
const PROBES = [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]] as const

/** Finds the topmost shape of another part that shows under a text's words, and is not what the text's part sits on. */
const shapeUnder = (marks: ReadonlyArray<Mark>) => {
  const middles = new Map<string | undefined, Point | undefined>([[undefined, undefined]])
  const middle = (part: string | undefined) => {
    if (!middles.has(part)) {
      const all = union(Array.map(Array.filter(marks, (k) => k.part === part && !isText(k)), loose))
      middles.set(part, all === undefined ? undefined : center(all))
    }
    return middles.get(part)
  }
  return (m: Scene.Text, b: Box, behind: ReadonlyArray<number>): Mark | undefined => {
    const ink = { x: b.x + 0.05 * b.width, y: b.y + 0.2 * b.height, width: 0.9 * b.width, height: 0.6 * b.height }
    const found = Array.findLast(behind, (j) => {
      const o = marks[j]
      if (o?.part === undefined || o.part === m.part || GROUND.has(o.role) || !filled(o.paint?.fill)) return false
      const box = loose(o)
      if (!overlaps(ink, box) || m.parts?.includes(o.part) || covers(o, middle(m.part) ?? center(b))) return false
      const both = meet(ink, box)
      const hidden = (q: Point) =>
        Array.some(
          behind,
          (h) => h > j && !(marks[h]?.role === "label" && marks[h]?.part === m.part) && covers(marks[h], q)
        )
      return Array.some(PROBES, ([u, v]) => covers(o, spot(both, u, v)) && !hidden(spot(both, u, v)))
    })
    return Option.getOrUndefined(Option.flatMap(found, (j) => Array.get(marks, j)))
  }
}

/** `overlapsOf`'s work: the problems, and how many pairs of a text and a mark behind it have boxes that meet. */
const overlapsIn = (authored: Scene.Scene) => {
  const { boxes, drawn: { marks } } = boxesOf(authored)
  const problems: Found = []
  const under = shapeUnder(marks)
  let pairs = 0
  for (const [i, m] of marks.entries()) {
    const b = boxes[i]
    if (!isText(m) || b === undefined || !finite(b)) continue
    const behind = Array.filter(search(authored, b), (j) => j < i)
    pairs += behind.length
    for (const j of behind) {
      const o = marks[j]
      if (o === undefined || !overlaps(b, boxes[j] ?? b, 0.5)) continue
      if (isText(o)) report(problems, "overlap", m, `${m.id} overlaps the text ${o.id}`, { related: [o.id] })
      else if (
        isPath(o) && isOpen(o.outline) && Array.some(flat(o).rings, (r) => crosses(r.points, b)) &&
        !Array.some(behind, (k) => k > j && covers(marks[k], center(b)))
      ) report(problems, "overlap", m, `${m.id} lies over the line ${o.id}`, { related: [o.id] })
    }
    const shape = under(m, b, behind)
    if (shape === undefined) continue
    report(problems, "overlap", m, `${m.id} lies over ${shape.id}, another part's`, { related: [shape.id] })
  }
  return { problems, pairs }
}

/**
 * Text over text, lines or another part's shape, the one check a draw reports (the pipeline's finish). Given a sink
 * that takes `Observe.WIDE`, one `scene/overlaps` event: the marks and texts checked, the pairs of a text and a mark
 * behind it whose boxes meet, and the overlaps found.
 */
export const overlapsOf = (scene: Scene.Scene, sink?: Observe.Sink): ReadonlyArray<Problem.Problem> =>
  told(sink, "scene/overlaps", () => overlapsIn(scene), ({ pairs }) => ({
    marks: scene.marks.length,
    texts: texts(scene),
    pairs
  })).problems

// ── Groups ───────────────────────────────────────────────────────────────────

/** The effects named that the scene's defs lack. */
const lacking = (scene: Scene.Scene, names: string | ReadonlyArray<string> = []): ReadonlyArray<string> =>
  Array.filter(Array.ensure(names), (n) => !Record.has(scene.defs?.effects ?? {}, n))

/** A group's parents up to it again, itself first; none when it is in no loop, or not the least id of its loop. */
const loopOf = (byId: ReadonlyMap<string, Scene.Group>, g: Scene.Group): ReadonlyArray<string> | undefined => {
  const loop = [g.id]
  let up = g.parent
  while (up !== undefined && up > g.id && loop.length < byId.size) {
    loop.push(up)
    up = byId.get(up)?.parent
  }
  return up === g.id ? loop : undefined
}

/**
 * A scene's groups checked: ids used twice, parents and groups named but missing, parents that loop, and see-through
 * groups drawn in more than one run, where the runs overlap and each shows through the other.
 */
const groupsLint = (scene: Scene.Scene): Found => {
  const out: Found = []
  const say = (code: Problem.Problem["code"], message: string, more?: Partial<Problem.Problem>) =>
    out.push(Problem.make(code, "", message, more))
  const byId = new Map<string, Scene.Group>()
  for (const g of scene.groups ?? []) {
    if (byId.has(g.id)) say("duplicate-id", `group id ${g.id} is used twice`)
    else byId.set(g.id, g)
  }
  for (const g of byId.values()) {
    if (g.parent !== undefined && !byId.has(g.parent)) {
      say("dangling-ref", `group ${g.id} names the parent ${g.parent}, which the scene lacks`)
    }
    const loop = loopOf(byId, g)
    if (loop === undefined) continue
    const path = Array.join([...loop, g.id], " → ")
    say("cycle", `the groups ${path} loop: each is its own ancestor`, { related: loop })
  }
  const named = Array.filter(scene.marks, (m) => m.group !== undefined && !byId.has(m.group))
  for (const m of Array.dedupeWith(named, (a, b) => a.group === b.group)) {
    report(out, "dangling-ref", m, `${m.id} names the group ${m.group}, which the scene lacks`)
  }
  for (const g of byId.values()) {
    for (const e of lacking(scene, g.effect)) {
      say("unknown-effect", `group ${g.id} names the effect ${e}, which the scene does not define`)
    }
    const at = lookupOf(scene).byGroup.get(g.id) ?? []
    if ((g.opacity ?? 1) < 1 && (at.at(-1) ?? 0) - (at[0] ?? 0) >= at.length && at.length > 0) {
      say("split-group", `group ${g.id} is see-through and drawn in more than one run`)
    }
  }
  return out
}

// ── The lint ─────────────────────────────────────────────────────────────────

/** A check of the lint, by name. */
export type LintCheck = "groups" | "overlaps" | keyof typeof OF_MARKS | keyof typeof OF_TEXTS

/** What a lint asks beyond its defaults. */
export interface LintOptions {
  /** The smallest text it passes, in pixels as drawn (each map, the camera and the fit's scale applied): 11. */
  readonly minText?: number | undefined
  /** Where text must stay, in the scene's pixels: a frame's safe box, clear of a player's controls. */
  readonly safeArea?: Box | undefined
  /** The checks to run (`Motion.audit` runs two of them on each frame); every one unless given. */
  readonly checks?: ReadonlyArray<LintCheck> | undefined
  /** When true, text marks wholly outside the scene's frame `(0, 0, width, height)` are skipped. */
  readonly inFrame?: boolean | undefined
  /**
   * Where the lint says what it checked (`Observe.Sink`): when it takes `Observe.WIDE`, one `scene/lint` wide event
   * with the marks, texts and groups checked and the problems found by code. Absent, it says nothing.
   */
  readonly sink?: Observe.Sink | undefined
}

/** What a check reads: the scene as authored and as drawn, what the lint asks, and where problems go. */
interface Checked {
  readonly authored: Scene.Scene
  readonly drawn: Scene.Scene
  readonly boxes: ReadonlyArray<Box>
  readonly out: Found
  readonly minText: number
  readonly safeArea: Box | undefined
}

/** Whether a box is large enough to press, as the scene is shown. */
const roomy = (b: Box, scene: Scene.Scene): boolean => Math.min(b.width, b.height) * scene.fit.scale >= 24

/**
 * What paints though no colour is read from it: `none`, the page's own colour, and a call only a browser works out
 * (`var(--ink)`, `color-mix(…)`), of the characters a writer passes on. A `url(…)` is none: writers drop it.
 */
const PASSED =
  /^(?:none|currentcolor|inherit|initial|unset|revert|(?!.*(?:url|expression)\s*\()[a-z-]+\([\w#%(),./ +-]+\))$/i

/**
 * Says each colour named that no writer draws, with the name nearest it: a shape filled with one is black, and a line of
 * one is not drawn. First those of the scene's defs, then of each mark it is given.
 */
const coloursLint = ({ drawn: { defs, finish, palette }, out }: Checked) => {
  const say = (at: string, whose: string, colour: string, names: Readonly<Record<string, unknown>>) => {
    if (Record.has(names, colour) || PASSED.test(colour) || Option.isSome(Color.rgba(colour))) return
    const near = Option.toArray(Problem.suggest(colour, [...Record.keys(names), ...Color.names()]))
    const guess = Array.join(Array.map(near, (name) => `; the nearest is ${name}`), "")
    const message = `${whose} ${colour} is neither a colour of the scene nor a CSS colour${guess}`
    out.push(Problem.make("wrong-value", at, message, {
      severity: "warning",
      ...(near.length > 0 && { expected: near })
    }))
  }
  const defined = ({ effects = {}, fills = {} }: Scene.Defs, names: Scene.Scene["palette"]) => {
    for (const [name, def] of Record.toEntries(fills)) {
      for (const colour of Array.dedupe(fillColours(def))) say("", `the fill ${name}'s colour`, colour, names)
    }
    for (const [name, def] of Record.toEntries(effects)) {
      for (const colour of Array.dedupe(effectColours(def))) say("", `the effect ${name}'s colour`, colour, names)
    }
  }
  defined(defs ?? {}, palette)
  const names = { ...palette, ...defs?.fills }
  if (finish !== undefined) {
    const own = { ...palette, ...finish.colors }
    defined(finish.defs ?? {}, own)
    const all = { ...own, ...names, ...finish.defs?.fills }
    for (const [where, colour] of coloursIn(finish)) say("", `the finish's ${where}`, colour, all)
  }
  return (m: Mark) => {
    for (const property of ["fill", "stroke"] as const) {
      const colour = m.paint?.[property]
      if (colour !== undefined) say(placeOf(m), `${m.id}'s ${property}`, colour, names)
    }
    const pieces = isText(m) ? Array.flatten(m.pieces ?? []) : []
    for (const colour of Array.dedupe(Array.flatMap(pieces, (piece) => Array.fromNullishOr(piece.fill)))) {
      if (colour !== m.paint?.fill) say(placeOf(m), `${m.id}'s fill`, colour, names)
    }
  }
}

/**
 * Says each material the look's finish has no row for, of a mark or of what its words are said to stand on: it is
 * painted as any other surface, or its line as any other.
 */
const materialsLint = ({ drawn: { finish, palette }, out }: Checked) => {
  const rows = { ...finish?.surfaces, ...finish?.line.of }
  const say = (m: Mark, says: string, of: string | undefined, known: Readonly<Record<string, unknown>>) => {
    if (finish === undefined || of === undefined || !filled(of)) return
    if (Record.has(known, of) || Record.has(palette, of)) return
    const near = Option.toArray(Problem.suggest(of, Record.keys(known)))
    const guess = Array.join(Array.map(near, (name) => `; the nearest is ${name}`), "")
    report(out, "wrong-value", m, `${m.id} ${says} ${of}, which the look's finish has no row for${guess}`, {
      severity: "warning",
      ...(near.length > 0 && { expected: near })
    })
  }
  return (m: Mark) => {
    say(m, "is made of", m.made?.of, rows)
    const on = Predicate.isString(m.on) ? { of: m.on } : m.on
    // What a repaint found is a surface of the drawing's, which says it itself.
    if (on?.found !== true) say(m, "stands on", on?.of, { ...rows, ...finish?.words?.on })
  }
}

/** The checks of every mark, each given its box as drawn and its place in the scene's order. */
const OF_MARKS = {
  ids: ({ out }: Checked) => {
    const seen = new Set<string>()
    return (m: Mark) => {
      if (seen.has(m.id)) report(out, "duplicate-id", m, `mark id ${m.id} is used twice`)
      seen.add(m.id)
    }
  },
  /** What is named that no writer draws: a picture's address it refuses, effects the scene does not define, colours. */
  names: (checked: Checked) => {
    const { drawn, out } = checked
    const colours = coloursLint(checked)
    const unmade = materialsLint(checked)
    return (m: Mark) => {
      if (isImage(m) && safeImageHref(m.href) === undefined) {
        report(out, "missing-image", m, `image ${m.id} has an address no writer loads; it draws as a placeholder`)
      }
      for (const e of lacking(drawn, m.paint?.effect)) {
        report(out, "unknown-effect", m, `${m.id} names the effect ${e}, which the scene does not define`)
      }
      colours(m)
      unmade(m)
    }
  },
  /** A mark that is not all numbers, or runs outside the scene where no camera frames it. */
  bounds: ({ authored, drawn, out }: Checked) => (m: Mark, b: Box, i: number) => {
    if (!finite(b)) report(out, "wrong-value", m, `mark ${m.id} has a number that is not finite`)
    else if (
      !contains({ x: 0, y: 0, width: drawn.width, height: drawn.height }, b, 1) &&
      cameraFor(authored, groupsOf(authored, authored.marks[i] ?? m)[0]) === undefined
    ) report(out, "wrong-value", m, `mark ${m.id} runs outside the scene`)
  },
  /** What is pressed: a handle, or a part's node when none of the part's is large enough. */
  "small-target": ({ boxes, drawn, out }: Checked) => {
    const isNode = (m: Mark) => m.role === "node" && m.part !== undefined && !isText(m)
    const eased = new Set(
      Array.map(Array.filter(drawn.marks, (m, i) => isNode(m) && roomy(boxes[i] ?? NONE, drawn)), (m) => m.part)
    )
    return (m: Mark, b: Box) => {
      if (m.part === undefined || isText(m) || !(m.role === "handle" || (isNode(m) && !eased.has(m.part)))) return
      if (finite(b) && !roomy(b, drawn)) report(out, "small-target", m, `${m.id} is under 24 px to press`)
    }
  }
} as const

const NONE: Box = { x: 0, y: 0, width: 0, height: 0 }

/** What a text's words are set in, each value once: its `own`, or what each piece of it that shows anything takes. */
const setIn = <A>(m: Scene.Text, own: A, of: (piece: Text.Piece) => A | undefined): ReadonlyArray<A> => {
  if (m.pieces === undefined) return [own]
  const shows = Array.filter(Array.flatten(m.pieces), (piece) => String.isNonEmpty(String.trim(piece.text)))
  return Array.dedupe(Array.map(shows, (piece) => of(piece) ?? own))
}

/** The checks of each text whose box is all numbers. */
const OF_TEXTS = {
  "small-text": ({ drawn, minText, out }: Checked) => (m: Scene.Text) => {
    const t = m.transform ?? ID
    const least = Number.ReducerMin.combineAll(setIn(m, m.font.size, (piece) => piece.font?.size))
    const size = least * drawn.fit.scale * Math.min(Math.hypot(t[0], t[1]), Math.hypot(t[2], t[3]))
    if (size < minText) report(out, "small-text", m, `${m.id} is ${size.toFixed(1)} px, under ${minText}`)
  },
  "outside-safe-area": ({ out, safeArea }: Checked) => (m: Scene.Text, b: Box) => {
    if (safeArea !== undefined && !contains(safeArea, b, 0.5)) {
      report(out, "outside-safe-area", m, `${m.id} runs outside the safe area`)
    }
  },
  /** Words under 4.5:1 on what shows behind their middle; on a picture the ground is not known, nor is the contrast. */
  contrast: ({ authored, drawn, out }: Checked) => {
    const schemes = schemesOf(drawn.palette)
    return (m: Scene.Text, b: Box, i: number) => {
      const ground = Option.getOrUndefined(groundAt(authored, i, center(b)))
      const fills = setIn(m, m.paint?.fill ?? "text", (piece) => piece.fill)
      for (const scheme of ground === undefined ? [] : schemes) {
        const colour = (name: string) => shade(Option.getOrUndefined(Record.get(drawn.palette, name)), name, scheme)
        const behind = shown(ground ?? [], colour)
        for (const fill of fills) {
          const { ink, on, ratio } = reading(colour(fill), behind, m.paint?.opacity)
          if (!(ratio < 4.5)) continue
          const message = `${m.id} (${ink}) on ${on} in ${scheme} is ${ratio.toFixed(2)}:1, under 4.5:1`
          report(out, "low-contrast", m, message, { expected: 4.5 })
        }
      }
    }
  }
} as const

const lintIn = (authored: Scene.Scene, o: LintOptions): Found => {
  // Words are read as they will be written: in a finish's own colours, on what it makes of what is behind them.
  const last = authored.finish !== undefined
  const wanted = (name: string) => o.checks === undefined || Array.contains<string>(o.checks, name)
  const asked = (name: string) => wanted(name) && !(last && name === "contrast")
  const { boxes, drawn } = boxesOf(authored)
  const out = asked("groups") ? groupsLint(authored) : []
  const checked: Checked = { authored, drawn, boxes, out, minText: o.minText ?? 11, safeArea: o.safeArea }
  const ofMarks = Array.map(Record.values(Record.filter(OF_MARKS, (_, name) => asked(name))), (check) => check(checked))
  const ofTexts = Array.map(Record.values(Record.filter(OF_TEXTS, (_, name) => asked(name))), (check) => check(checked))
  const frame = { x: 0, y: 0, width: drawn.width, height: drawn.height }
  for (const [i, m] of drawn.marks.entries()) {
    const b = boxes[i] ?? NONE
    for (const check of ofMarks) check(m, b, i)
    if (!isText(m) || !finite(b) || (o.inFrame === true && !overlaps(frame, b))) continue
    for (const check of ofTexts) check(m, b, i)
  }
  if (last && wanted("contrast")) out.push(...lintIn(finished(authored), { ...o, checks: ["contrast"] }))
  return asked("overlaps") ? [...out, ...overlapsIn(authored).problems] : out
}

/**
 * Checks any scene as drawn: duplicate ids, groups that loop or are missing, see-through groups drawn in pieces,
 * pictures, effects and colours no writer draws, non-finite or outside marks, overlaps, small text and targets, text
 * outside the safe area, and text contrast.
 */
export const lint = (scene: Scene.Scene, options: LintOptions = {}): ReadonlyArray<Problem.Problem> =>
  told(options.sink, "scene/lint", () => ({ problems: lintIn(scene, options) }), () => ({
    marks: scene.marks.length,
    texts: texts(scene),
    groups: scene.groups?.length ?? 0
  })).problems
