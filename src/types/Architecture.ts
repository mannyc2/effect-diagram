/**
 * The architecture diagram: services and junctions in groups, joined by edges that leave and enter by a side.
 * The sides are what places things: an edge `a:R -- L:b` puts b in the cell to the right of a, and an alignment
 * puts services in a row or a column, so the diagram is laid out on a grid (`ArchitectureGrid`) and not by a
 * layout engine. A service is a square with its icon in it and its title beneath, a junction a dot where edges
 * meet, a group a frame with a title and an icon.
 *
 * An icon is a name, such as `database` or a pack's `logos:aws-s3`. The five Mermaid knows without a pack are
 * drawn here; any other is a plain glyph with the name as its title, for a page to draw as it likes.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/architecture/render.ts, db.ts, icons.ts), Copyright (c) 2026
 * kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 0.1.0
 */
import { Option, Schema } from "effect"
import type { Diagram } from "../model/Diagram.ts"
import * as Draggable from "../model/Draggable.ts"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Geometry from "../internal/model/Geometry.ts"
import * as GraphMarks from "../internal/scene/GraphMarks.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import type { Mark, Of, Point, Segment, Words } from "../model/Mark.ts"
import { Path, r } from "../model/Mark.ts"
import type * as Measure from "../internal/text/Measure.ts"
import * as Problem from "../model/Problem.ts"
import * as PictureOf from "../picture/Picture.ts"
import * as Type from "../draw/Type.ts"
import * as Forming from "../internal/draw/Forming.ts"
import * as Stack from "../internal/types/chart/Stack.ts"
import * as Frame from "../internal/kit/Frame.ts"
import * as Text from "../internal/kit/Text.ts"
import { DIRECTION_X, DIRECTION_Y, type Side, placeOnGrid, sideIndex } from "../internal/types/ArchitectureGrid.ts"

export { None as Layout } from "../internal/types/Layout.ts"

export type { Side } from "../internal/types/ArchitectureGrid.ts"

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const SideSchema = Schema.Literals(["L", "R", "T", "B"]).annotate({ [Draggable.draggable]: true })
  const End = Schema.Struct({
    id: Schema.String.annotate({ [Draggable.names]: ["services", "junctions"] }),
    side: SideSchema,
    arrow: Schema.optional(Schema.Boolean),
    group: Schema.optional(Schema.Boolean)
  })
  return Schema.Struct({
    title: Schema.optional(Schema.String),
    accTitle: Schema.optional(Schema.String),
    accDescr: Schema.optional(Schema.String),
    groups: Schema.Array(Schema.Struct({
      id: Schema.String,
      icon: Schema.optional(Schema.String.annotate({ description: "The icon's name, shown in the group's title" })),
      title: Schema.optional(Schema.String),
      in: Schema.optional(Schema.String.annotate({ description: "The id of the group it sits inside", [Draggable.names]: ["groups"] }))
    }).annotate(Part.named("group"))),
    services: Schema.Array(Schema.Struct({
      id: Schema.String,
      icon: Schema.optional(Schema.String.annotate({ description: "The icon's name: database, server, disk, internet, cloud, or a pack's, such as logos:aws-s3" })),
      text: Schema.optional(Schema.String.annotate({ description: "Words in place of an icon" })),
      title: Schema.optional(Schema.String),
      in: Schema.optional(Schema.String.annotate({ [Draggable.names]: ["groups"] }))
    }).annotate(Part.named("service", { steps: true }))),
    junctions: Schema.Array(Schema.Struct({ id: Schema.String, in: Schema.optional(Schema.String.annotate({ [Draggable.names]: ["groups"] })) }).annotate(Part.named("junction"))),
    edges: Schema.Array(Schema.Struct({ from: End, to: End, title: Schema.optional(Schema.String) }).annotate(Part.named("edge"))),
    aligns: Schema.Array(Schema.Struct({ direction: Schema.Literals(["row", "column"]), members: Schema.Array(Schema.String) }))
  })
})()
export type Model = typeof Model.Type

/**
 * A frame around services, junctions and other groups, with its icon and title, and the group it sits in.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Group = Model["groups"][number]

/**
 * A thing the architecture holds, drawn as its icon or its words with its title, in the group it sits in.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Service = Model["services"][number]

/**
 * A point where edges meet, in the group it sits in.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Junction = Model["junctions"][number]

/**
 * One end of an edge: the node it is at, the side it uses, whether it has an arrowhead, and whether it passes through the border of the node's group.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type End = Edge["from"]

/**
 * A line from one service or junction to another, each end at a side, with its title.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Edge = Model["edges"][number]

/** The parts a line joins, as `GraphMarks.lineName` calls them: a service by its title, else its text or its id, and a junction as one. */
const callable = (model: Model): Diagram => ({
  title: "",
  nodes: [...model.services.map((service) => ({ id: service.id, label: service.title ?? service.text ?? service.id })), ...model.junctions.map((junction) => ({ id: junction.id, label: "a junction" }))],
  edges: []
})

/** What a screen reader calls a line, wide or stacked: by its title's words, or by the parts it is written between. */
const lineNameOf = (called: Diagram, from: string, to: string, title: string | undefined): string => GraphMarks.lineName(called, { from, to, ...(title === undefined ? {} : { label: title }) })

/** The parts each edge is between, by their ids, which name its line. */
const endsOf = (model: Model): ReadonlyArray<Stack.Ends> => model.edges.map((edge) => ({ from: edge.from.id, to: edge.to.id }))

/**
 * Services in a row or a column, in the order given.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Align = Model["aligns"][number]

// ---------------------------------------------------------------------------------------------- building

type GroupSpec<G extends string> = Readonly<{ icon?: string; title?: string; in?: G }>
type ServiceSpec<G extends string> = Readonly<{ icon?: string; text?: string; title?: string; in?: G }>
type JunctionSpec<G extends string> = Readonly<{ in?: G }>
type EdgeSpec<Id extends string> = Readonly<{
  from: `${Id}:${Side}`
  to: `${Side}:${Id}`
  /** Which ends have an arrowhead. */
  arrows?: "from" | "to" | "both"
  /** Which ends pass through the border of their group. */
  through?: "from" | "to" | "both"
  title?: string
}>

