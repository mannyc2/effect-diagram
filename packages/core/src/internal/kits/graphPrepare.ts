/**
 * What a graph type describes, and its measuring: the spec (`Spec` and its parts), and `prepare`, which measures every
 * label once, sizes each shape round its label from the look's outline, expands the author's rules to part keys, and
 * builds the engine's graph; and `needs`, what the measured graph needs before layout, for a form's `needs`
 * (`Fit.Form.needs`), against the layered engine's least width (`Layout.leastWidth`).
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import type * as Geometry from "@effect-diagram/scene/Geometry"
import * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import type * as Fit from "../../Fit.ts"
import type { DrawAttempt } from "../run/diagramTypes.ts"
import { dense } from "./density.ts"
import { fontOf, marginOf } from "./draw.ts"
import { DOTS, icon, own, parse, sizeOf } from "./graphGeometry.ts"
import { named, targetsOf } from "./rules.ts"
import { isAlign, isGap, isGroup, isNudge, isOrder, isPin, isPort, isRect, isSize } from "./tags.ts"

/**
 * What each node, line and group of a spec is: a part of the model, by its key (`nodes/review`), its id, and the
 * element itself, for selectors and look rules.
 */
export interface PartSpec {
  /** Its part key, `<collection>/<id>`: what look rules, layout rules and the scene's marks name it by. */
  readonly key: string
  /** Its id in the model. */
  readonly id: string
  /** The model element, for selectors that match on its fields. */
  readonly element: unknown
}

/**
 * A picture in a node: above its label (`top`, unless given), before it (`left`), behind it, filling the box the
 * node's shape is drawn round (`fill`), or small on the node's top right corner (`badge`).
 */
export interface ImageSpec {
  /** Where it comes from: an https or http address, a safe relative path, `asset:<id>`, or a raster data URL. */
  readonly href: string
  /**
   * Its width in px; unless given, its height, else 48 above or before the label and 20 as a badge. A picture that
   * fills its node makes the node at least this wide.
   */
  readonly width?: number | undefined
  /** Its height in px, as `width`. */
  readonly height?: number | undefined
  /** How it fills its box: `cover` unless given. */
  readonly fit?: Scene.ImageFit | undefined
  /** Where it sits in the node. */
  readonly position?: "top" | "left" | "fill" | "badge" | undefined
  /** The round corners it is cut to; one that fills a box, round or stadium node takes the node's unless given. */
  readonly radius?: number | undefined
  /** What it shows, for readers who cannot see it. */
  readonly alt?: string | undefined
}

/** A node: a shape round its label, a box of compartments, or a figure over its label. */
export interface NodeSpec extends PartSpec {
  /** Its words; Markdown emphasis is drawn as the words it marks. */
  readonly label: string
  /** The shape it is drawn as (`box`, `round`, `diamond`, the look's or the type's own); a look rule's shape wins. */
  readonly shape: string
  /** The part key of the group it is in. */
  readonly group?: string | undefined
  /** Where it links to. */
  readonly link?: string | undefined
  /**
   * Compartments under the label, each a list of rows, each row its cells set in columns, left-aligned: a class's
   * attributes and methods, an entity's attributes. The node is a box; an empty compartment keeps a thin band.
   */
  readonly sections?: ReadonlyArray<ReadonlyArray<ReadonlyArray<string>>> | undefined
  /** The shape drawn this wide and high above the label, not round it: an actor's figure. */
  readonly figure?: readonly [number, number] | undefined
  /** A picture in it. */
  readonly image?: ImageSpec | undefined
}

