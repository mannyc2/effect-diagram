/**
 * A flow as one rail of stops, drawn as a picture: the flowchart's rail form (decision 4), for a room too narrow
 * for its drawing, such as a phone's. Each node is a stop on the rail, a card beside its dot with no box around it,
 * and an edge's words are a caption between two stops. A stop the flow ends at leaves the rail on a tick and ends
 * in a ring, an edge to a stop drawn elsewhere names it, and where two or more ways run on the reader picks one: the
 * rail under the choice is that way's, and the stop the ways meet at says so. Ways the diagram gives a name each are
 * one control. Others are the rail and, at the fork, the first stop of each other way to press. A fork no reader
 * has picked a way at shows the way a pinned stop, or the step being read, is on. With no `ways` every way is drawn,
 * one under another, as a still has no reader to pick one.
 *
 * It's a picture like any other, so the board, an SVG, a PNG or a second framework shows it: a stop is a card mark
 * (`node:` and its id, as the flow's drawing names it), a pin or a step lights it by its `of`, and a way to pick is a
 * mark a reader presses whose `of` names the fork and the way, `["ways", fork, to]`, as `Mark.wayOf` reads it.
 */
import type { Diagram, Group, Node } from "../../model/Diagram.ts"
import * as Mark from "../../model/Mark.ts"
import type { Mark as MarkType, Of, Picture, Segment, Tone, Words } from "../../model/Mark.ts"
import * as Rail from "../layout/Rail.ts"
import * as Label from "../../text/Label.ts"
import type * as Measure from "../text/Measure.ts"
import { edgeIds } from "./GraphMarks.ts"

export type Options = Readonly<{
  /** The room across, in pixels. 360 when left out. */
  room?: number | undefined
  /** How tall each stop's card was measured, by its mark's id, as `Type.At`'s `sizes` gives it. */
  sizes?: Readonly<Record<string, Readonly<{ width?: number | undefined; height?: number | undefined }>>> | undefined
  /** The way a reader took at each fork, by the fork's key (`START` for the flow's starts). Left out, every way is drawn. */
  ways?: Readonly<Record<string, string>> | undefined
  /** The mark a reader pinned, by its id: a fork no way was picked at shows the way it's on. */
  pinned?: string | undefined
  /** The step being read, counted from 0: a fork no way was picked at, and no pin holds, shows the way its stops are on. */
  step?: number | undefined
  measure?: Measure.Measure | undefined
}>

/** The flow's starts, where it has more than one, as a fork's key in `ways`. */
export const START = ""

// The rail's measures, as board.css drew it: the line's middle, where a row's words and cards start, where a stop
// beside the rail starts, where a stop named from elsewhere starts, a row's room above and below, how far down a
// row its dot sits (the middle of a card's first line), the words' size and line, an edge's row's least height, the
// least a stop takes down (a press's least size), and the gaps between ways and between named ways.
const ROOM = 360
const X = 5
const IN = 24
const ASIDE = 40
const REF = 22
const PAD = 6
const AT = 18
const AT_REF = 23
const TEXT = 15
const LINE = 22
const NOTE = 13
const NOTE_LINE = 19
const VIA = 28
const LEAST = 24
const EACH = 10
const WAY = { least: 120, height: 40, pad: 3, gap: 2, x: 10, y: 6 } as const
const OR_GAP = 16
const JUMP = { x: 12, y: 5, gap: 6, radius: 17 } as const

const FAINT: Tone = "line-faint"
const STRONG: Tone = "muted"

type Row =
  | Readonly<{ type: "stop"; node: string; depth: number }>
  | Readonly<{ type: "via"; edges: ReadonlyArray<number>; isSaid: boolean; depth: number }>
  | Readonly<{ type: "aside"; aside: Rail.Aside; from: string | undefined; isNear: boolean; depth: number }>
  | Readonly<{ type: "fork"; key: string; ways: ReadonlyArray<Rail.Way>; taken: number; isNamed: boolean; depth: number }>
  | Readonly<{ type: "each"; key: string; ways: ReadonlyArray<Readonly<{ name: string | undefined; rows: ReadonlyArray<Row> }>>; depth: number }>
  | Readonly<{ type: "meet"; depth: number }>
  | Readonly<{ type: "part"; label: string | undefined; depth: number }>

