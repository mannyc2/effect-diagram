/**
 * A graph's measuring: `prepare`, which measures every
 * label once, sizes each node (`measureNodes`), expands the author's rules to part keys, and builds the engine's graph; and `needs`, what the measured graph needs before layout, for a form's `needs`
 * (`Fit.Form.needs`), against the layered engine's least width (`Layout.leastWidth`).
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import { pipe } from "effect/Function"
import * as Number from "effect/Number"
import * as String from "effect/String"
import type * as Fit from "../../Fit.ts"
import type { Words } from "../../kit/Sheet.ts"
import type { DrawAttempt } from "../run/diagramTypes.ts"
import { dense } from "./density.ts"
import { fontOf, marginOf } from "./draw.ts"
import { icon, own, parse } from "./graphGeometry.ts"
import { measureNodes } from "./graphNode.ts"
import type { GroupSpec, Spec } from "./graphSpec.ts"
import { misnamed, targetsOf } from "./rules.ts"

/** A marker of markdown emphasis: a text without one has nothing for `plain` to take out. */
const MARKER = /[*_]/

/**
 * Markdown emphasis as the words it marks: the drawing shows the text, not the markers. Every label measured comes
 * through here, most with no marker, so they skip the replaces: two stars, two underscores (inside single ones too),
 * then one of either. A run of underscores alone, a blank to fill in, stays.
 */
const plain = (s: string) =>
  !MARKER.test(s)
    ? s
    : pipe(
      String.replace(s, /\*\*(.+?)\*\*/g, "$1"),
      String.replace(/(^|[\s(*])__(?!_+(?:$|[\s).,!?:;*]))(\S(?:.*?\S)??)__(?=$|[\s).,!?:;*])/g, "$1$2"),
      String.replace(/(^|[\s(])(?!_{2,}(?:$|[\s).,!?:;]))([*_])(\S(?:.*?\S)??)\2(?=$|[\s).,!?:;])/g, "$1$3")
    )

/** A part key's collection: `nodes` in `nodes/review`. */
const coll = (key: string): string => Array.headNonEmpty(String.split(key, "/"))

/**
 * The groups, each in a group that is not in it, as a draft may have it: of groups round one another, the first is
 * inside none, as the engines have it.
 */
const unringed = (groups: ReadonlyArray<GroupSpec>): ReadonlyArray<GroupSpec> => {
  const up = new Map<string, string>()
  for (const { key, parent } of Array.reverse(groups)) {
    let around = parent
    while (around !== undefined && around !== key) around = up.get(around)
    if (parent !== undefined && around === undefined) up.set(key, parent)
  }
  return Array.map(groups, (g) => ({ ...g, parent: up.get(g.key) }))
}

/**
 * The stacked form's order. Each level of groups is laid out on its own, so it is each level's members along its
 * lines (a line to a part inside a member, to that member), a group followed by its own.
 */
const stackOrder = (spec: Spec): Array<string> => {
  const parentOf = new Map([
    ...Array.map(spec.nodes, (n) => [n.key, n.group] as const),
    ...Array.map(spec.groups, (g) => [g.key, g.parent] as const)
  ])
  const memberOf = (x: string, at: string | undefined): string | undefined => {
    for (let y: string | undefined = x, n = 0; y !== undefined && n <= parentOf.size; y = parentOf.get(y), n++) {
      if (parentOf.get(y) === at) return y
    }
    return undefined
  }
  const along = (at: string | undefined): Array<string> => {
    const members = Array.filter([...parentOf.keys()], (k) => parentOf.get(k) === at)
    const edges = Array.flatMap(spec.edges, (e) => {
      const from = memberOf(e.from, at)
      const to = memberOf(e.to, at)
      return from === undefined || to === undefined || from === to ? [] : [{ id: e.key, from, to }]
    })
    return Array.flatMap(
      Layout.flowOrder(Array.map(members, (id) => ({ id })), edges),
      (k) => (Array.some(spec.groups, (g) => g.key === k) ? [k, ...along(k)] : [k])
    )
  }
  return along(undefined)
}