/** A line from one part to another, with its label, how it is drawn, and its ends. */
export interface EdgeSpec extends PartSpec {
  /** The part key of the part it starts at: a node or a group. */
  readonly from: string
  /** The part key of the part it ends at: a node or a group. */
  readonly to: string
  /** Its label: on the line, or a numbered note under the drawing when labels go there (`edgeLabels: "notes"`). */
  readonly label?: string | undefined
  /** How it is drawn; an invisible line is laid out but not drawn. */
  readonly line: "solid" | "dotted" | "thick" | "invisible"
  /** The line end at `to`: a marker of the look's or the type's (`arrow`, `none`). */
  readonly head: string
  /** The line end at `from`, as `head`. */
  readonly tail: string
  /** The fewest ranks it spans, for the layered engine (`minlen`). */
  readonly length?: number | undefined
  /** A label beside its start (a class relation's multiplicity), placed clear of nodes and other labels. */
  readonly fromLabel?: string | undefined
  /** A label beside its end, as `fromLabel`. */
  readonly toLabel?: string | undefined
  /** The part its marks belong to when the line is not a part itself (a note's line to what it is for). */
  readonly part?: string | undefined
}

/** A group: a tinted box round its members, with a caption. */
export interface GroupSpec extends PartSpec {
  /** Its caption. */
  readonly label?: string | undefined
  /** The part key of the group it is in. */
  readonly parent?: string | undefined
  /** A shape drawn as line art before the caption, a line of it high: an architecture group's icon. */
  readonly icon?: string | undefined
}

/** What a graph type draws: its nodes, lines and groups, with any shapes and line ends of its own. */
export interface Spec {
  /** The type's name, as the scene and its problems give it. */
  readonly type: string
  /** The title, drawn above. */
  readonly title: string | undefined
  /** The drawing's description, for those who cannot see it. */
  readonly description: string
  /** The nodes. */
  readonly nodes: ReadonlyArray<NodeSpec>
  /** The lines. */
  readonly edges: ReadonlyArray<EdgeSpec>
  /** The groups. */
  readonly groups: ReadonlyArray<GroupSpec>
  /** The type's own shapes (architecture's icons), under the look's. */
  readonly shapes?: Readonly<Record<string, Look.ShapeDef>> | undefined
  /** The type's own line ends (a class's triangle and diamonds), under the look's. */
  readonly markers?: Readonly<Record<string, Look.MarkerDef>> | undefined
  /** What the type found before drawing (a line to no node), listed first. */
  readonly problems?: ReadonlyArray<Problem.Problem> | undefined
  /**
   * Narrow, in px (swimlane's lanes in its narrow form, each its share of the room): each node's words and each
   * group's caption wrap at this width, or at their longest word where that is wider, never inside one; a node pads
   * its words 6 px at the sides, and a group pads 4 px.
   */
  readonly narrow?: number | undefined
}

/** A marker of markdown emphasis: a text without one has nothing for `words` to take out. */
const MARKER = /[*_]/

/**
 * Markdown emphasis as the words it marks: the drawing shows the text, not the markers. Every label measured comes
 * through here, most with no marker, so they skip the two replaces.
 */
const words = (s: string) =>
  !MARKER.test(s)
    ? s
    : String.replace(
      String.replace(s, /\*\*(.+?)\*\*/g, "$1"),
      /(^|[\s(])[*_](\S(?:.*?\S)?)[*_](?=$|[\s).,!?:;])/g,
      "$1$2"
    )

/** A part key's collection: `nodes` in `nodes/review`. */
const coll = (key: string): string =>
  Option.match(String.indexOf(key, "/"), { onNone: () => key, onSome: (at) => String.slice(key, 0, at) })

/** Words in lines as wide as `max`; narrow, as the narrow width, or the longest word where that is wider. */
const wrapIn = (
  measure: (text: string, font: Text.Font, maxWidth: number) => ReturnType<Text.Measure>,
  narrow: number | undefined
) =>
(text: string, font: Text.Font, max: number) => {
  if (narrow === undefined) return measure(text, font, max)
  const longest = Math.max(
    1,
    Number.ReducerMax.combineAll(Array.map(String.split(words(text), /\s+/), (w) => measure(w, font, Infinity).width))
  )
  // The longest word wins over `max`, so no word is cut.
  // pattern-exception: PAT-04 — every label measured narrow (bench: corpus draw 1.110 with effect/Number on this and the other per-call paths, 0.977 native, A/A 1.004)
  // oxlint-disable-next-line effecttsgo/prefer-effect-number
  return measure(text, font, Math.max(Math.min(max, narrow), longest))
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
  parts: ReadonlyArray<{ readonly key: string }>,
  nudged: ReadonlySet<string>,
  at: Scene.Point
): ReadonlyMap<string, Scene.Point> | undefined => {
  if (last === undefined) return undefined
  const boxes = new Map<string, Scene.Point>()
  for (const b of last.marks) {
    if (isRect(b) && b.role === "group") boxes.set(b.id, { x: b.x + b.width / 2, y: b.y + b.height / 2 })
  }
  const previous = new Map<string, Scene.Point>()
  for (const { key } of parts) {
    const q = boxes.get(key) ?? last.points[key]
    if (q !== undefined && !nudged.has(key)) previous.set(key, { x: q.x - at.x, y: q.y - at.y })
  }
  return previous.size > 0 ? previous : undefined
}