const hasWords = (text: string | undefined): text is string => text !== undefined && text.trim() !== ""

const hasLabel = (group: Group | undefined): group is Group & { label: string } => group?.label !== undefined && group.label.trim() !== ""

const chainOf = (groups: ReadonlyArray<Group>, id: string | undefined, inner: ReadonlyArray<string> = []): ReadonlyArray<string> =>
  id === undefined || inner.includes(id) ? inner : chainOf(groups, groups.find((group) => group.id === id)?.group, [id, ...inner])

/** What the rows and the marks read of a flow: its nodes by id, its edges' words and marks' ids, what a stop is part of, and the stops it ends at. */
type Flow = Readonly<{
  diagram: Diagram
  ids: ReadonlyArray<string>
  nodeAt: (id: string | undefined) => Node | undefined
  nodeOf: (id: string) => Of
  wordsOf: (edges: ReadonlyArray<number>) => string | undefined
  laneOf: (node: Node | undefined) => string | undefined
  partOf: (id: string | undefined) => string | undefined
  /** What the diagram calls a way on: its edge's words, or the lane it starts where the fork is in another. */
  nameOf: (way: Readonly<{ to: string; edges: ReadonlyArray<number> }>, from: string | undefined) => string | undefined
  isDashed: (edges: ReadonlyArray<number>) => boolean
  ended: ReadonlySet<string>
}>

const flowOf = (diagram: Diagram): Flow => {
  const indexOf = new Map(diagram.nodes.map((node, index) => [node.id, index]))
  const nodeAt = (id: string | undefined): Node | undefined => (id === undefined ? undefined : diagram.nodes[indexOf.get(id) ?? -1])
  const groups = diagram.groups ?? []
  const lanes = diagram.lanes ?? []
  const wordsOf = (edges: ReadonlyArray<number>): string | undefined => {
    const words = edges.flatMap((index) => (hasWords(diagram.edges[index]?.label) ? [diagram.edges[index]?.label ?? ""] : []))
    return words.length === 0 ? undefined : words.join(", ")
  }
  const laneOf = (node: Node | undefined): string | undefined =>
    node?.lane === undefined || node.through !== undefined ? undefined : lanes.find((lane) => lane.id === node.lane)?.label
  const ended = new Set(diagram.nodes.map((node) => node.id))
  for (const edge of diagram.edges) ended.delete(edge.from)
  return {
    diagram,
    ids: edgeIds(diagram.edges),
    nodeAt,
    nodeOf: (id) => ["nodes", indexOf.get(id) ?? -1],
    wordsOf,
    laneOf,
    // What a stop is part of: the nearest group around it that has a name, or its lane.
    partOf: (id) => {
      const node = nodeAt(id)
      const named = [...chainOf(groups, node?.group)].reverse().map((group) => groups.find((each) => each.id === group)).find(hasLabel)
      return named?.label ?? laneOf(node)
    },
    nameOf: (way, from) => {
      const lane = laneOf(nodeAt(way.to))
      return wordsOf(way.edges) ?? (lane !== laneOf(nodeAt(from)) ? lane : undefined)
    },
    isDashed: (edges) => edges.length > 0 && edges.every((index) => diagram.edges[index]?.line === "dashed"),
    ended
  }
}

// THE ROWS

/**
 * The rail as rows, top to bottom. With `ways`, each fork is a choice followed by the rows of the way taken: the
 * reader's, else the one a pinned stop or a pinned line's ends are on, else the step's, else the first. A pin on a
 * way the reader didn't take shows its way. Without `ways`, each fork is every way's rows, one under another.
 */