/**
 * What `make` takes: the groups, services and junctions by id, and the edges and alignments, each end written as an
 * id and a side.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Spec<G extends string, S extends string, J extends string> = Readonly<{
  title?: string
  accTitle?: string
  accDescr?: string
  groups?: Readonly<Record<G, GroupSpec<NoInfer<G>>>>
  services?: Readonly<Record<S, ServiceSpec<NoInfer<G>>>>
  junctions?: Readonly<Record<J, JunctionSpec<NoInfer<G>>>>
  edges?: ReadonlyArray<EdgeSpec<NoInfer<S> | NoInfer<J>>>
  aligns?: ReadonlyArray<Readonly<{ direction: "row" | "column"; members: ReadonlyArray<NoInfer<S> | NoInfer<J>> }>>
}>

const entries = <K extends string, V>(record: Readonly<Record<K, V>> | undefined): ReadonlyArray<readonly [string, V]> => {
  if (record === undefined) return []
  const out: Array<readonly [string, V]> = []
  for (const key in record) if (Object.prototype.hasOwnProperty.call(record, key)) out.push([key, record[key]])
  return out
}

const SIDES: Readonly<Record<string, Side>> = { L: "L", R: "R", T: "T", B: "B" }

const endOf = (text: string, side: "from" | "to", flags: { arrow: boolean; group: boolean }): End => {
  const colon = text.indexOf(":")
  const left = text.slice(0, colon)
  const right = text.slice(colon + 1)
  const id = side === "from" ? left : right
  return { id, side: SIDES[side === "from" ? right : left] ?? "L", ...(flags.arrow ? { arrow: true } : {}), ...(flags.group ? { group: true } : {}) }
}

/**
 * A model from a spec, typed so an edge or an alignment that names a service no one declared, or a node placed in a group that isn't one, doesn't compile.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = <const G extends string = never, const S extends string = never, const J extends string = never>(spec: Spec<G, S, J>): Model => ({
  ...(spec.title === undefined ? {} : { title: spec.title }),
  ...(spec.accTitle === undefined ? {} : { accTitle: spec.accTitle }),
  ...(spec.accDescr === undefined ? {} : { accDescr: spec.accDescr }),
  groups: entries(spec.groups).map(([id, group]) => ({ id, ...group })),
  services: entries(spec.services).map(([id, service]) => ({ id, ...service })),
  junctions: entries(spec.junctions).map(([id, junction]) => ({ id, ...junction })),
  edges: (spec.edges ?? []).map((edge) => ({
    from: endOf(edge.from, "from", { arrow: edge.arrows === "from" || edge.arrows === "both", group: edge.through === "from" || edge.through === "both" }),
    to: endOf(edge.to, "to", { arrow: edge.arrows === "to" || edge.arrows === "both", group: edge.through === "to" || edge.through === "both" }),
    ...(edge.title === undefined ? {} : { title: edge.title })
  })),
  aligns: (spec.aligns ?? []).map((align) => ({ direction: align.direction, members: [...align.members] }))
})

// ---------------------------------------------------------------------------------------------- check

type Kind = "service" | "junction" | "group"

/**
 * What is wrong with the model, in the order Mermaid finds it: groups, then services, junctions, edges and alignments.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const out: Array<Problem.Problem> = []
  const registered = new Map<string, "node" | "group">()
  const parentOf = new Map<string, string | undefined>()
  // Every id declared anywhere: a name among them is declared in the wrong order or is the wrong kind, and names something.
  const declared = new Set([...model.groups, ...model.services, ...model.junctions].map((each) => each.id))
  // The fix and the change for a name that names nothing: the nearest of `choices`, where one is near.
  const renamed = (path: string, name: string, choices: ReadonlyArray<string>, otherwise: string): Readonly<{ fix: string; change?: Problem.Edit }> =>
    Option.match(declared.has(name) ? Option.none() : Problem.closest(name, choices), {
      onNone: () => ({ fix: otherwise }),
      onSome: (value) => ({ fix: `Change it to \`"${value}"\``, change: Problem.set(path, value) })
    })
  const add = (kind: Kind, id: string, parent: string | undefined, path: string): void => {
    if (registered.has(id)) {
      out.push(Problem.make({
        code: "id-twice",
        path,
        what: `The ${kind} id "${id}" is already in use by another ${registered.get(id)}`,
        why: "Edges and alignments can't tell which one they mean",
        fix: "Give one of them another id"
      }))
    }
    if (parent !== undefined) {
      if (id === parent) out.push(Problem.make({
        code: "in-itself",
        path: `${path}.in`,
        what: `The ${kind} "${id}" is placed in itself`,
        why: "A group can't hold what holds it",
        fix: "Take the in off, or name another group",
        change: Problem.remove(`${path}.in`)
      }))
      else if (!registered.has(parent)) {
        const groups = [...registered].flatMap(([each, is]) => (is === "group" ? [each] : []))
        out.push(Problem.make({
          code: "parent-unknown",
          path: `${path}.in`,
          what: `The ${kind} "${id}" is in "${parent}", which isn't declared before it`,
          why: "A group has to exist before what is placed in it",
          ...renamed(`${path}.in`, parent, groups, `Declare the group "${parent}" first, or name one that is`)
        }))
      } else if (registered.get(parent) === "node") {
        out.push(Problem.make({
          code: "parent-not-group",
          path: `${path}.in`,
          what: `The ${kind} "${id}" is in "${parent}", which is not a group`,
          why: "Only a group holds other things",
          fix: "Name a group, or take the in off",
          change: Problem.remove(`${path}.in`)
        }))
      }
    }
    if (!registered.has(id)) registered.set(id, kind === "group" ? "group" : "node")
    parentOf.set(id, parent)
  }
  model.groups.forEach((group, index) => add("group", group.id, group.in, `groups[${index}]`))
  model.services.forEach((service, index) => add("service", service.id, service.in, `services[${index}]`))
  model.junctions.forEach((junction, index) => add("junction", junction.id, junction.in, `junctions[${index}]`))
  const nodes = new Set([...model.services, ...model.junctions].map((node) => node.id))
  model.edges.forEach((edge, index) => {
    const ends = [["from", edge.from], ["to", edge.to]] as const
    for (const [which, end] of ends) {
      const path = `edges[${index}].${which}`
      if (!registered.has(end.id)) {
        out.push(Problem.make({
          code: "edge-unknown",
          path,
          what: `An edge ${which === "from" ? "starts at" : "ends at"} "${end.id}", which nothing declares`,
          why: "It has nowhere to be drawn",
          ...renamed(`${path}.id`, end.id, [...nodes], "Declare the service or junction before the edge, or name one that exists")
        }))
      } else if (!nodes.has(end.id)) {
        out.push(Problem.make({
          code: "edge-to-group",
          path,
          what: `An edge ${which === "from" ? "starts at" : "ends at"} "${end.id}", which is a group`,
          why: "An edge joins services and junctions",
          fix: "Name a service inside the group and set its group flag to pass through the group's border"
        }))
      }
    }
    if (nodes.has(edge.from.id) && nodes.has(edge.to.id)) {
      const parent = parentOf.get(edge.from.id)
      if (parent !== undefined && parent === parentOf.get(edge.to.id)) {
        for (const [which, end] of ends) {
          if (end.group === true) {
            out.push(Problem.make({
              code: "edge-group-border",
              path: `edges[${index}].${which}.group`,
              what: `The ${which} end "${end.id}" is set to pass through its group's border, but both ends are in the same group`,
              why: "There is no border between them to pass",
              fix: "Take the group flag off",
              change: Problem.remove(`edges[${index}].${which}.group`)
            }))
          }
        }
      }
    }
  })
  model.aligns.forEach((align, index) => {
    const path = `aligns[${index}]`
    if (align.members.length < 2) {
      out.push(Problem.make({
        code: "align-few",
        path,
        what: `An alignment lists ${align.members.length} member${align.members.length === 1 ? "" : "s"}`,
        why: "Fewer than two have nothing to line up with",
        fix: "List at least two services or junctions"
      }))
    }
    const seen = new Set<string>()
    align.members.forEach((id, at) => {
      if (registered.get(id) !== "node") {
        out.push(Problem.make({
          code: "align-unknown",
          path: `${path}.members[${at}]`,
          what: `An alignment lists "${id}", which is not a service or junction`,
          why: "Only those take a place on the grid",
          ...renamed(`${path}.members[${at}]`, id, [...nodes].filter((node) => !align.members.includes(node)), "Name a service or a junction")
        }))
      }
      if (seen.has(id)) out.push(Problem.make({
        code: "align-twice",
        path: `${path}.members[${at}]`,
        what: `An alignment lists "${id}" more than once`,
        why: "A node can't be lined up with itself",
        fix: "List it once"
      }))
      seen.add(id)
    })
  })
  return out
}

// ---------------------------------------------------------------------------------------------- icons

/** Segments for one of the five icons Mermaid draws without a pack, on a 24 by 24 grid, moved to (ox, oy) and scaled. */
const glyph = (name: string, ox: number, oy: number, scale: number): ReadonlyArray<Segment> | undefined => {
  const move = (segments: ReadonlyArray<Segment>): ReadonlyArray<Segment> =>
    segments.map((segment): Segment => {
      switch (segment[0]) {
        case "M":
        case "L":
          return [segment[0], r(ox + segment[1] * scale), r(oy + segment[2] * scale)]
        case "C":
          return ["C", r(ox + segment[1] * scale), r(oy + segment[2] * scale), r(ox + segment[3] * scale), r(oy + segment[4] * scale), r(ox + segment[5] * scale), r(oy + segment[6] * scale)]
        case "Z":
          return ["Z"]
      }
    })
  const box = (x0: number, y0: number, x1: number, y1: number): ReadonlyArray<Segment> => [["M", x0, y0], ["L", x1, y0], ["L", x1, y1], ["L", x0, y1], ["Z"]]
  const line = (x0: number, y0: number, x1: number, y1: number): ReadonlyArray<Segment> => [["M", x0, y0], ["L", x1, y1]]
  switch (name) {
    case "database":
      return move([...Path.arc(12, 6, 8, 0, 360, true, 3), ...line(4, 6, 4, 18), ...line(20, 6, 20, 18), ...Path.arc(12, 18, 8, 90, 270, true, 3), ...Path.arc(12, 12, 8, 90, 270, true, 3)])
    case "server":
      return move([...box(3, 4, 21, 11), ...box(3, 13, 21, 20), ...Path.arc(7, 7.5, 0.7, 0, 360), ...Path.arc(7, 16.5, 0.7, 0, 360), ...line(11, 7.5, 17, 7.5), ...line(11, 16.5, 17, 16.5)])
    case "disk":
      return move([...box(5, 3, 19, 21), ...Path.arc(12, 10.5, 4, 0, 360), ...Path.arc(12, 10.5, 0.7, 0, 360), ...line(8, 18, 11, 18)])
    case "internet":
      return move([...Path.arc(12, 12, 9, 0, 360), ...line(3, 12, 21, 12), ...Path.arc(12, 12, 3.6, 0, 180, true, 9), ...Path.arc(12, 12, 3.6, 180, 360, true, 9)])
    case "cloud":
      return move([["M", 7, 18], ["C", 4.8, 18, 3, 16.2, 3, 14], ["C", 3, 12.2, 4.3, 10.7, 6.1, 10.1], ["C", 6.9, 7.6, 9.2, 6, 12, 6], ["C", 14.6, 6, 16.8, 7.6, 17.6, 9.6], ["C", 20, 9.9, 21.8, 11.8, 21.8, 14], ["C", 21.8, 16.2, 20, 18, 17.8, 18], ["Z"]])
    default:
      return undefined
  }
}