/**
 * Each part's centre in the last scene (Fit gives it to the attempt that drew it), in the engine's coordinates (the
 * scene's less its margin and title, `at`), by key: a group's box's, a node's named point. A part nudged now is
 * left out, its nudge not the engine's; none at all is undefined.
 */
const recalled = (
  last: Scene.Scene | undefined,
  keys: ReadonlyArray<string>,
  at: Scene.Point
): ReadonlyMap<string, Scene.Point> | undefined => {
  if (last === undefined) return undefined
  const middles = new Map(
    Array.flatMap(last.marks, (b) => Scene.isRect(b) && b.role === "group" ? [[b.id, Geometry.center(b)] as const] : [])
  )
  const previous = new Map(Array.flatMap(keys, (key) => {
    const q = middles.get(key) ?? last.points[key]
    return q === undefined ? [] : [[key, { x: q.x - at.x, y: q.y - at.y }] as const]
  }))
  return previous.size > 0 ? previous : undefined
}

/**
 * The author's rules by part key, then the stacked form's; the nudges, in px, which no engine applies; and the engine
 * picked for them.
 */
const rulesOf = (spec: Spec, { engines, settings }: DrawAttempt, em: number) => {
  const parts = [...spec.nodes, ...spec.edges, ...spec.groups]
  const all = Array.map(parts, (p) => [coll(p.key), p.id, p.element, p.key] as const)
  const given = settings.rules ?? []
  const authored = Layout.asked(Array.filter(given, (r) => !STACKED.includes(r)))
  const { engine, problems } = Layout.pick(engines, { ...settings, rules: authored }, engines[0] ?? Layout.layered)
  const picked = { engine, problems: [...Array.flatMap(authored, (r) => misnamed(r, all, spec.leaves)), ...problems] }
  const keyed = Array.map(authored, (r) => Layout.renamed(r, (t) => targetsOf(t, all, spec.type)))
  const pinned = Array.flatMap(keyed, (r) => (Layout.isPin(r) && r.x !== undefined ? [r.part] : []))
  const boxes = Array.map([...spec.nodes, ...spec.groups], (p) => p.key)
  const stacked = !Array.some(given, (r) => STACKED.includes(r)) || picked.engine.name !== Layout.layered.name
    ? []
    : [
      { _tag: "Order", targets: stackOrder(spec), axis: "flow", pointer: Layout.OWN } as const,
      { _tag: "Align", targets: Array.difference(boxes, pinned), axis: "x", pointer: Layout.OWN } as const
    ]
  const nudges = Array.flatMap(
    keyed,
    (r) => Layout.isNudge(r) ? [{ rule: r, dx: (r.dx ?? 0) * em, dy: (r.dy ?? 0) * em, keys: Layout.namesOf(r) }] : []
  )
  return { picked, rules: [...keyed, ...stacked], nudges }
}

/**
 * Measures every label, sizes every shape round its label, and builds the engine's graph keyed by part keys; a form
 * that says what it needs before layout (`Fit.Form.needs`) reads its sizes from here.
 */