const rowsOf = (flow: Flow, rail: Rail.Rail, options: Options): ReadonlyArray<Row> => {
  const { diagram, ids, wordsOf, partOf, nameOf, isDashed } = flow
  const pinnedEdge = options.pinned === undefined ? undefined : diagram.edges[ids.indexOf(options.pinned)]
  const pinnedNode = diagram.nodes.find((node) => `node:${node.id}` === options.pinned)
  const pinned = pinnedEdge !== undefined ? [pinnedEdge.from, pinnedEdge.to] : pinnedNode !== undefined ? [pinnedNode.id] : []
  const stepped = options.step === undefined ? [] : (diagram.steps?.[options.step]?.nodes ?? [])
  const isOn = (way: Rail.Way | undefined, nodes: ReadonlyArray<string>): boolean => way !== undefined && nodes.some((node) => Rail.holds(way, node))
  const ways = options.ways
  const takenAt = (key: string, each: ReadonlyArray<Rail.Way>): number => {
    const chosen = each.findIndex((way) => way.to === ways?.[key])
    const held = each.findIndex((way) => isOn(way, pinned))
    if (held >= 0 && !isOn(each[chosen], pinned)) return held
    return chosen >= 0 ? chosen : Math.max(0, each.findIndex((way) => isOn(way, stepped)))
  }
  // An edge's stretch of the rail gets a row of its own where it has words to say or is dashed. The words of an
  // edge that names a way are in the choice, so its row says none.
  const viaRows = (edges: ReadonlyArray<number>, depth: number, isSaid = true): ReadonlyArray<Row> =>
    (isSaid && wordsOf(edges) !== undefined) || isDashed(edges) ? [{ type: "via", edges, isSaid, depth }] : []
  // `isNear` says the stop where the ways meet comes right after what leaves this one.
  const forkRows = (key: string, at: Pick<Rail.Step, "asides" | "ways">, isNear: boolean, depth: number): ReadonlyArray<Row> => {
    const from = key === START ? undefined : key
    const asides = at.asides.map((aside): Row => ({ type: "aside", aside, from, isNear, depth }))
    if (at.ways.length === 0) return asides
    const names = at.ways.map((way) => nameOf(way, from))
    const isNamed = names.every((name) => name !== undefined) && new Set(names).size === names.length
    const rowsOfWay = (way: Rail.Way, index: number): ReadonlyArray<Row> => wayRows(way, from, isNamed ? names[index] : undefined, depth + 1)
    if (ways === undefined) {
      return [...asides, { type: "each", key, ways: at.ways.map((way, index) => ({ name: isNamed ? names[index] : undefined, rows: rowsOfWay(way, index) })), depth }]
    }
    const taken = takenAt(key, at.ways)
    const way = at.ways[taken]
    return [...asides, { type: "fork", key, ways: at.ways, taken, isNamed, depth }, ...(way === undefined ? [] : rowsOfWay(way, taken))]
  }
  const stepRows = (steps: ReadonlyArray<Rail.Step>, depth: number, above: Readonly<{ node: string | undefined; name: string | undefined }>): ReadonlyArray<Row> =>
    steps.flatMap((step, position): ReadonlyArray<Row> => {
      const before = position === 0 ? above.node : steps[position - 1]?.node
      const part = partOf(step.node)
      const isNamed = position === 0 && above.name !== undefined
      return [
        ...viaRows(step.into, depth, !isNamed),
        ...(step.meets ? [{ type: "meet", depth } as const] : []),
        ...(part === partOf(before) || (isNamed && part === above.name) ? [] : [{ type: "part", label: part, depth } as const]),
        { type: "stop", node: step.node, depth },
        ...forkRows(step.node, step, Rail.meetsNext(step, steps[position + 1]), depth)
      ]
    })
  const wayRows = (way: Rail.Way, from: string | undefined, name: string | undefined, depth: number): ReadonlyArray<Row> => [
    ...stepRows(way.steps, depth, { node: from, name }),
    ...viaRows(way.tail, depth)
  ]
  return [...forkRows(START, rail, Rail.meetsNext(rail, rail.steps[0]), 0), ...stepRows(rail.steps, 0, { node: undefined, name: undefined })]
}

// THE MARKS