/** A plain glyph for an icon a page draws for itself: a rounded square with a corner turned down, as a card. */
const plain = (ox: number, oy: number, scale: number): ReadonlyArray<Segment> => {
  const p = (x: number, y: number): Point => ({ x: r(ox + x * scale), y: r(oy + y * scale) })
  const corner = Path.rounded({ x: p(4, 4).x, y: p(4, 4).y, width: 16 * scale, height: 16 * scale }, 3 * scale).segments
  return [...corner, ["M", p(8, 12).x, p(8, 12).y], ["L", p(16, 12).x, p(16, 12).y], ["M", p(8, 8.5).x, p(8, 8.5).y], ["L", p(16, 8.5).x, p(16, 8.5).y], ["M", p(8, 15.5).x, p(8, 15.5).y], ["L", p(13, 15.5).x, p(13, 15.5).y]]
}

// ---------------------------------------------------------------------------------------------- routing

const STUB = 12
const CORNER = 6
const LABEL_GAP = 4
const DOT = 3

interface Port {
  x: number
  y: number
  dx: number
  dy: number
  /** The box the route has to stay out of when it cannot leave straight. */
  x0: number
  y0: number
  x1: number
  y1: number
  /** How far short of the port an arrowhead stops: the radius of a junction's dot. */
  gap: number
  /** Set where a junction is reached through the border of its group: the line carries on to the junction. */
  wire: boolean
}

/** An orthogonal route from one port to another, each left along its side's normal. */
const route = (s: Port, e: Port): Array<number> => {
  const { x: sx, y: sy, dx: sdx, dy: sdy } = s
  const { x: ex, y: ey, dx: edx, dy: edy } = e
  const s1x = sx + sdx * STUB
  const s1y = sy + sdy * STUB
  const e1x = ex + edx * STUB
  const e1y = ey + edy * STUB
  if (sdx * edx + sdy * edy === 0) {
    const cx = sdx !== 0 ? ex : sx
    const cy = sdx !== 0 ? sy : ey
    if ((cx - sx) * sdx + (cy - sy) * sdy > 0 && (cx - ex) * edx + (cy - ey) * edy > 0) return [sx, sy, cx, cy, ex, ey]
    return sdx !== 0 ? [sx, sy, s1x, s1y, s1x, e1y, e1x, e1y, ex, ey] : [sx, sy, s1x, s1y, e1x, s1y, e1x, e1y, ex, ey]
  }
  const sideways = sdx !== 0
  const offset = sideways ? ey - sy : ex - sx
  if (sdx === -edx && sdy === -edy) {
    const ahead = (ex - sx) * sdx + (ey - sy) * sdy
    if (ahead > 0) {
      if (Math.abs(offset) < 0.5) return [sx, sy, ex, ey]
      // Turn midway between the two boxes, which is clear of both titles, when there is such a place.
      if (sideways) {
        const lo = sdx > 0 ? s.x1 : e.x1
        const hi = sdx > 0 ? e.x0 : s.x0
        const mx = lo < hi ? (lo + hi) / 2 : (sx + ex) / 2
        return [sx, sy, mx, sy, mx, ey, ex, ey]
      }
      const lo = sdy > 0 ? s.y1 : e.y1
      const hi = sdy > 0 ? e.y0 : s.y0
      const my = lo < hi ? (lo + hi) / 2 : (sy + ey) / 2
      return [sx, sy, sx, my, ex, my, ex, ey]
    }
  } else if (Math.abs(offset) >= 1) {
    if (sideways) {
      const x = sdx > 0 ? Math.max(sx, ex) + STUB : Math.min(sx, ex) - STUB
      return [sx, sy, x, sy, x, ey, ex, ey]
    }
    const y = sdy > 0 ? Math.max(sy, ey) + STUB : Math.min(sy, ey) - STUB
    return [sx, sy, sx, y, ex, y, ex, ey]
  }
  // The straight way is blocked by one of the two nodes: go between them, or around both.
  if (sideways) {
    const lane = s.y1 + STUB <= e.y0 ? (s.y1 + e.y0) / 2 : e.y1 + STUB <= s.y0 ? (e.y1 + s.y0) / 2 : Math.max(s.y1, e.y1) + STUB
    return [sx, sy, s1x, sy, s1x, lane, e1x, lane, e1x, ey, ex, ey]
  }
  const lane = s.x1 + STUB <= e.x0 ? (s.x1 + e.x0) / 2 : e.x1 + STUB <= s.x0 ? (e.x1 + s.x0) / 2 : Math.max(s.x1, e.x1) + STUB
  return [sx, sy, sx, s1y, lane, s1y, lane, e1y, ex, e1y, ex, ey]
}

const nth = (list: ReadonlyArray<number>, index: number): number => list[index] ?? 0

/** Drops repeated points and joins runs that continue in a straight line. */
const simplify = (p: ReadonlyArray<number>): Array<number> => {
  const out = [nth(p, 0), nth(p, 1)]
  for (let i = 2; i < p.length; i += 2) {
    const x = nth(p, i)
    const y = nth(p, i + 1)
    const n = out.length
    const sameX = Math.abs(x - nth(out, n - 2)) < 0.01
    const sameY = Math.abs(y - nth(out, n - 1)) < 0.01
    if (sameX && sameY) continue
    if (n >= 4 && ((sameX && Math.abs(nth(out, n - 4) - nth(out, n - 2)) < 0.01) || (sameY && Math.abs(nth(out, n - 3) - nth(out, n - 1)) < 0.01))) {
      out[n - 2] = x
      out[n - 1] = y
    } else out.push(x, y)
  }
  return out
}