/** Expands author and stacked layout rules to part keys, applies Size rules to nodes, and collects Nudges. */
const expandRules = (
  spec: Spec,
  context: DrawAttempt,
  nodes: ReadonlyArray<{ key: string; w: number; h: number }>,
  em: number
) => {
  const { settings } = context
  const all = Array.map(
    [...spec.nodes, ...spec.edges, ...spec.groups],
    (p) => [coll(p.key), p.id, p.element, p.key] as const
  )
  const keyOf = (id: string) => named(id, all)[0] ?? id
  const targets = (t: Layout.Targets): Array<string> => targetsOf(t, all, spec.type)
  const authored = Array.filter(settings.rules ?? [], (r) => !STACKED.includes(r))
  const picked = Layout.pick(context.engines, { ...settings, rules: authored }, context.engines[0] ?? Layout.layered)
  const pinned = new Set(Array.flatMap(authored, (r) => (isPin(r) && r.x !== undefined ? [keyOf(r.part)] : [])))
  const ruleAt = new Map<Layout.Rule, number>()
  const rules = Array.flatMap(settings.rules ?? [], (r, i): Array<Layout.Rule> => {
    if (STACKED.includes(r)) {
      if (picked.engine.name !== Layout.layered.name) return []
      const free = Array.filter(Array.map([...spec.nodes, ...spec.groups], (p) => p.key), (k) => !pinned.has(k))
      const out = isAlign(r)
        ? { ...r, targets: free }
        : isOrder(r)
        ? { ...r, targets: stackOrder(spec) }
        : r
      ruleAt.set(out, -1)
      return [out]
    }
    const out: Layout.Rule = isPin(r)
      ? { ...r, part: keyOf(r.part) }
      : isGap(r)
      ? { ...r, from: keyOf(r.from), to: keyOf(r.to) }
      : isPort(r)
      ? { ...r, lines: targets(r.lines) }
      : isGroup(r)
      ? { ...r, group: keyOf(r.group) }
      : { ...r, targets: targets(r.targets) }
    ruleAt.set(out, i)
    return [out]
  })
  if (Array.some(rules, isSize)) {
    const raw: Layout.Graph = {
      direction: settings.direction ?? "TB",
      nodes: Array.map(nodes, (n) => ({ id: n.key, width: n.w, height: n.h })),
      edges: [],
      groups: [],
      rules
    }
    const sized = Layout.sizes(raw, Layout.nodeIndex(raw))
    Array.forEach(nodes, (n, i) => {
      n.w = sized.w[i] ?? n.w
      n.h = sized.h[i] ?? n.h
    })
  }
  const nudges = Array.flatMap(
    settings.rules ?? [],
    (r, i) => isNudge(r) ? [{ i, dx: (r.dx ?? 0) * em, dy: (r.dy ?? 0) * em, keys: targets(r.targets) }] : []
  )
  return [picked, rules, ruleAt, nudges] as const
}