/** The marks the rows draw, in paint order: the rail's line and its marks, then the words and what a reader presses, then the stops' cards. */
type Drawing = Readonly<{
  flow: Flow
  options: Options
  under: Array<MarkType>
  over: Array<MarkType>
  cards: Array<MarkType>
}>

const laid = (drawing: Drawing, text: string, width: number, weight?: number): Words =>
  Label.layout(text, { size: TEXT, lineHeight: LINE, maxWidth: Math.max(LEAST, width), align: "start", measure: drawing.options.measure, ...(weight === undefined ? {} : { weight }) })

const words = (id: string, role: string, of: Of, text: Words, x: number, y: number, ink: Tone, more: Partial<MarkType> = {}): MarkType => ({
  id,
  role,
  of,
  shape: { type: "text", x: Mark.r(x), y: Mark.r(y), width: Mark.r(text.width), height: Mark.r(text.height) },
  words: text,
  ink,
  ...more
})

const edgeOf = (flow: Flow, index: number): Readonly<{ of: Of; joins: ReadonlyArray<Of> }> => {
  const edge = flow.diagram.edges[index]
  return { of: ["edges", index], joins: edge === undefined ? [] : [flow.nodeOf(edge.from), flow.nodeOf(edge.to)] }
}

/** An edge's words as a caption, by the edge's mark id, lighting the line's two ends as the line would. */
const caption = (flow: Flow, index: number, text: Words, x: number, y: number): MarkType =>
  words(flow.ids[index] ?? `edge:${index}`, "rail-words", edgeOf(flow, index).of, text, x, y, "muted", { joins: edgeOf(flow, index).joins })

const path = (id: string, segments: ReadonlyArray<Segment>, stroke: Tone, more: Partial<MarkType> = {}): MarkType => ({
  id,
  role: "rail",
  of: [],
  shape: { type: "path", segments: segments.map(rounded) },
  fill: "none",
  stroke,
  strokeWidth: 2,
  ...more
})

const line = (drawing: Drawing, id: string, x: number, from: number, to: number, stroke: Tone, isDashed = false): void => {
  if (to - from < 0.5) return
  drawing.under.push(path(id, [["M", x, from], ["L", x, to]], stroke, isDashed ? { dash: "dashed" } : {}))
}

const dot = (drawing: Drawing, node: string, x: number, y: number, radius: number): void => {
  const isEnd = drawing.flow.ended.has(node)
  const kind = drawing.flow.nodeAt(node)?.kind
  drawing.under.push({
    id: `node:${node}:dot`,
    role: "rail-dot",
    of: drawing.flow.nodeOf(node),
    // Its node's kind, whose tone the flowchart draws it in.
    ...(kind === undefined ? {} : { kind }),
    shape: { type: "ellipse", cx: Mark.r(x), cy: Mark.r(y), rx: radius, ry: radius },
    fill: isEnd ? "bg" : STRONG,
    ...(isEnd ? { stroke: STRONG, strokeWidth: 2 } : {})
  })
}

// Where the rail forks and where its ways meet: a diamond, as a flowchart marks a choice.
const turn = (drawing: Drawing, id: string, x: number, y: number): void => {
  const half = 6.4
  const segments: ReadonlyArray<Segment> = [["M", x, y - half], ["L", x + half, y], ["L", x, y + half], ["L", x - half, y], ["Z"]]
  drawing.under.push({ id, role: "rail-turn", of: [], shape: { type: "path", segments: segments.map(rounded) }, fill: "fg" })
}

// A stop beside the rail: a tick curves off the line to its dot, a quarter of a circle at its corner. One that
// joins the rail curves from its dot down into the line.
const tick = (drawing: Drawing, id: string, x: number, top: number, at: number, stroke: Tone, isJoins: boolean, isDashed: boolean): void => {
  const corner = 10
  const near = corner * 0.45
  const y = top + at
  const segments: ReadonlyArray<Segment> = isJoins
    ? [["M", x + 18, y], ["L", x + corner, y], ["C", x + near, y, x, y + corner - near, x, y + corner], ["L", x, y + 12]]
    : [["M", x, top], ["L", x, y - corner], ["C", x, y - corner + near, x + corner - near, y, x + corner, y], ["L", x + 18, y]]
  drawing.under.push(path(id, segments, stroke, isDashed ? { dash: "dashed" } : {}))
}