type Cubic = Readonly<{ start: Point; c1: Point; c2: Point; end: Point }>

const straight = (a: Point, b: Point): Cubic => ({
  start: a,
  c1: { x: a.x + (b.x - a.x) / 3, y: a.y + (b.y - a.y) / 3 },
  c2: { x: a.x + ((b.x - a.x) * 2) / 3, y: a.y + ((b.y - a.y) * 2) / 3 },
  end: b
})

/** The route as curves: a straight run between points with each corner rounded, the ends cut short for arrowheads. */
const curvesOf = (p: ReadonlyArray<number>, startTrim: number, endTrim: number): Array<Cubic> => {
  const n = p.length / 2
  const xs = Array.from({ length: n }, (_, i) => nth(p, i * 2))
  const ys = Array.from({ length: n }, (_, i) => nth(p, i * 2 + 1))
  const trim = (at: number, toward: number, amount: number): void => {
    const len = Math.hypot(nth(xs, toward) - nth(xs, at), nth(ys, toward) - nth(ys, at))
    const t = Math.min(amount, Math.max(0, len - 1))
    if (len > 0 && t > 0) {
      xs[at] = nth(xs, at) + ((nth(xs, toward) - nth(xs, at)) / len) * t
      ys[at] = nth(ys, at) + ((nth(ys, toward) - nth(ys, at)) / len) * t
    }
  }
  trim(0, 1, startTrim)
  trim(n - 1, n - 2, endTrim)
  const curves: Array<Cubic> = []
  let from: Point = { x: nth(xs, 0), y: nth(ys, 0) }
  for (let i = 1; i < n - 1; i++) {
    const x = nth(xs, i)
    const y = nth(ys, i)
    const before = Math.hypot(x - nth(xs, i - 1), y - nth(ys, i - 1))
    const after = Math.hypot(nth(xs, i + 1) - x, nth(ys, i + 1) - y)
    const rad = Math.min(CORNER, before / 2, after / 2)
    if (rad < 0.5) {
      const corner: Point = { x, y }
      curves.push(straight(from, corner))
      from = corner
      continue
    }
    const into: Point = { x: x - ((x - nth(xs, i - 1)) / before) * rad, y: y - ((y - nth(ys, i - 1)) / before) * rad }
    const out: Point = { x: x + ((nth(xs, i + 1) - x) / after) * rad, y: y + ((nth(ys, i + 1) - y) / after) * rad }
    curves.push(straight(from, into))
    curves.push({ start: into, c1: { x: into.x + ((x - into.x) * 2) / 3, y: into.y + ((y - into.y) * 2) / 3 }, c2: { x: out.x + ((x - out.x) * 2) / 3, y: out.y + ((y - out.y) * 2) / 3 }, end: out })
    from = out
  }
  curves.push(straight(from, { x: nth(xs, n - 1), y: nth(ys, n - 1) }))
  return curves
}

// ---------------------------------------------------------------------------------------------- draw

const ICON = 48
const TEXT = 14
const SMALL = 12

/** Maps the grid lines in use to consecutive indexes, so empty rows and columns take no room. */
const rank = (values: ReadonlyArray<number>): Map<number, number> => {
  const out = new Map<number, number>()
  for (const value of [...values].sort((a, b) => a - b)) if (!out.has(value)) out.set(value, out.size)
  return out
}

type ArchNode = Readonly<{ kind: "service" | "junction"; id: string; in: string | undefined; index: number }>

interface Routed {
  k: number
  curves: Array<Cubic>
  arrows: Array<ReadonlyArray<Point>>
  label: Readonly<{ words: Words; x: number; y: number; width: number; height: number }> | undefined
}

interface ArchLayout {
  readonly nodes: ReadonlyArray<ArchNode>
  readonly labels: ReadonlyArray<Words | undefined>
  readonly boxW: ReadonlyArray<number>
  readonly boxH: ReadonlyArray<number>
  readonly edgeWords: ReadonlyArray<Words | undefined>
  readonly ends: ReadonlyArray<readonly [number, number]>
  readonly groupWords: ReadonlyArray<Words | undefined>
  readonly headW: ReadonlyArray<number>
  readonly headH: ReadonlyArray<number>
  readonly nodeCol: ReadonlyArray<number>
  readonly nodeRow: ReadonlyArray<number>
  readonly nodeParent: ReadonlyArray<number>
  readonly groupParent: ReadonlyArray<number>
  readonly X: ReadonlyArray<number>
  readonly Y: ReadonlyArray<number>
  readonly colW: ReadonlyArray<number>
  readonly rowH: ReadonlyArray<number>
  readonly c0: ReadonlyArray<number>
  readonly c1: ReadonlyArray<number>
  readonly r0: ReadonlyArray<number>
  readonly r1: ReadonlyArray<number>
  readonly insL: ReadonlyArray<number>
  readonly insR: ReadonlyArray<number>
  readonly insT: ReadonlyArray<number>
  readonly insB: ReadonlyArray<number>
  readonly innerW: number
  readonly innerH: number
  readonly badge: number
}