/** Computes `[w, h, cx, cy]` for one node from its shape, measured text, figure, and compartments. */
const sizeNode = (
  n: NodeSpec,
  shape: string,
  text: Text.Box,
  tw: number,
  th: number,
  pi: number,
  inner: number,
  bands: ReadonlyArray<number>,
  fitOf: (shape: string) => { bx: number; by: number; cx: number; cy: number }
): readonly [number, number, number, number] => {
  if (shape === "rail") return [text.width + 28, Math.max(20, text.height + 4), 0, 0]
  if (n.sections !== undefined) {
    const h = th + Number.sumAll(bands)
    return [Math.max(tw, inner + 2 * pi), h, 0.5, th / 2 / h]
  }
  if (n.figure !== undefined) {
    return [Math.max(n.figure[0], text.width), n.figure[1] + (n.label === "" ? 0 : 4 + text.height), 0.5, 1]
  }
  if (DOTS.includes(shape)) return [Math.max(20, text.width), 24 + text.height, 0.5, 1]
  if (shape === "circle" || shape === "dbl-circ") {
    const d = Math.hypot(tw, th) + (shape === "dbl-circ" ? 8 : 0)
    return [d, d, 0.5, 0.5]
  }
  if (Look.NATIVE_SHAPES.includes(shape)) return [tw + (shape === "stadium" ? th / 2 : 0), th, 0.5, 0.5]
  const f = fitOf(shape)
  return [tw / 2 / f.bx, th / 2 / f.by, f.cx, f.cy]
}

/**
 * Measures every label, sizes every shape round its label, and builds the engine's graph keyed by part keys; a form
 * that says what it needs before layout (`Fit.Form.needs`) reads its sizes from here.
 */