type Jump = Readonly<{ width: number; height: number; at: (x: number, y: number) => MarkType }>

/**
 * An edge that names a stop the rail draws somewhere else, as a block to press: its words, an arrow, down to a
 * stop further on or up to one before, and the stop's name. Pressed, it pins the line, which lights its two ends.
 */
const jump = (drawing: Drawing, index: number, isBack: boolean, width: number): Jump | undefined => {
  const { flow } = drawing
  const edge = flow.diagram.edges[index]
  const to = flow.nodeAt(edge?.to)
  if (edge === undefined || to === undefined) return undefined
  const text = laid(drawing, [...(hasWords(edge.label) ? [edge.label] : []), isBack ? "↑" : "↓", to.label].join(" "), width - JUMP.x * 2)
  const across = Mark.r(text.width + JUMP.x * 2)
  const down = Mark.r(Math.max(LEAST, text.height + JUMP.y * 2))
  return {
    width: across,
    height: down,
    at: (x, y) => ({
      id: flow.ids[index] ?? `edge:${index}`,
      role: "jump",
      ...edgeOf(flow, index),
      ...(edge.kind === undefined ? {} : { kind: edge.kind }),
      shape: { type: "box", x: Mark.r(x), y: Mark.r(y), width: across, height: down, radius: JUMP.radius },
      fill: "bg",
      stroke: STRONG,
      strokeWidth: 1,
      words: { ...text, align: "middle" },
      ink: "muted",
      press: true,
      ...(edge.line === "dashed" ? { dash: "dashed" } : {})
    })
  }
}

// Edges that name stops drawn elsewhere: blocks side by side, or one under another where the row is full.
const jumps = (drawing: Drawing, edges: ReadonlyArray<number>, isBack: boolean, x: number, top: number, width: number): number => {
  let left = x
  let y = top
  let tallest = 0
  for (const index of edges) {
    const made = jump(drawing, index, isBack, width)
    if (made === undefined) continue
    if (left > x && left + made.width > x + width) {
      y += tallest + JUMP.gap
      left = x
      tallest = 0
    }
    drawing.over.push(made.at(left, y))
    left += made.width + JUMP.gap
    tallest = Math.max(tallest, made.height)
  }
  return tallest === 0 ? 0 : y + tallest - top
}

/**
 * A stop: a card with no box around it, its label and its note one under the other, as tall as the page's own card
 * was measured where it was, and the press's least size.
 */
const stop = (drawing: Drawing, id: string, x: number, top: number, width: number): number => {
  const { flow, options } = drawing
  const node = flow.nodeAt(id)
  if (node === undefined) return 0
  const of = flow.nodeOf(id)
  const label = laid(drawing, node.label, width, 600)
  const note = hasWords(node.note) ? Label.layout(node.note, { size: NOTE, lineHeight: NOTE_LINE, maxWidth: Math.max(LEAST, width), align: "start", measure: options.measure }) : undefined
  const height = Math.max(LEAST, options.sizes?.[`node:${id}`]?.height ?? label.height + (note?.height ?? 0))
  const common = node.kind === undefined ? {} : { kind: node.kind }
  drawing.cards.push(
    { id: `node:${id}`, role: "stop", of, ...common, shape: { type: "box", x: Mark.r(x), y: Mark.r(top), width: Mark.r(width), height: Mark.r(height) }, fill: "none", press: true, card: true },
    words(`node:${id}:label`, "node-label", [...of, "label"], label, x, top, "fg", { ...common, card: true }),
    ...(note === undefined ? [] : [words(`node:${id}:note`, "node-note", [...of, "note"], note, x, top + label.height, "muted", { ...common, card: true })])
  )
  return height
}