const layoutGrid = (model: Model, measure: Measure.Measure | undefined, tight: boolean, icons?: Label.Icons): ArchLayout => {
  const half = ICON / 2
  const groupPad = tight ? 12 : 20
  const nodes: Array<ArchNode> = [
    ...model.services.map((service, index): ArchNode => ({ kind: "service", id: service.id, in: service.in, index })),
    ...model.junctions.map((junction, index): ArchNode => ({ kind: "junction", id: junction.id, in: junction.in, index }))
  ]
  const groups = model.groups
  const N = nodes.length
  const G = groups.length
  const grid = placeOnGrid(nodes, groups, model.edges.map((edge) => ({ from: edge.from.id, to: edge.to.id, fromSide: edge.from.side, toSide: edge.to.side })), model.aligns)
  const index = new Map<string, number>()
  nodes.forEach((node, i) => index.set(node.id, i))

  // A service is its icon square with the title beneath; a junction takes the same room.
  const wrap = tight ? Math.max(ICON, 64) : Math.max(ICON * 2.25, 96)
  const labels: Array<Words | undefined> = nodes.map((node) => {
    const title = node.kind === "service" ? model.services[node.index]?.title : undefined
    return title === undefined || title === "" ? undefined : Label.layout(title, { size: TEXT, maxWidth: wrap, measure, icons, align: "middle" })
  })
  const boxW = nodes.map((_, i) => Math.max(ICON, 2 * Math.ceil((labels[i]?.width ?? 0) / 2)))
  const boxH = nodes.map((_, i) => {
    const words = labels[i]
    return ICON + (words === undefined ? 0 : LABEL_GAP + words.height)
  })

  const colValues: Array<number> = [...grid.col]
  const rowValues: Array<number> = [...grid.row]
  for (const [g, empty] of grid.groupEmpty.entries()) {
    if (!empty) continue
    colValues.push(nth(grid.groupCol, g))
    rowValues.push(nth(grid.groupRow, g))
  }
  const colOf = rank(colValues)
  const rowOf = rank(rowValues)
  const C = colOf.size
  const R = rowOf.size
  const colW: Array<number> = new Array<number>(C).fill(0)
  const rowH: Array<number> = new Array<number>(R).fill(0)
  const gap = tight ? Math.max(24, 2 * STUB) : Math.max(40, Math.round(ICON * 0.75))
  const gapX: Array<number> = new Array<number>(C).fill(gap)
  const gapY: Array<number> = new Array<number>(R).fill(gap)
  const nodeCol: Array<number> = []
  const nodeRow: Array<number> = []
  for (let i = 0; i < N; i++) {
    const c = colOf.get(nth(grid.col, i)) ?? 0
    const rw = rowOf.get(nth(grid.row, i)) ?? 0
    nodeCol.push(c)
    nodeRow.push(rw)
    colW[c] = Math.max(nth(colW, c), nth(boxW, i))
    rowH[rw] = Math.max(nth(rowH, rw), nth(boxH, i))
  }
  for (const [g, empty] of grid.groupEmpty.entries()) {
    if (!empty) continue
    const c = colOf.get(nth(grid.groupCol, g)) ?? 0
    const rw = rowOf.get(nth(grid.groupRow, g)) ?? 0
    colW[c] = Math.max(nth(colW, c), ICON)
    rowH[rw] = Math.max(nth(rowH, rw), half)
  }

  // An edge label needs the gap its edge crosses to be wide enough to hold it.
  // A title that draws nothing, as one of an icon the page gives no drawing for, is no label.
  const edgeWords = model.edges.map((edge) => {
    const words = edge.title === undefined || edge.title === "" ? undefined : Label.layout(edge.title, { size: SMALL, maxWidth: 160, measure, icons, align: "middle" })
    return words === undefined || Label.empty(words) ? undefined : words
  })
  const ends = model.edges.map((edge) => [index.get(edge.from.id) ?? -1, index.get(edge.to.id) ?? -1] as const)
  model.edges.forEach((_, k) => {
    const pair = ends[k]
    const label = edgeWords[k]
    if (pair === undefined || label === undefined) return
    const [a, b] = pair
    if (a < 0 || b < 0) return
    if (nth(nodeCol, a) !== nth(nodeCol, b)) {
      const c = Math.min(nth(nodeCol, a), nth(nodeCol, b))
      gapX[c] = Math.max(nth(gapX, c), Math.ceil(label.width) + 28)
    } else {
      colW[nth(nodeCol, a)] = Math.max(nth(colW, nth(nodeCol, a)), 2 * Math.ceil(label.width / 2) + 8)
      if (nth(nodeRow, a) !== nth(nodeRow, b)) {
        const rw = Math.min(nth(nodeRow, a), nth(nodeRow, b))
        gapY[rw] = Math.max(nth(gapY, rw), Math.ceil(label.height) + 24)
      }
    }
  })

  // Room around each group, kept on the rows and columns at its edges. A group that shares an edge with a group
  // inside it stands that much further out. Children come after their parents, so walking backwards settles
  // every group before the one that holds it.
  const badge = Math.round(TEXT * 1.25)
  const groupWords = groups.map((group) => (group.title === undefined || group.title === "" ? undefined : Label.layout(group.title, { size: TEXT, maxWidth: tight ? 160 : 320, measure, icons, weight: 600 })))
  const c0 = groups.map((_, g) => colOf.get(nth(grid.groupCol, g)) ?? 0)
  const c1 = groups.map((_, g) => colOf.get(nth(grid.groupCol, g) + nth(grid.groupCols, g) - 1) ?? 0)
  const r0 = groups.map((_, g) => rowOf.get(nth(grid.groupRow, g)) ?? 0)
  const r1 = groups.map((_, g) => rowOf.get(nth(grid.groupRow, g) + nth(grid.groupRows, g) - 1) ?? 0)
  const insL: Array<number> = new Array<number>(G).fill(0)
  const insR: Array<number> = new Array<number>(G).fill(0)
  const insT: Array<number> = new Array<number>(G).fill(0)
  const insB: Array<number> = new Array<number>(G).fill(0)
  const headW = groups.map((group, g) => {
    const icon = group.icon === undefined ? 0 : badge
    const words = groupWords[g]
    return (words?.width ?? 0) + icon + (words !== undefined && words.width > 0 && icon > 0 ? 6 : 0)
  })
  const headH = groups.map((group, g) => Math.max(groupWords[g]?.height ?? 0, group.icon === undefined ? 0 : badge))
  const colL: Array<number> = new Array<number>(C).fill(0)
  const colR: Array<number> = new Array<number>(C).fill(0)
  const rowT: Array<number> = new Array<number>(R).fill(0)
  const rowB: Array<number> = new Array<number>(R).fill(0)
  for (let g = G - 1; g >= 0; g--) {
    const left = groupPad + nth(insL, g)
    let right = groupPad + nth(insR, g)
    const top = (nth(headH, g) > 0 ? Math.max(groupPad, nth(headH, g) + 12) : groupPad) + nth(insT, g)
    const bottom = groupPad + nth(insB, g)
    if (nth(headW, g) > 0) {
      let inner = left + right
      for (let c = nth(c0, g); c <= nth(c1, g); c++) inner += nth(colW, c) + (c < nth(c1, g) ? nth(colR, c) + nth(gapX, c) + nth(colL, c + 1) : 0)
      if (nth(headW, g) + 20 > inner) right += Math.ceil(nth(headW, g) + 20 - inner)
    }
    insL[g] = left
    insR[g] = right
    insT[g] = top
    insB[g] = bottom
    colL[nth(c0, g)] = Math.max(nth(colL, nth(c0, g)), left)
    colR[nth(c1, g)] = Math.max(nth(colR, nth(c1, g)), right)
    rowT[nth(r0, g)] = Math.max(nth(rowT, nth(r0, g)), top)
    rowB[nth(r1, g)] = Math.max(nth(rowB, nth(r1, g)), bottom)
    const p = nth(grid.groupParent, g)
    if (p < 0) continue
    if (nth(c0, p) === nth(c0, g)) insL[p] = Math.max(nth(insL, p), left)
    if (nth(c1, p) === nth(c1, g)) insR[p] = Math.max(nth(insR, p), right)
    if (nth(r0, p) === nth(r0, g)) insT[p] = Math.max(nth(insT, p), top)
    if (nth(r1, p) === nth(r1, g)) insB[p] = Math.max(nth(insB, p), bottom)
  }

  const X: Array<number> = new Array<number>(C).fill(0)
  const Y: Array<number> = new Array<number>(R).fill(0)
  let innerW = 0
  for (let c = 0; c < C; c++) {
    X[c] = innerW + nth(colL, c)
    innerW = nth(X, c) + nth(colW, c) + nth(colR, c) + (c < C - 1 ? nth(gapX, c) : 0)
  }
  let innerH = 0
  for (let rw = 0; rw < R; rw++) {
    Y[rw] = innerH + nth(rowT, rw)
    innerH = nth(Y, rw) + nth(rowH, rw) + nth(rowB, rw) + (rw < R - 1 ? nth(gapY, rw) : 0)
  }
  return {
    nodes, labels, boxW, boxH, edgeWords, ends, groupWords, headW, headH, nodeCol, nodeRow,
    nodeParent: grid.nodeParent, groupParent: grid.groupParent, X, Y, colW, rowH, c0, c1, r0, r1, insL, insR, insT, insB, innerW, innerH, badge
  }
}