export const prepare = (spec: Spec, context: DrawAttempt): Prepared => {
  const { settings, width: room } = context
  const look = spec.shapes === undefined && spec.markers === undefined ? context.look : {
    ...context.look,
    shapes: { ...spec.shapes, ...context.look.shapes },
    markers: { ...spec.markers, ...context.look.markers }
  }
  const m = look.metrics
  const style = context.style
  const rail = settings.engine === "rail"
  const dir = settings.direction ?? "TB"
  const tb = dir === "TB" || dir === "BT"
  const em = m.font.size
  const wrap = rail
    ? Math.max(10 * em, (room ?? 400) - 72)
    : (settings.direction === undefined || !tb ? m.label.wrap : 10) * em
  const measure = (text: string, font: Text.Font, maxWidth = wrap) =>
    context.measure({ text: words(text), font, maxWidth })
  const wrapped = wrapIn(measure, spec.narrow)
  const pb = m.space.nodePadding[0]
  const pi = spec.narrow === undefined ? m.space.nodePadding[1] : Math.min(6, m.space.nodePadding[1])
  /** The look's outline for a shape, when it draws anything: a path with no subpath is no shape, drawn as a box. */
  const ownPath = (shape: string) => {
    const d = own(look.shapes, shape)?.path
    return d !== undefined && parse(d).length > 0 ? d : undefined
  }
  const pathOf = (shape: string) => ownPath(shape) ?? "M0 0L1 0L1 1L0 1Z"
  const unit = (shape: string) => parse(pathOf(shape))
  const problems: Array<Problem.Problem> = [...(spec.problems ?? [])]
  const say = (code: Problem.Code, at: string, message: string) => problems.push(Problem.make(code, `/${at}`, message))

  const fitOf = (shape: string) => sizeOf(unit(shape))
  // A look rule's shape over the type's.
  const shapeOf = (n: NodeSpec, s: Look.Style) => {
    const asked = s.shape ?? n.shape
    const known = Look.NATIVE_SHAPES.includes(asked) || ownPath(asked) !== undefined
    if (!known) {
      const why = own(look.shapes, asked) ? "draws nothing" : "is not in the look"
      say("unknown-shape", n.key, `the shape ${asked} ${why}; ${n.id} is drawn as a box`)
    } else if (n.sections !== undefined && s.shape !== undefined && s.shape !== "box") {
      say("unhonored", n.key, `${spec.type} draws ${n.id} with compartments, so a look rule's shape is left out`)
    }
    return rail ? "rail" : n.sections !== undefined ? "box" : known ? asked : "box"
  }
  /** Where a node's picture sits, and its size; a node that is not a plain shape takes it as a badge, said. */
  const pictureOf = (n: NodeSpec, image: ImageSpec, shape: string) => {
    const asked = image.position ?? "top"
    const not = rail
      ? "in the rail form"
      : n.sections !== undefined
      ? "with compartments"
      : n.figure !== undefined
      ? "as a figure"
      : DOTS.includes(shape)
      ? "as a dot"
      : undefined
    if (not !== undefined && asked !== "badge") {
      const where = asked === "top" ? "above its label" : asked === "left" ? "before its label" : "behind its label"
      say(
        "unhonored",
        n.key,
        `${spec.type} draws ${n.id} ${not}, so its picture is a badge on its corner, not ${where}`
      )
    }
    const at = not === undefined ? asked : "badge"
    const side = at === "fill" ? 0 : at === "badge" ? 20 : 48
    return { at, width: image.width ?? image.height ?? side, height: image.height ?? image.width ?? side, image }
  }
  /**
   * The box a node's shape is drawn round, padded: its label's, or with a picture above or before the label, the two
   * together a grid unit apart above and two beside; a picture that fills it grows it to the picture.
   */
  const around = (
    n: NodeSpec,
    text: Text.Box,
    picture: ReturnType<typeof pictureOf>
  ): readonly [number, number] => {
    const tw = text.width + 2 * pi
    const th = text.height + 2 * pb
    if (picture.at === "badge") return [tw, th]
    if (picture.at === "fill") return [Math.max(tw, picture.width), Math.max(th, picture.height)]
    const [lw, lh] = n.label === "" ? [0, 0] : [text.width, text.height]
    const gap = m.space.grid
    return picture.at === "top"
      ? [Math.max(lw, picture.width) + 2 * pi, picture.height + (lh > 0 ? gap + lh : 0) + 2 * pb]
      : [picture.width + (lw > 0 ? 2 * gap + lw : 0) + 2 * pi, Math.max(lh, picture.height) + 2 * pb]
  }
  const nodes = Array.map(spec.nodes, (n) => {
    const s = style(n.key, "node")
    const font = fontOf(m, n.sections === undefined ? "body" : "label", s)
    const rowFont = fontOf(m, "body", s)
    const shape = shapeOf(n, s)
    const rows = n.sections === undefined ? undefined : Array.map(
      n.sections,
      (sec) => Array.map(sec, (row) => Array.map(row, (t) => measure(t, rowFont, Math.max(wrap, 20 * em))))
    )
    const cols: Array<number> = []
    for (const row of rows?.flat() ?? []) Array.forEach(row, (t, k) => (cols[k] = Math.max(cols[k] ?? 0, t.width)))
    const inner = Array.reduce(cols, -em, (a, b) => a + b + em)
    const text = wrapped(n.label, font, Math.max(wrap, inner))
    const bands = rows === undefined ? [] : Array.map(
      rows,
      (sec) =>
        Array.reduce(sec, 8, (h, row) => h + Math.max(0, Number.ReducerMax.combineAll(Array.map(row, (t) => t.height))))
    )
    const sized = s.shape === undefined || s.shape === n.shape ? n : { ...n, figure: undefined }
    const pic = sized.image === undefined ? undefined : pictureOf(sized, sized.image, shape)
    let tw = text.width + 2 * pi
    let th = text.height + 2 * pb
    if (pic !== undefined) [tw, th] = around(sized, text, pic)
    const [sw, sh, cx, cy] = sizeNode(sized, shape, text, tw, th, pi, inner, bands, fitOf)
    // The picture keeps the box the shape is drawn round (`content`), which a picture that fills it covers.
    const picture = pic === undefined ? undefined : { ...pic, content: [tw, th] as const }
    // dprint-ignore: compact record
    return {
      ...sized, s, font, text, shape, w: Math.ceil(sw), h: Math.ceil(sh), cx, cy,
      rows, rowFont, cols, bands, head: th, picture
    }
  })
  const edgeFont = (e: EdgeSpec) => fontOf(m, "body", style(e.key, "label"))
  const numbered = settings.edgeLabels === "notes"
    ? Array.filter(spec.edges, (e) => e.label !== undefined && e.line !== "invisible")
    : []
  const edges = Array.map(spec.edges, (e) => {
    const font = edgeFont(e)
    const n = numbered.indexOf(e)
    const text = e.label === undefined || e.line === "invisible"
      ? undefined
      : measure(n >= 0 ? globalThis.String(n + 1) : e.label, font, rail ? Math.max(6 * em, wrap / 2) : 10 * em)
    if (e.label !== undefined && e.line === "invisible") {
      say("omitted", e.key, `the invisible line ${e.id} draws no label`)
    }
    const [fromText, toText] = Array.map(
      [e.fromLabel, e.toLabel],
      (t) => t === undefined || e.line === "invisible" ? undefined : measure(t, font, 10 * em)
    )
    const s = style(e.key, "edge")
    return { ...e, part: e.part ?? e.key, s, font, text, fromText, toText }
  })
  const groups = Array.map(spec.groups, (g) => {
    const s = style(g.key, "group")
    const font = fontOf(m, "label", s)
    return { ...g, s, font, text: g.label === undefined ? undefined : wrapped(g.label, font, Math.max(wrap, 12 * em)) }
  })
  if (numbered.length > 0) {
    say("moved-label", "edges", `${numbered.length} line labels are numbered notes under the drawing`)
  }

  const [picked, rules, ruleAt, nudges] = expandRules(spec, context, nodes, em)
  const labelRoom = (e: (typeof edges)[number]) => {
    const ends = Array.flatMap([e.fromText, e.toText], (t) => (t === undefined ? [] : [(tb ? t.height : t.width) + 12]))
    if (e.text === undefined && ends.length === 0) return {}
    const w = (e.text?.width ?? 0) + 8
    const h = (e.text?.height ?? 0) + 4
    const more = 2 * Math.max(0, Number.ReducerMax.combineAll(ends))
    return { label: tb ? { width: Math.max(1, w), height: h + more } : { width: w + more, height: Math.max(1, h) } }
  }
  const width = room ?? 800
  const margin = marginOf(m, width)
  const titleFont = fontOf(m, "title")
  const title = !spec.title ? undefined : measure(spec.title, titleFont, Math.max(wrap, width - 2 * margin))
  const top = margin + (title === undefined ? 0 : title.height + 12)
  const previous = recalled(
    context.previous?.scene,
    [...nodes, ...groups],
    new Set(Array.flatMap(nudges, (r) => r.keys)),
    {
      x: margin,
      y: top
    }
  )
  const graph: Layout.Graph = {
    direction: dir,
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
    form: undefined,
    ...(previous !== undefined && { previous })
  }
  const gap = (v: number | undefined, or: number) => Number.clamp(v ?? or, { minimum: 0, maximum: 1000 })
  const spacing = {
    node: gap(settings.spacing?.node, dense(m, 24)),
    rank: gap(settings.spacing?.rank, dense(m, 48)),
    edge: dense(m, 12)
  }
  // dprint-ignore: compact record, as `Prepared` lists it
  return {
    spec, look, m, room, settings, rail, tb, wrap, measure, unit, pathOf, problems, say,
    nodes, edges, groups, numbered, edgeFont, nudges, graph, picked, engines: context.engines,
    spacing, margin, titleFont, title, top, ruleAt
  }
}