export const prepare = (given: Spec, context: DrawAttempt) => {
  const spec: Spec = { ...given, groups: unringed(given.groups) }
  const { settings, style, width: room } = context
  const look = spec.shapes === undefined && spec.markers === undefined ? context.look : {
    ...context.look,
    shapes: { ...spec.shapes, ...context.look.shapes },
    markers: { ...spec.markers, ...context.look.markers }
  }
  const m = look.metrics
  const rail = settings.engine === "rail"
  const direction = settings.direction ?? "TB"
  const tb = direction === "TB" || direction === "BT"
  const em = m.font.size
  // Down the page nodes stand side by side in a rank, so their labels wrap sooner: at 10 em by the standard look's 14,
  // at the same share of a wider wrap, and at one under 10 as it is.
  const wrap = rail
    ? Math.max(10 * em, (room ?? 400) - 72)
    : (settings.direction === undefined || !tb
      ? m.label.wrap
      : Number.clamp(10, { minimum: m.label.wrap * 5 / 7, maximum: m.label.wrap })) * em
  const words = (text: string, font: Text.Font, maxWidth: number, fill = "text", keep?: Text.Run["keep"]): Words => {
    const box = context.measure({ text: plain(text), font, maxWidth, keep })
    return { given: true, box, font, fill, width: box.width, height: box.height }
  }
  /** As `words`; narrow, at the narrow width, or at the longest word where that is wider, so no word is cut. */
  const wrapped: typeof words = (text, font, maxWidth, fill) =>
    spec.narrow === undefined
      ? words(text, font, maxWidth, fill)
      : words(text, font, Math.min(maxWidth, spec.narrow), fill, "words")
  /** A shape's outline in a unit box, as the look (or the type) draws it: a box when it draws nothing. */
  const unit = (shape: string) => {
    const drawn = parse(own(look.shapes, shape)?.path ?? "")
    return drawn.length > 0 ? drawn : parse("M0 0L1 0L1 1L0 1Z")
  }
  const problems: Array<Problem.Problem> = [...(spec.problems ?? [])]
  const say = (code: Problem.Code, at: string, message: string) =>
    void problems.push(Problem.make(code, `/${at}`, message))

  const nodes = measureNodes(spec, { look, rail, wrap, style, unit, words, wrapped, say })
  const notes = settings.edgeLabels === "notes"
  let numbered = 0
  const edges = Array.map(spec.edges, (e) => {
    const drawn = e.line !== "invisible"
    const font = fontOf(m, "body", style(e.key, "label"))
    const end = (t: string | undefined) => (t === undefined || !drawn ? undefined : words(t, font, 10 * em))
    if (e.label !== undefined && !drawn) say("omitted", e.key, `the invisible line ${e.id} draws no label`)
    const said = drawn ? e.label : undefined
    if (said !== undefined && notes) numbered++
    const shown = notes ? `${numbered}` : said ?? ""
    return {
      ...e,
      part: e.part ?? e.key,
      s: style(e.key, "edge"),
      /** Its label's words, or its note's number. */
      text: said === undefined ? undefined : words(shown, font, rail ? Math.max(6 * em, wrap / 2) : 10 * em),
      fromText: end(e.fromLabel),
      toText: end(e.toLabel)
    }
  })
  if (numbered > 0) say("moved-label", "edges", `${numbered} line labels are numbered notes under the drawing`)
  const groups = Array.map(spec.groups, (g) => {
    const s = style(g.key, "group")
    const font = fontOf(m, "label", s)
    const text = g.label === undefined ? undefined : wrapped(g.label, font, Math.max(wrap, 12 * em), s.color ?? "text2")
    return { ...g, s, text }
  })

  const { nudges, picked, rules } = rulesOf(spec, context, em)
  if (Array.some(rules, Layout.isSize)) {
    const plainly = Array.map(nodes, (n) => ({ id: n.key, width: n.w, height: n.h }))
    const raw: Layout.Graph = { direction, nodes: plainly, edges: [], groups: [], rules }
    const { h, w } = Layout.sizes(raw, Layout.nodeIndex(raw))
    Array.forEach(nodes, (n, i) => {
      n.w = w[i] ?? n.w
      n.h = h[i] ?? n.h
    })
  }
  /** The room a line's labels take in the graph: its own, and twice the longer of its ends'. */
  const labelRoom = ({ fromText, text, toText }: (typeof edges)[number]) => {
    const ends = Array.flatMap([fromText, toText], (t) => (t === undefined ? [] : [(tb ? t.height : t.width) + 12]))
    if (text === undefined && ends.length === 0) return {}
    const width = (text?.width ?? 0) + 8
    const height = (text?.height ?? 0) + 4
    const more = 2 * Math.max(0, ...ends)
    return { label: tb ? { width, height: height + more } : { width: width + more, height } }
  }
  const width = room ?? 800
  const margin = marginOf(m, width)
  const title = !spec.title ? undefined : words(spec.title, fontOf(m, "title"), Math.max(wrap, width - 2 * margin))
  const top = margin + (title === undefined ? 0 : title.height + 12)
  const boxes = Array.map([...nodes, ...groups], (p) => p.key)
  const still = Array.difference(boxes, Array.flatMap(nudges, (r) => r.keys))
  const previous = recalled(context.previous?.scene, still, { x: margin, y: top })
  const graph: Layout.Graph = {
    direction,
    nodes: Array.map(nodes, (n) => ({ id: n.key, width: n.w, height: n.h, group: n.group })),
    edges: Array.map(edges, (e) => ({
      id: e.key,
      from: e.from,
      to: e.to,
      ...labelRoom(e),
      ...(e.length === undefined ? {} : { minlen: e.length })
    })),
    groups: Array.map(groups, (g) => ({
      id: g.key,
      parent: g.parent,
      padding: spec.narrow !== undefined ? 4 : m.space.groupPadding / 2 + 4,
      ...(g.text === undefined ? {} : { label: { width: g.text.width + 12 + icon(g), height: g.text.height + 4 } })
    })),
    rules,
    ...(previous !== undefined && { previous })
  }
  const gap = (v: number | undefined, or: number) => Number.clamp(v ?? or, { minimum: 0, maximum: 1000 })
  return {
    spec,
    /** The look, with the type's own shapes and line ends under its own. */
    look,
    m,
    /** The room in px, as the context gives it. */
    room,
    settings,
    /** Whether its direction runs top to bottom, or bottom up. */
    tb,
    /** The width a label wraps at, in px. */
    wrap,
    words,
    unit,
    /** What preparing found, after the spec's own. */
    problems,
    /** The nodes measured and sized, and the lines and groups with their words. */
    nodes,
    edges,
    groups,
    /** The author's `Nudge` rules: which each is, how far in px, and the parts it moves. */
    nudges,
    graph,
    /** The engine picked, and what picking it found. */
    picked,
    engines: context.engines,
    spacing: {
      node: gap(settings.spacing?.node, dense(m, 24)),
      rank: gap(settings.spacing?.rank, dense(m, 48)),
      edge: dense(m, 12)
    },
    margin,
    title,
    /** Where the drawing starts below the title. */
    top
  }
}