const routeAllEdges = (model: Model, laid: ArchLayout) => {
  const half = ICON / 2
  const { nodes, labels, boxW, boxH, edgeWords, ends, nodeCol, nodeRow, nodeParent, X, Y, colW, rowH, c0, c1, r0, r1, insL, insR, insT, insB } = laid
  const left = (g: number): number => nth(X, nth(c0, g)) - nth(insL, g)
  const right = (g: number): number => nth(X, nth(c1, g)) + nth(colW, nth(c1, g)) + nth(insR, g)
  const top = (g: number): number => nth(Y, nth(r0, g)) - nth(insT, g)
  const bottom = (g: number): number => nth(Y, nth(r1, g)) + nth(rowH, nth(r1, g)) + nth(insB, g)
  const centerX = (i: number): number => nth(X, nth(nodeCol, i)) + nth(colW, nth(nodeCol, i)) / 2

  let minX = 0
  let minY = 0
  let maxX = laid.innerW
  let maxY = laid.innerH

  const port = (i: number, side: number, viaGroup: boolean | undefined): Port => {
    const dx = nth(DIRECTION_X, side)
    const dy = nth(DIRECTION_Y, side)
    const cx = centerX(i)
    const y = nth(Y, nth(nodeRow, i))
    const bw = nth(boxW, i)
    const bh = nth(boxH, i)
    const isJunction = nodes[i]?.kind === "junction"
    const p: Port = { x: cx, y: y + half, dx, dy, x0: cx - bw / 2, y0: y, x1: cx + bw / 2, y1: y + bh, gap: 0, wire: false }
    if (isJunction) {
      p.x0 = p.x1 = cx
      p.y0 = p.y1 = p.y
      p.gap = DOT
    } else if (dx !== 0) p.x = cx + dx * half
    else p.y = dy < 0 ? y : y + bh + (labels[i] === undefined ? 0 : 2)
    const g = viaGroup === true ? nth(nodeParent, i) : -1
    if (g >= 0) {
      p.x0 = left(g)
      p.x1 = right(g)
      p.y0 = top(g)
      p.y1 = bottom(g)
      p.gap = 0
      p.wire = isJunction
      if (dx !== 0) p.x = dx < 0 ? p.x0 : p.x1
      else p.y = dy < 0 ? p.y0 : p.y1
    }
    return p
  }

  const routed: Array<Routed> = []
  /** Vertical runs of the edges, to keep group titles out from under them. */
  const runs: Array<number> = []
  const TRIM = 9
  const head = (tip: Point, dx: number, dy: number): ReadonlyArray<Point> => Geometry.arrowhead(tip, dx, dy, 9, 4.5)
  model.edges.forEach((edge, k) => {
    const pair = ends[k]
    if (pair === undefined) return
    const [a, b] = pair
    if (a < 0 || b < 0) return
    const s = port(a, sideIndex(edge.from.side), edge.from.group)
    const e = port(b, sideIndex(edge.to.side), edge.to.group)
    if (s.x === e.x && s.y === e.y && s.dx === e.dx) {
      // An edge from a side back to the same side: part the two ends so it shows as a loop.
      s.x -= 8 * Math.abs(s.dy)
      s.y -= 8 * Math.abs(s.dx)
      e.x += 8 * Math.abs(s.dy)
      e.y += 8 * Math.abs(s.dx)
    }
    const path = route(s, e)
    if (s.wire) path.unshift(centerX(a), nth(Y, nth(nodeRow, a)) + half)
    if (e.wire) path.push(centerX(b), nth(Y, nth(nodeRow, b)) + half)
    const points = simplify(path)
    if (points.length < 4) return
    const startArrow = edge.from.arrow === true
    const endArrow = edge.to.arrow === true
    const curves = curvesOf(points, startArrow && !s.wire ? TRIM + s.gap : 0, endArrow && !e.wire ? TRIM + e.gap : 0)
    const arrows: Array<ReadonlyArray<Point>> = []
    if (startArrow) arrows.push(head({ x: s.x + s.dx * s.gap, y: s.y + s.dy * s.gap }, -s.dx, -s.dy))
    if (endArrow) arrows.push(head({ x: e.x + e.dx * e.gap, y: e.y + e.dy * e.gap }, -e.dx, -e.dy))
    let best = -1
    let bestLength = -1
    let flat = -1
    let flatLength = -1
    for (let i = 0; i < points.length; i += 2) {
      minX = Math.min(minX, nth(points, i) - 4)
      maxX = Math.max(maxX, nth(points, i) + 4)
      minY = Math.min(minY, nth(points, i + 1) - 4)
      maxY = Math.max(maxY, nth(points, i + 1) + 4)
    }
    for (let i = 0; i + 3 < points.length; i += 2) {
      const horizontal = Math.abs(nth(points, i + 1) - nth(points, i + 3)) < 0.01
      const length = Math.abs(nth(points, i) - nth(points, i + 2)) + Math.abs(nth(points, i + 1) - nth(points, i + 3))
      if (!horizontal) runs.push(nth(points, i), Math.min(nth(points, i + 1), nth(points, i + 3)), Math.max(nth(points, i + 1), nth(points, i + 3)))
      if (length > bestLength) {
        best = i
        bestLength = length
      }
      if (horizontal && length > flatLength) {
        flat = i
        flatLength = length
      }
    }
    const words = edgeWords[k]
    let label: Routed["label"]
    if (words !== undefined) {
      const w = Math.ceil(words.width) + 16
      const h = Math.max(24, Math.ceil(words.height) + 8)
      const at = flatLength >= words.width + 8 ? flat : best
      let x = (nth(points, at) + nth(points, at + 2)) / 2
      let y = (nth(points, at + 1) + nth(points, at + 3)) / 2
      const upright = Math.abs(nth(points, at) - nth(points, at + 2)) < 0.01
      // On a short run next to a node the label would land on the node, so it moves off to the side.
      for (const p of [s, e]) {
        if (x + w / 2 <= p.x0 || x - w / 2 >= p.x1 || y + h / 2 <= p.y0 || y - h / 2 >= p.y1) continue
        if (upright) x = x >= (p.x0 + p.x1) / 2 ? p.x1 + w / 2 + 4 : p.x0 - w / 2 - 4
        else y = y >= (p.y0 + p.y1) / 2 ? p.y1 + h / 2 + 4 : p.y0 - h / 2 - 4
      }
      minX = Math.min(minX, x - w / 2)
      maxX = Math.max(maxX, x + w / 2)
      minY = Math.min(minY, y - h / 2)
      maxY = Math.max(maxY, y + h / 2)
      label = { words, x: x - w / 2, y: y - h / 2, width: w, height: h }
    }
    routed.push({ k, curves, arrows, label })
  })
  return { routed, runs, minX, minY, maxX, maxY }
}