/** Where a node's picture sits and its size, with the box its shape is drawn round (`content`). */
export interface PreparedPicture {
  readonly at: "top" | "left" | "fill" | "badge"
  readonly width: number
  readonly height: number
  readonly image: ImageSpec
  readonly content: readonly [number, number]
}

/**
 * A node measured and sized: its style under the look's rules (`s`), its words and their box, the shape it is drawn
 * as, its size (`w`, `h`, which a Size rule or an arrangement may change) and where its words sit in it (`cx`, `cy`);
 * a node with compartments, its rows measured in columns, and the height of its head and of each band.
 */
export interface PreparedNode extends NodeSpec {
  readonly s: Look.Style
  readonly font: Text.Font
  readonly text: Text.Box
  w: number
  h: number
  readonly cx: number
  readonly cy: number
  readonly rows: ReadonlyArray<ReadonlyArray<ReadonlyArray<Text.Box>>> | undefined
  readonly rowFont: Text.Font
  readonly cols: ReadonlyArray<number>
  readonly bands: ReadonlyArray<number>
  readonly head: number
  readonly picture: PreparedPicture | undefined
}

/** A line measured: its style, the part its marks belong to, and its label's and its ends' words. */
export interface PreparedEdge extends EdgeSpec {
  readonly part: string
  readonly s: Look.Style
  readonly font: Text.Font
  readonly text: Text.Box | undefined
  readonly fromText: Text.Box | undefined
  readonly toText: Text.Box | undefined
}