// A stop off the rail, beside it on a tick: its part and its edge's words over it, and what leaves it under it.
// One drawn elsewhere is named by its edges as blocks to press.
const asideRow = (drawing: Drawing, item: Row & { type: "aside" }, key: string, x: number, top: number, width: number): number => {
  const { flow } = drawing
  const { aside } = item
  const tone = item.depth > 0 ? STRONG : FAINT
  if (aside.place !== "here") {
    const height = Math.max(LEAST, jumps(drawing, aside.edges, aside.place === "back", x + REF, top + PAD, width - REF)) + PAD * 2
    tick(drawing, `${key}:tick`, x + X, top, AT_REF, tone, false, flow.isDashed(aside.edges))
    return height
  }
  const lane = flow.laneOf(flow.nodeAt(aside.to))
  const part = flow.partOf(aside.to)
  const said = flow.wordsOf(aside.edges) ?? (lane !== flow.laneOf(flow.nodeAt(item.from)) ? lane : undefined)
  const isJoins = aside.edges.length === 0 && aside.tail.length > 0
  const left = x + ASIDE
  const room = width - ASIDE
  let y = top + PAD
  if (part !== undefined && part !== said && part !== flow.partOf(item.from)) {
    const text = laid(drawing, part, room, 600)
    drawing.over.push(words(`${key}:part`, "rail-part", [], text, left, y, "fg"))
    y += text.height
  }
  if (said !== undefined) {
    const text = laid(drawing, said, room)
    const [first] = aside.edges
    drawing.over.push(first === undefined ? words(`${key}:lane`, "rail-words", [], text, left, y, "muted") : caption(flow, first, text, left, y))
    y += text.height
  }
  y += stop(drawing, aside.to, left, y, room)
  if (item.isNear || aside.tail.length === 0) {
    const onward = flow.wordsOf(aside.tail)
    const [first] = aside.tail
    if (onward !== undefined && first !== undefined) {
      const text = laid(drawing, `${onward} ↓`, room)
      drawing.over.push(caption(flow, first, text, left, y))
      y += text.height
    }
  } else y += jumps(drawing, aside.tail, false, left, y, room)
  tick(drawing, `${key}:tick`, x + X, top, AT, tone, isJoins, flow.isDashed(aside.edges.length > 0 ? aside.edges : aside.tail))
  dot(drawing, aside.to, x + X + 22, top + AT, 4)
  return y + PAD - top
}

// A fork's choice: named ways as one control of equal boxes, a row of them or more; other ways after "or", by the
// first stop of each, side by side. The way taken is raised and pressed.
const forkRow = (drawing: Drawing, item: Row & { type: "fork" }, key: string, x: number, top: number, width: number): number => {
  const { flow } = drawing
  const from = flow.nodeAt(item.key === START ? undefined : item.key)
  const taken = item.ways[item.taken]
  const shown = item.ways.filter((way) => item.isNamed || way !== taken)
  const left = x + IN
  const room = width - IN
  const name = (way: Rail.Way): string => (item.isNamed ? (flow.nameOf(way, from?.id) ?? way.to) : `or ${flow.nodeAt(way.to)?.label ?? way.to}`)
  const choice = (way: Rail.Way, box: Mark.Box, text: Words): MarkType => ({
    id: `way:${item.key}>${way.to}`,
    role: "way",
    of: ["ways", item.key, way.to],
    shape: { type: "box", x: Mark.r(box.x), y: Mark.r(box.y), width: Mark.r(box.width), height: Mark.r(box.height), radius: 7 },
    words: { ...text, align: item.isNamed ? "middle" : "start" },
    ink: way === taken ? "fg" : "muted",
    press: true,
    ...(item.isNamed && way === taken ? { pressed: true, fill: "bg", stroke: FAINT, strokeWidth: 1 } : { fill: "none" })
  })
  let height: number
  if (item.isNamed) {
    const columns = Math.max(1, Math.min(shown.length, Math.floor((room - WAY.pad * 2 + WAY.gap) / (WAY.least + WAY.gap))))
    const across = (room - WAY.pad * 2 - WAY.gap * (columns - 1)) / columns
    let y = top + 8 + WAY.pad
    for (let first = 0; first < shown.length; first += columns) {
      const cells = shown.slice(first, first + columns).map((way) => ({ way, text: laid(drawing, name(way), across - WAY.x * 2, way === taken ? 600 : undefined) }))
      const tallest = Math.max(WAY.height, ...cells.map(({ text }) => text.height + WAY.y * 2))
      cells.forEach(({ way, text }, column) => drawing.over.push(choice(way, { x: left + WAY.pad + column * (across + WAY.gap), y, width: across, height: tallest }, text)))
      y += tallest + WAY.gap
    }
    const inner = y - WAY.gap - (top + 8)
    drawing.under.push({
      id: `${key}:ways`,
      role: "rail-ways",
      of: [],
      shape: { type: "box", x: Mark.r(left), y: top + 8, width: Mark.r(room), height: Mark.r(inner + WAY.pad), radius: 10 },
      fill: { mix: [["muted", 0.14], ["none", 0.86]] }
    })
    height = 8 + inner + WAY.pad + 8
  } else {
    let at = left
    let y = top
    let tallest = 0
    for (const way of shown) {
      const text = laid(drawing, name(way), room)
      const box = { x: at, y, width: text.width, height: Math.max(LEAST, text.height + 12) }
      if (at > left && at + box.width > left + room) {
        y += tallest
        at = left
        tallest = 0
      }
      drawing.over.push(choice(way, { ...box, x: at, y }, text))
      at += box.width + OR_GAP
      tallest = Math.max(tallest, box.height)
    }
    height = y + tallest - top
  }
  turn(drawing, `${key}:turn`, x + X, top + height / 2)
  return height
}