const drawAt = (model: Model, measure: Measure.Measure | undefined, tight: boolean, icons?: Label.Icons): Readonly<{ marks: ReadonlyArray<Mark>; width: number; height: number }> => {
  const half = ICON / 2
  const laid = layoutGrid(model, measure, tight, icons)
  const { routed, runs, minX, minY, maxX, maxY } = routeAllEdges(model, laid)
  const { nodes, labels, groupWords, headW, headH, nodeCol, nodeRow, groupParent, X, Y, colW, rowH, c0, c1, r0, r1, insL, insR, insT, insB, badge } = laid
  const groups = model.groups

  const left = (g: number): number => nth(X, nth(c0, g)) - nth(insL, g)
  const right = (g: number): number => nth(X, nth(c1, g)) + nth(colW, nth(c1, g)) + nth(insR, g)
  const top = (g: number): number => nth(Y, nth(r0, g)) - nth(insT, g)
  const bottom = (g: number): number => nth(Y, nth(r1, g)) + nth(rowH, nth(r1, g)) + nth(insB, g)
  const centerX = (i: number): number => nth(X, nth(nodeCol, i)) + nth(colW, nth(nodeCol, i)) / 2

  const title = Frame.title(model.title, { measure })
  const titleHeight = title?.height ?? 0
  const inner = Math.max(maxX - minX, title?.words.width ?? 0)
  const ox = Frame.PAD - minX + (inner - (maxX - minX)) / 2
  const oy = Frame.PAD + titleHeight - minY
  const width = Math.ceil(inner + 2 * Frame.PAD)
  const height = Math.ceil(maxY - minY + titleHeight + 2 * Frame.PAD)
  const px = (x: number): number => r(x + ox)
  const py = (y: number): number => r(y + oy)
  const at = (point: Point): Point => ({ x: px(point.x), y: py(point.y) })

  const marks: Array<Mark> = [...Frame.marks(title, width)]

  // Groups: the outermost first, so what is inside is drawn over it.
  const depthOf = (g: number): number => {
    let d = 0
    for (let p = nth(groupParent, g); p >= 0; p = nth(groupParent, p)) d++
    return d
  }
  const groupOrder = groups.map((_, g) => g).sort((a, b) => depthOf(a) - depthOf(b) || a - b)
  for (const g of groupOrder) {
    const group = groups[g]
    if (group === undefined) continue
    const x = left(g)
    const y = top(g)
    const w = right(g) - x
    const id = `frame:${group.id}`
    const of: Of = ["groups", g]
    marks.push({ id, role: "frame", of, shape: { type: "box", x: px(x), y: py(y), width: r(w), height: r(bottom(g) - y), radius: 12 }, fill: "frame-bg", stroke: "frame-line" })
    const words = groupWords[g]
    if (nth(headW, g) > 0) {
      // The title starts at the left, or after the edges that come down through that corner.
      const band = y + nth(headH, g) + 12
      const crossings: Array<number> = []
      for (let i = 0; i < runs.length; i += 3) {
        if (nth(runs, i + 1) < band && nth(runs, i + 2) > y && nth(runs, i) > x && nth(runs, i) < x + w) crossings.push(nth(runs, i))
      }
      crossings.sort((a, b) => a - b)
      crossings.push(x + w - 4)
      let start = x + 10
      for (const crossing of crossings) {
        if (crossing - 6 - start >= nth(headW, g)) break
        start = Math.max(start, crossing + 6)
      }
      if (start + nth(headW, g) > x + w - 4) start = x + 10
      const cy = y + 6 + nth(headH, g) / 2
      let textX = start
      // The page's own icon by that name first, as Pele draws one, then Mermaid's five, then a plain glyph.
      const own = group.icon === undefined ? undefined : Label.icon(group.icon, icons, badge)
      if (group.icon !== undefined && own !== undefined) {
        marks.push({ id: `${id}:icon`, role: "frame-icon", of: [...of, "icon"], shape: { type: "text", x: px(start), y: py(cy - badge / 2), width: badge, height: badge }, fill: "muted", words: own, title: group.icon })
        textX += badge + 6
      } else if (group.icon !== undefined) {
        const segments = glyph(group.icon, px(start), py(cy - badge / 2), badge / 24) ?? plain(px(start), py(cy - badge / 2), badge / 24)
        marks.push({ id: `${id}:icon`, role: "frame-icon", of: [...of, "icon"], shape: { type: "path", segments }, fill: "none", stroke: "muted", strokeWidth: 1.4, title: group.icon })
        textX += badge + 6
      }
      if (words !== undefined) {
        marks.push(Text.mark(`${id}:label`, "frame-label", [...of, "title"], words, { x: textX + ox, align: "start", top: cy - words.height / 2 + oy, fill: "muted" }))
      }
    }
  }

  // Edges, then their labels.
  const ids = GraphMarks.edgeIds(endsOf(model))
  const edgeId = (k: number): string => ids[k] ?? `edge:${k}`
  // A line is called as the stack calls it.
  const called = callable(model)
  for (const item of routed) {
    const id = edgeId(item.k)
    const edge = model.edges[item.k]
    if (edge === undefined) continue
    const name = lineNameOf(called, edge.from.id, edge.to.id, edge.title)
    marks.push({ id, role: "line", of: ["edges", item.k], shape: Path.curves(item.curves.map((curve) => ({ start: at(curve.start), c1: at(curve.c1), c2: at(curve.c2), end: at(curve.end) }))), stroke: "line", strokeWidth: 1.25, name, press: true })
    item.arrows.forEach((points, i) => marks.push({ id: `${id}:arrow:${i}`, role: "arrow", of: ["edges", item.k], shape: Path.polygon(points.map(at)), fill: "line" }))
  }
  for (const item of routed) {
    if (item.label === undefined) continue
    marks.push({
      id: `${edgeId(item.k)}:label`,
      role: "label",
      of: ["edges", item.k, "title"],
      shape: { type: "box", x: px(item.label.x), y: py(item.label.y), width: item.label.width, height: item.label.height, radius: item.label.height / 2 },
      fill: "bg",
      stroke: "line-faint",
      words: item.label.words,
      press: true
    })
  }

  // Nodes.
  const iconSide = ICON * 0.5
  nodes.forEach((node, i) => {
    const cx = centerX(i)
    const y = nth(Y, nth(nodeRow, i))
    const id = `node:${node.id}`
    if (node.kind === "junction") {
      const dotX = px(cx)
      const dotY = py(y + half)
      marks.push({ id, role: "node", of: ["junctions", node.index], shape: { type: "box", x: r(dotX - 12), y: r(dotY - 12), width: 24, height: 24 }, fill: "none", stroke: "none", press: true })
      marks.push({ id: `${id}:dot`, role: "node-detail", of: ["junctions", node.index], shape: { type: "ellipse", cx: dotX, cy: dotY, rx: DOT, ry: DOT }, fill: "line" })
      return
    }
    const service = model.services[node.index]
    if (service === undefined) return
    const of: Of = ["services", node.index]
    marks.push({ id, role: "node", of, shape: { type: "box", x: px(cx - half), y: py(y), width: ICON, height: ICON, radius: 8 }, fill: "bg", stroke: "line", press: true })
    const own = service.icon === undefined ? undefined : Label.icon(service.icon, icons, iconSide)
    if (service.icon !== undefined && own !== undefined) {
      marks.push({ id: `${id}:icon`, role: "node-icon", of: [...of, "icon"], shape: { type: "text", x: px(cx - iconSide / 2), y: py(y + (ICON - iconSide) / 2), width: iconSide, height: iconSide }, fill: "fg", words: own, title: service.icon })
    } else if (service.icon !== undefined) {
      const segments = glyph(service.icon, px(cx - iconSide / 2), py(y + (ICON - iconSide) / 2), iconSide / 24) ?? plain(px(cx - iconSide / 2), py(y + (ICON - iconSide) / 2), iconSide / 24)
      marks.push({ id: `${id}:icon`, role: "node-icon", of: [...of, "icon"], shape: { type: "path", segments }, fill: "none", stroke: "fg", strokeWidth: 1.5, title: service.icon })
    } else if (service.text !== undefined) {
      const size = Math.max(6, Math.round(TEXT * 0.75))
      const lines = Math.max(1, Math.floor((ICON - 4) / (Label.layout("A", { size, measure }).lineHeight || 1)))
      const words = Text.words(service.text, { size, measure, width: ICON - 8, fit: "ellipsis", lines }) ?? Text.words("…", { size, measure })
      marks.push(Text.mark(`${id}:text`, "node-icon-text", [...of, "text"], words, { x: cx - words.width / 2 + ox, align: "start", top: y + half - words.height / 2 + oy, fill: "fg" }))
    }
    const words = labels[i]
    if (words !== undefined) {
      marks.push(Text.mark(`${id}:label`, "node-label", [...of, "title"], words, { x: cx - words.width / 2 + ox, align: "start", top: y + ICON + LABEL_GAP + oy, fill: "fg" }))
    }
  })
  return { marks, width, height }
}