/**
 * A spec measured and sized in a context, its graph built for the engine: what `prepare` gives and `draw` takes, and
 * what a form's `needs` and a type's arrangement read (the nodes and their sizes, the engine picked, the spacing).
 */
export interface Prepared extends ReturnType<typeof prepare> {}

/**
 * The stacked form's rules, known by identity: `prepare` gives the order every node and group, sources first, and
 * the align every group and every node the author did not pin across; with an engine other than layered, they are
 * left out.
 */
export const STACKED: ReadonlyArray<Layout.Rule> = [{ _tag: "Order", targets: [], axis: "flow" }, {
  _tag: "Align",
  targets: [],
  axis: "x"
}]

/**
 * What a graph needs (`Fit.Form.needs`), from its measured parts before layout: laid out by the layered engine with no
 * rules but its groups' (a group's direction, engine or gap), at least its least width (each group's own inside its
 * parent's, as the composer lays them out) or its title, and the margins (the frame never draws narrower); its
 * smallest text at most its nodes' labels' and its groups' captions'. Otherwise nothing.
 */
export const needs = (p: Prepared): Fit.Need => {
  const { graph: g, margin, title } = p
  if (p.picked.engine.name !== Layout.layered.name || Array.some(g.rules, (r) => !Layout.isGroup(r))) {
    return { width: 0, smallestText: 0 }
  }
  let smallest = Infinity
  for (const t of [...p.nodes, ...p.groups]) {
    if (t.s.hidden !== true && t.text !== undefined && Array.some(t.text.box.lines, (l) => l !== "")) {
      smallest = Math.min(smallest, t.text.font.size)
    }
  }
  const width = Layout.leastWidth(Layout.layered, g, p.spacing, { engines: p.engines })
  return { width: Math.max(width, title?.width ?? 0) + 2 * margin, smallestText: smallest === Infinity ? 0 : smallest }
}