// Each row at its top, and the height it takes: `x` is its list's left, where its line runs, and `width` the room from there.
const row = (drawing: Drawing, item: Row, key: string, x: number, top: number, width: number): number => {
  const { flow } = drawing
  switch (item.type) {
    case "stop": {
      const height = stop(drawing, item.node, x + IN, top + PAD, width - IN)
      dot(drawing, item.node, x + X, top + AT, 5)
      return PAD + height + PAD
    }
    case "via": {
      const said = item.isSaid ? flow.wordsOf(item.edges) : undefined
      const text = said === undefined ? undefined : laid(drawing, said, width - IN)
      const height = Math.max(VIA, (text?.height ?? 0) + 4)
      const [first] = item.edges
      if (text !== undefined && first !== undefined) drawing.over.push(caption(flow, first, text, x + IN, top + (height - text.height) / 2))
      // The row points the way the rail reads: an arrowhead on the line.
      const middle = top + height / 2
      drawing.under.push(path(`${key}:flows`, [["M", x + X - 4, middle - 2], ["L", x + X, middle + 2], ["L", x + X + 4, middle - 2]], item.depth > 0 ? STRONG : FAINT))
      return height
    }
    case "aside":
      return asideRow(drawing, item, key, x, top, width)
    case "fork":
      return forkRow(drawing, item, key, x, top, width)
    case "each": {
      let y = top + PAD
      item.ways.forEach((way, index) => {
        if (index > 0) y += EACH
        if (way.name !== undefined) {
          const text = laid(drawing, way.name, width - IN, 600)
          drawing.over.push(words(`${key}:${index}:name`, "rail-way-name", [], text, x + IN, y, "fg"))
          y += text.height
        }
        y += list(drawing, way.rows, `${key}:${index}`, x + IN, y, width - IN)
      })
      const height = y + PAD - top
      turn(drawing, `${key}:turn`, x + X, top + height / 2)
      return height
    }
    case "meet": {
      const text = laid(drawing, "The ways meet here", width - IN)
      drawing.over.push(words(`${key}:meet`, "rail-words", [], text, x + IN, top + PAD, "muted"))
      turn(drawing, `${key}:turn`, x + X, top + PAD + text.height / 2)
      return PAD + text.height + PAD
    }
    case "part": {
      if (item.label === undefined) {
        drawing.under.push({ id: `${key}:rule`, role: "divider", of: [], shape: { type: "box", x: x + IN, y: top + 4, width: Mark.r(width - IN), height: 1 }, fill: "divider" })
        return 9
      }
      const text = laid(drawing, item.label, width - IN, 600)
      drawing.over.push(words(`${key}:part`, "rail-part", [], text, x + IN, top + PAD, "fg"))
      return PAD + text.height + PAD
    }
  }
}