/**
 * The architecture diagram for a room too narrow for its drawing, as a stack: each service a card in one column,
 * its icon beside its title at the size the wide drawing sets it, each group a frame around what it holds, and
 * each edge said under the service it leaves. A junction is passed through: an edge into one is said as each
 * edge out of it, "→ Product Tracking and Reporting", so the column says where a service's line goes.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const stackOf = (model: Model, measure?: Measure.Measure, icons?: Label.Icons): Stack.Stack => {
  const junctions = new Set(model.junctions.map((junction) => junction.id))
  const called = callable(model)
  const words = (id: string): string => {
    const service = model.services.find((candidate) => candidate.id === id)
    return service?.title ?? service?.text ?? id
  }
  const lines: Array<Omit<Stack.Line, "id">> = []
  const named: Array<number | Stack.Ends> = []
  model.services.forEach((service) => {
    // Each way on from the service, through any junctions, with the edge it ends on and whether it starts with a head.
    const walk = (from: string, back: boolean, seen: ReadonlySet<string>): void =>
      model.edges.forEach((edge, index) => {
        if (edge.from.id !== from) return
        const starts = from === service.id ? edge.from.arrow === true : back
        if (junctions.has(edge.to.id)) {
          if (!seen.has(edge.to.id)) walk(edge.to.id, starts, new Set([...seen, edge.to.id]))
          return
        }
        const end = words(edge.to.id)
        named.push(from === service.id ? index : { from: service.id, to: edge.to.id })
        lines.push({
          from: `node:${service.id}`,
          to: `node:${edge.to.id}`,
          end,
          ...(edge.title === undefined ? {} : { label: edge.title }),
          of: ["edges", index],
          way: edge.to.arrow === true ? (starts ? "both" : "to") : starts ? "from" : "none",
          name: lineNameOf(called, service.id, edge.to.id, edge.title)
        })
      })
    walk(service.id, false, new Set([service.id]))
  })
  const ids = Stack.lineIds(endsOf(model), named)
  return {
    cards: model.services.map((service, index): Stack.Card => ({
      id: `node:${service.id}`,
      ...(service.in === undefined ? {} : { group: service.in }),
      draw: ({ x, y, width }) => {
        const id = `node:${service.id}`
        const of: Of = ["services", index]
        const side = 24
        const shown = service.icon !== undefined || service.text !== undefined
        const left = shown ? side + 20 : 12
        const title = Label.layout(service.title ?? "", { size: TEXT, maxWidth: Math.max(40, width - left - 12), measure, icons, align: "start" })
        const height = Math.max(ICON, Math.ceil(title.height + 20))
        const top = y + (height - side) / 2
        const own = service.icon === undefined ? undefined : Label.icon(service.icon, icons, side)
        const marks: Array<Mark> = [{ id, role: "node", of, shape: { type: "box", x, y, width, height, radius: 8 }, fill: "bg", stroke: "line", press: true }]
        if (service.icon !== undefined && own !== undefined) {
          marks.push({ id: `${id}:icon`, role: "node-icon", of: [...of, "icon"], shape: { type: "text", x: x + 10, y: top, width: side, height: side }, fill: "fg", words: own, title: service.icon })
        } else if (service.icon !== undefined) {
          const segments = glyph(service.icon, x + 10, top, 1) ?? plain(x + 10, top, 1)
          marks.push({ id: `${id}:icon`, role: "node-icon", of: [...of, "icon"], shape: { type: "path", segments }, fill: "none", stroke: "fg", strokeWidth: 1.5, title: service.icon })
        } else if (service.text !== undefined) {
          const text = Text.words(service.text, { size: SMALL - 2, measure, width: side + 4, fit: "ellipsis", lines: 2 }) ?? Text.words("…", { size: SMALL - 2, measure })
          marks.push({ id: `${id}:text`, role: "node-icon-text", of: [...of, "text"], shape: { type: "text", x: x + 8, y: y + (height - text.height) / 2, width: side + 4, height: text.height }, fill: "fg", words: text })
        }
        if (title.lines.length > 0 && (service.title ?? "") !== "") {
          marks.push(Text.mark(`${id}:label`, "node-label", [...of, "title"], title, { x: x + left, top: y + (height - title.height) / 2, round: false, fill: "fg" }))
        }
        return { height, marks }
      }
    })),
    lines: lines.map((line, at) => ({ ...line, id: ids[at] ?? "" })),
    groups: model.groups.map((group, index) => ({ id: group.id, label: group.title ?? "", of: ["groups", index], labelOf: ["groups", index, "title"], ...(group.in === undefined ? {} : { group: group.in }) }))
  }
}

const titleOf = (model: Model): string => Prose.titleOf("Architecture diagram", model.title)

/**
 * The architecture diagram's forms by room: loose, as written; tight, its groups and gaps drawn closer; and the stack,
 * in any room neither fits across.
 */
const FORMS: ReadonlyArray<Forming.Form> = [{ name: "loose", set: {} }, { name: "tight", set: {} }, Forming.fallback({ name: "stack", set: {} })]

const draw: Type.Type<Model>["draw"] = (model, options) => {
  const picture = { title: titleOf(model), ...(model.accDescr === undefined ? {} : { description: Label.decode(model.accDescr) }) }
  if (options?.form !== "stack") {
    const drawn = drawAt(model, options?.measure, options?.form === "tight", options?.icons)
    return { ...picture, width: drawn.width, height: drawn.height, marks: drawn.marks }
  }
  // A stack, under the title where there is one.
  const stacked = Stack.draw(stackOf(model, options.measure, options.icons), { room: options.room ?? 0, measure: options.measure, icons: options.icons })
  const heading = Frame.title(model.title, { measure: options.measure, width: stacked.width })
  const below = heading?.height ?? 0
  const marks = PictureOf.move({ ...picture, width: stacked.width, height: stacked.height, marks: stacked.marks }, 0, below).marks
  return {
    ...picture,
    width: stacked.width,
    height: stacked.height + below,
    marks: [...Frame.marks(heading, stacked.width, 0), ...marks]
  }
}

// ---------------------------------------------------------------------------------------------- words

const SIDE_WORD: Readonly<Record<Side, string>> = { L: "left", R: "right", T: "top", B: "bottom" }

const nameOf = (model: Model, id: string): string => {
  const service = model.services.find((candidate) => candidate.id === id)
  if (service?.title !== undefined && !Label.blank(service.title)) return Label.decode(service.title)
  const group = model.groups.find((candidate) => candidate.id === id)
  return group?.title !== undefined && !Label.blank(group.title) ? Label.decode(group.title) : id
}

/**
 * The architecture diagram as a type: its name, and the functions over its model that title, check, draw and describe
 * it.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = Type.make({
  name: "architecture",
  title: titleOf,
  check,
  draw,
  forms: () => FORMS,
  describe: (model) => {
    const out = [Prose.heading(titleOf(model)), ""]
    if (model.accDescr !== undefined) out.push(Label.decode(model.accDescr), "")
    const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`
    out.push(`${count(model.services.length, "service")}, ${count(model.junctions.length, "junction")} and ${count(model.groups.length, "group")}.`, "")
    const inside = (id: string | undefined): ReadonlyArray<string> => [
      ...model.services.filter((service) => service.in === id).map((service) => nameOf(model, service.id)),
      ...model.junctions.filter((junction) => junction.in === id).map((junction) => `junction ${junction.id}`)
    ]
    const outside = inside(undefined)
    if (outside.length > 0) out.push(`- Outside any group: ${outside.join(", ")}`)
    for (const group of model.groups) {
      const members = inside(group.id)
      const nested = model.groups.filter((other) => other.in === group.id).map((other) => nameOf(model, other.id))
      out.push(`- ${nameOf(model, group.id)}${group.in === undefined ? "" : ` (in ${nameOf(model, group.in)})`}: ${[...members, ...nested.map((name) => `the group ${name}`)].join(", ") || "empty"}`)
    }
    if (model.edges.length > 0) {
      out.push("", "Edges:")
      for (const edge of model.edges) {
        const arrow = edge.from.arrow === true && edge.to.arrow === true ? "both ways" : edge.to.arrow === true ? "to" : edge.from.arrow === true ? "from" : "to"
        out.push(`- ${nameOf(model, edge.from.id)} (${SIDE_WORD[edge.from.side]}) ${arrow} ${nameOf(model, edge.to.id)} (${SIDE_WORD[edge.to.side]})${edge.title === undefined || Label.blank(edge.title) ? "" : `, ${Label.decode(edge.title)}`}`)
      }
    }
    if (model.aligns.length > 0) {
      out.push("", "Alignments:")
      for (const align of model.aligns) out.push(`- In a ${align.direction}: ${align.members.map((id) => nameOf(model, id)).join(", ")}`)
    }
    return out.join("\n")
  }
})