/** A group measured: its style and its caption's words. */
export interface PreparedGroup extends GroupSpec {
  readonly s: Look.Style
  readonly font: Text.Font
  readonly text: Text.Box | undefined
}

/** A Nudge rule, by its index among the author's rules, in px, and the part keys it moves. */
export interface PreparedNudge {
  readonly i: number
  readonly dx: number
  readonly dy: number
  readonly keys: ReadonlyArray<string>
}

/**
 * A spec measured and sized in a context, its graph built for the engine: what `prepare` gives and `draw` takes, and
 * what a form's `needs` and a type's arrangement read (the nodes and their sizes, the engine picked, the spacing).
 */
export interface Prepared {
  readonly spec: Spec
  /** The look, with the type's own shapes and line ends under its own. */
  readonly look: Look.Look
  readonly m: Look.Metrics
  /** The room in px, as the context gives it. */
  readonly room: number | undefined
  readonly settings: Layout.Settings
  /** Whether it is drawn as a rail (the rail engine), and whether its direction runs top to bottom (or bottom up). */
  readonly rail: boolean
  readonly tb: boolean
  /** The width a label wraps at, in px. */
  readonly wrap: number
  readonly measure: (text: string, font: Text.Font, maxWidth?: number) => Text.Box
  /** A shape's outline in a unit box, as the look (or the type) draws it. */
  readonly unit: (shape: string) => ReadonlyArray<Geometry.SubPath>
  readonly pathOf: (shape: string) => string
  /** What preparing found, after the spec's own; `say` adds to it. */
  readonly problems: ReadonlyArray<Problem.Problem>
  readonly say: (code: Problem.Code, at: string, message: string) => void
  readonly nodes: ReadonlyArray<PreparedNode>
  readonly edges: ReadonlyArray<PreparedEdge>
  readonly groups: ReadonlyArray<PreparedGroup>
  /** The lines whose labels are numbered notes under the drawing, in order. */
  readonly numbered: ReadonlyArray<EdgeSpec>
  readonly edgeFont: (e: EdgeSpec) => Text.Font
  readonly nudges: ReadonlyArray<PreparedNudge>
  readonly graph: Layout.Graph
  /** The engine picked, and what picking it found. */
  readonly picked: { readonly engine: Layout.Engine; readonly problems: ReadonlyArray<Problem.Problem> }
  readonly engines: ReadonlyArray<Layout.Engine>
  readonly spacing: { readonly node: number; readonly rank: number; readonly edge: number }
  readonly margin: number
  readonly titleFont: Text.Font
  readonly title: Text.Box | undefined
  /** Where the drawing starts below the title. */
  readonly top: number
  /** Each layout rule expanded, by the index of the author's rule it came from (-1: the stacked form's). */
  readonly ruleAt: ReadonlyMap<Layout.Rule, number>
}

/** `Prepared`, as the kit's stages name it. */
export type Prep = Prepared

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
  if (p.picked.engine.name !== Layout.layered.name || Array.some(g.rules, (r) => !isGroup(r))) {
    return { width: 0, smallestText: 0 }
  }
  let smallest = Infinity
  for (const t of [...p.nodes, ...p.groups]) {
    if (t.s.hidden !== true && t.text !== undefined && Array.some(t.text.lines, (l) => l !== "")) {
      smallest = Math.min(smallest, t.font.size)
    }
  }
  const width = Layout.leastWidth(Layout.layered, g, p.spacing, { engines: p.engines })
  return { width: Math.max(width, title?.width ?? 0) + 2 * margin, smallestText: smallest === Infinity ? 0 : smallest }
}