/**
 * A list of rows down from `top`, its line on the left: each row draws its own stretch, from the first row's dot to
 * the last's. The line ends at a stop the flow ends at and starts again from where other ways meet under it, and
 * the stretch a reader's way runs, from its choice, is drawn stronger.
 */
const list = (drawing: Drawing, items: ReadonlyArray<Row>, key: string, x: number, top: number, width: number): number => {
  const { ended, isDashed } = drawing.flow
  let y = top
  items.forEach((item, index) => {
    const own = `${key}:${index}`
    const height = row(drawing, item, own, x, y, width)
    const isFirst = index === 0
    const isLast = index === items.length - 1
    const before = items[index - 1]
    const isEnd = item.type === "stop" && ended.has(item.node)
    const isAsideJoins = item.type === "aside" && item.aside.place === "here" && item.aside.edges.length === 0 && item.aside.tail.length > 0
    const from = isFirst
      ? (item.type === "fork" ? height / 2 : isAsideJoins ? AT + 10 : AT)
      : item.type === "meet" && before?.type === "stop" && ended.has(before.node) ? height / 2 : 0
    const to = isLast || isEnd ? AT : height
    const isAlone = (isFirst && isLast) || (isLast && item.type === "aside")
    if (!isAlone) {
      if (item.type === "fork") {
        line(drawing, `${own}:line`, x + X, y + from, y + Math.max(from, height / 2), FAINT)
        line(drawing, `${own}:on`, x + X, y + Math.max(from, height / 2), y + to, STRONG)
      } else line(drawing, `${own}:line`, x + X, y + from, y + to, item.depth > 0 ? STRONG : FAINT, item.type === "via" && isDashed(item.edges))
    }
    y += height
  })
  return y - top
}

/** The flow as its rail, drawn in the room given. */
export const picture = (diagram: Diagram, rail: Rail.Rail, options: Options = {}): Picture => {
  const room = Math.max(LEAST * 4, options.room ?? ROOM)
  const flow = flowOf(diagram)
  const drawing: Drawing = { flow, options, under: [], over: [], cards: [] }
  const height = list(drawing, rowsOf(flow, rail, options), "rail", 0, 0, room)
  return {
    title: diagram.title,
    width: room,
    height: Mark.r(height),
    marks: [...drawing.under, ...drawing.over, ...drawing.cards]
  }
}

// NOTE: a cache of rails, one for each diagram drawn in its rail form or asked whether its rail leaps, since a pin's
// press or a way picked draws the rail again. No caller can tell: a diagram's rail is its picture with a rail made
// for the call.
const rails = new WeakMap<Diagram, Rail.Rail>()

const railOf = (diagram: Diagram): Rail.Rail => {
  const rail = rails.get(diagram) ?? Rail.of(diagram)
  rails.set(diagram, rail)
  return rail
}

/**
 * Whether the flow's rail names a stop it draws somewhere else, further on or back (`Rail.leaps`): the flowchart's
 * rail below 600 then gives way to a drawing that fits, since a line there joins the two.
 */
export const leaps = (diagram: Diagram): boolean => Rail.leaps(railOf(diagram))

/** The flow as its rail, the flowchart's rail form (decision 4). */
export const drawn = (diagram: Diagram, options?: Options): Picture => picture(diagram, railOf(diagram), options)

/** A segment with each of its numbers rounded to a tenth of a pixel, as every mark is written. */
const rounded = (segment: Segment): Segment => {
  switch (segment[0]) {
    case "M":
    case "L":
      return [segment[0], Mark.r(segment[1]), Mark.r(segment[2])]
    case "C":
      return ["C", Mark.r(segment[1]), Mark.r(segment[2]), Mark.r(segment[3]), Mark.r(segment[4]), Mark.r(segment[5]), Mark.r(segment[6])]
    case "Z":
      return segment
  }
}
