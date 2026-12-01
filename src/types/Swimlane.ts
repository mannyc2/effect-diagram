/**
 * The swimlane diagram: a flowchart whose nodes sit in lanes, each lane a band that runs the way the flow
 * reads, with its title in a band at the start. The model is the library's graph, `Diagram`, with `lanes`; it
 * draws through the flowchart's layout, which keeps each node to its lane and routes the lines across them.
 * What it adds is its own checks: a swimlane needs lanes, and each node needs one.
 *
 * @since 0.1.0
 */
import type { Diagram, Group, LaneSpec, Node } from "../model/Diagram.ts"
import * as DiagramOf from "../model/Diagram.ts"
import { Diagram as DiagramSchema } from "../internal/model/DiagramSchema.ts"
import { Result, Schema } from "effect"
import * as GraphMarks from "../internal/scene/GraphMarks.ts"
import * as Describe from "../internal/text/Describe.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import type * as MarkTypes from "../model/Mark.ts"
import type * as Measure from "../internal/text/Measure.ts"
import * as Picture from "../picture/Picture.ts"
import * as Shapes from "../internal/picture/Shapes.ts"
import * as Problem from "../model/Problem.ts"
import * as Scene from "../internal/scene/Scene.ts"
import * as Type from "../draw/Type.ts"
import * as Forming from "../internal/draw/Forming.ts"
import * as Stack from "../internal/types/chart/Stack.ts"
import * as Flowchart from "./Flowchart.ts"

export { None as Layout } from "../internal/types/Layout.ts"

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() =>
  DiagramSchema.check(
    Schema.makeFilter((diagram: Diagram) => (diagram.lanes ?? []).length > 0 || "A swimlane diagram has lanes, and each holds the nodes of one actor or stage")
  ).annotate({ title: "Swimlane", description: "A flowchart whose nodes sit in lanes, each lane a band that runs the way the flow reads, with its title at the start" }))()
export type Model = typeof Model.Type

export { moves } from "../internal/types/FlowchartMoves.ts"

/** What a screen reader calls the drawing, wide or stacked: the diagram's title, or "Swimlane diagram" where it has none. */
const titleOf = (diagram: Diagram): string => Prose.titleOf("Swimlane diagram", diagram.title)

/** The swimlane diagram in words: the flowchart's, under its own title. */
const describe = (diagram: Diagram): string => Describe.markdown(diagram, titleOf(diagram))


/**
 * What's wrong with how the diagram uses lanes, and then what the flowchart finds, but a group with nothing in it that
 * the swimlane draws as a card on purpose, as it draws the box the wide drawing draws for one. One that a collapsed
 * group holds is drawn as nothing, and is warned of.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const check = (diagram: Diagram): ReadonlyArray<Problem.Problem> => {
  const own: Array<Problem.Problem> = []
  const lanes = diagram.lanes ?? []
  if (lanes.length === 0) {
    own.push(Problem.make({
      code: "no-lanes",
      path: "lanes",
      what: "The diagram has no lanes",
      why: "A swimlane diagram is made of lanes, and each holds the nodes of one actor or stage",
      fix: "Give it lanes, and put each node in one"
    }))
  }
  diagram.nodes.forEach((node, index) => {
    if (lanes.length > 0 && node.lane === undefined) {
      own.push(Problem.make({
        code: "no-lane",
        path: `nodes[${index}].lane`,
        what: `"${node.id}" sits in no lane`,
        why: "A node outside the lanes has no band to be drawn in",
        fix: `Name one of the lanes: ${lanes.slice(0, 8).map((lane) => lane.id).join(", ")}`
      }))
    }
  })
  if (own.some((found) => found.severity === "error")) return own
  const boxes = new Set(Flowchart.placed(diagram).diagram.nodes.map((node) => node.id))
  const cards = new Set((diagram.groups ?? []).flatMap((group, index) => (boxes.has(group.id) ? [`groups[${index}]`] : [])))
  return [...own, ...Flowchart.check(diagram).filter((problem) => problem.code !== "empty-group" || !cards.has(problem.path))]
}

/**
 * The lanes' bands: for each lane with a title, a box across the whole diagram along the lane's own extent
 * (which its title cell gives), and the title's cell at its start, all behind the nodes and lines.
 */
const bandsOf = (drawn: Scene.Drawing): ReadonlyArray<MarkTypes.Mark> => {
  const { width, height } = drawn.scene
  const lanes = drawn.diagram.lanes ?? []
  const heads = drawn.scene.headers
  const direction = drawn.diagram.layout?.type === "flow" ? drawn.diagram.layout.direction : undefined
  const row = direction === "right" || direction === "left"
  const start = (header: (typeof heads)[number]): number => (row ? header.box.y : header.box.x)
  const length = (header: (typeof heads)[number]): number => (row ? header.box.height : header.box.width)
  const order = [...heads].sort((a, b) => start(a) - start(b))
  return order.flatMap((header, at) => {
    const index = lanes.findIndex((lane) => lane.id === header.id)
    const box = header.box
    const before = order[at - 1]
    const after = order[at + 1]
    const low = before === undefined ? start(header) : (start(before) + length(before) + start(header)) / 2
    const high = after === undefined ? start(header) + length(header) : (start(header) + length(header) + start(after)) / 2
    const band = row
      ? { x: box.x, y: low, width: width - box.x * 2, height: high - low }
      : { x: low, y: box.y, width: high - low, height: height - box.y * 2 }
    const cell = row ? { ...band, width: box.width } : { ...band, height: box.height }
    return [
      { id: `lane:${header.id}`, role: "frame", of: ["lanes", index], shape: { type: "box", ...band, radius: 0 }, fill: at % 2 === 0 ? "frame-bg" : "bg", stroke: "frame-line" },
      { id: `lane:${header.id}:head`, role: "frame", of: ["lanes", index], shape: { type: "box", ...cell, radius: 0 }, fill: "frame-bg", stroke: "frame-line" }
    ] satisfies ReadonlyArray<MarkTypes.Mark>
  })
}

// ---------------------------------------------------------------------------------------------- narrow

/** The room kept at the left of the cards for the rail of steps. */
const RAIL = 30
/** The step marker's size, as the drag's strip of steps draws it. */
const MARKER = 24

/**
 * The stack's cards, in the diagram's order: its nodes, and a collapsed group's box in the place of the first node
 * it holds, in the lanes of the nodes it holds, as the wide drawing places it. A box no node stands in for that sits
 * in a lane, as a group with nothing in it that names one does, follows them, a step of that lane at the end of the
 * column, as the wide drawing draws it in the lane's band. `boxes` are the boxes the wide drawing draws for groups,
 * by id.
 */
const cardsOf = (nodes: ReadonlyArray<Node>, boxes: ReadonlyMap<string, Node>, parentOf: ReadonlyMap<string, string | undefined>): Array<Node> => {
  const boxAround = (node: Node): Node | undefined => {
    const seen = new Set<string>()
    for (let at = node.group; at !== undefined && !seen.has(at); at = parentOf.get(at)) {
      seen.add(at)
      const box = boxes.get(at)
      if (box !== undefined) return box
    }
    return undefined
  }
  const shown: Array<Node> = []
  for (const node of nodes) {
    const card = boxAround(node) ?? node
    if (!shown.includes(card)) shown.push(card)
  }
  for (const box of boxes.values()) if (!shown.includes(box) && box.lane !== undefined) shown.push(box)
  return shown
}

/**
 * The swimlane as a stack, for a room too narrow for its drawing: its steps in one column in the diagram's
 * order, each run of steps in one lane framed under the lane's name, since the lane says who does the step,
 * and in it each group's steps framed under the group's label, as the wide drawing frames the group. A collapsed
 * group is the one box the wide drawing draws, of the same id, in the place of the first step it holds. Each line
 * is an arrow down to the step or the frame under it, or said under its step: a line from a group under the
 * group's last step, and a line to a group by the group's label. Given `step`, the diagram's walk is a rail
 * down the left beside the cards each step is about, a dot for each, and the step being read numbered on it,
 * as the drag's strip of steps draws them under a wide drawing.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const stacked = (diagram: Diagram, options: Readonly<{ room: number; measure?: Measure.Measure | undefined; step?: number | undefined } & Label.Resolve>): MarkTypes.Picture => {
  const { measure } = options
  // The page's icons and formulas, drawn in the cards and the stack's words as the wide drawing draws them.
  const resolve: Label.Resolve = { icons: options.icons, math: options.math }
  const lanes = diagram.lanes ?? []
  const steps = diagram.steps ?? []
  const walked = options.step !== undefined && steps.length > 0
  const groups: Array<Stack.Group> = []
  const runOf = new Map<string, string>()
  // The diagram as the wide drawing places it: each collapsed group one box, with what it holds left out.
  const all = Flowchart.placed(diagram)
  // The groups the wide drawing frames, each framed in each run that holds a node of it, inside its own group's frame
  // there. The first frame of a group is named by the group's id, as the wide drawing names its frame, and the
  // others are counted after it, as a lane's runs are.
  const framed = new Map((all.diagram.groups ?? []).map((group) => [group.id, group]))
  const chainOf = (id: string | undefined): ReadonlyArray<Group> => {
    const chain: Array<Group> = []
    for (let at = framed.get(id ?? ""); at !== undefined && !chain.includes(at); at = framed.get(at.group ?? "")) chain.unshift(at)
    return chain
  }
  // The boxes the wide drawing draws for groups, and the cards in the diagram's order, as `cardsOf` orders them.
  const parentOf = new Map((diagram.groups ?? []).map((group) => [group.id, group.group]))
  const boxes = new Map(all.diagram.nodes.filter((node) => !diagram.nodes.includes(node)).map((node) => [node.id, node]))
  const shown = cardsOf(diagram.nodes, boxes, parentOf)
  const frameIn = new Map<string, string>()
  const frames = new Map<string, number>()
  let runs = 0
  const named = new Set<string>()
  let run: string | undefined
  let last: string | undefined
  for (const node of shown) {
    if (node.lane === undefined) continue
    if (node.lane !== last || run === undefined) {
      const index = lanes.findIndex((lane) => lane.id === node.lane)
      run = `lane:${node.lane}:${runs}`
      runs += 1
      // A lane's name is the lane's, as the wide drawing's header for it is, and its first run's is that header's.
      groups.push({ id: run, label: lanes[index]?.label ?? node.lane, of: ["lanes", Math.max(0, index)], labelOf: ["lanes", Math.max(0, index)], ...(named.has(node.lane) ? {} : { labelId: `header:${node.lane}` }) })
      named.add(node.lane)
    }
    last = node.lane
    let around = run
    for (const group of chainOf(node.group)) {
      const key = `${around}>${group.id}`
      let id = frameIn.get(key)
      if (id === undefined) {
        const count = (frames.get(group.id) ?? 0) + 1
        id = count === 1 ? group.id : `${group.id}:${count}`
        frames.set(group.id, count)
        frameIn.set(key, id)
        const at = (diagram.groups ?? []).indexOf(group)
        groups.push({ id, label: group.label ?? "", of: ["groups", at], labelOf: ["groups", at, "label"], group: around })
      }
      around = id
    }
    runOf.set(node.id, around)
  }
  // A group with nothing in it that names no lane is the one box the wide drawing draws, of the same id. No step
  // stands in for it in the column's order, so it comes at the end of the last frame of the group it's in, or of the
  // column, in no lane's run, as the wide drawing draws it below the bands, since a group that names none sits in the
  // lanes of what it holds. A group around it that holds no step is framed there, around it.
  for (const box of boxes.values()) {
    if (shown.includes(box)) continue
    let around: string | undefined
    for (const group of chainOf(box.group)) {
      const count = frames.get(group.id)
      if (count === undefined) {
        frames.set(group.id, 1)
        const at = (diagram.groups ?? []).indexOf(group)
        groups.push({ id: group.id, label: group.label ?? "", of: ["groups", at], labelOf: ["groups", at, "label"], group: around })
      }
      around = count === undefined || count === 1 ? group.id : `${group.id}:${count}`
    }
    if (around !== undefined) runOf.set(box.id, around)
    shown.push(box)
  }
  // What each part is called, a node or a group: its label's words, or its id where it has none. A node's
  // id is taken before a group's, as a line's `joins` take it.
  const parts = [...(diagram.groups ?? []), ...diagram.nodes]
  const names = new Map(parts.map((part) => [part.id, Label.plain(part.label ?? "").trim() || part.id]))
  // A line's end as the stack draws it: the label as written, since the stack reads its marks and codes.
  const ends = new Map(parts.map((part) => [part.id, names.get(part.id) === part.id ? part.id : part.label ?? part.id]))
  // The card a line is said under: its node's, or for a line from a group, the card of the group's last node, in it
  // or in a group inside it, since the flow leaves the group after its last step. A group with no node has no card.
  const holds = (group: string, at: string | undefined, seen: ReadonlySet<string> = new Set()): boolean =>
    at !== undefined && !seen.has(at) && (at === group || holds(group, parentOf.get(at), new Set([...seen, at])))
  const leaves = (id: string): string => {
    if (shown.some((node) => node.id === id)) return id
    const inside = shown.filter((node) => holds(id, node.group))
    return inside[inside.length - 1]?.id ?? id
  }
  // The lines the wide drawing draws: none inside a collapsed group, and a line to or from a node one holds drawn to
  // or from its box. A line written to a group keeps the group as its end, where the layout runs it to a node inside.
  const ids = GraphMarks.edgeIds(all.diagram.edges)
  const lined = all.diagram.edges.map((edge, at) => ({
    edge: { ...edge, from: all.framed[at]?.from ?? edge.from, to: all.framed[at]?.to ?? edge.to },
    index: all.of?.[at] ?? at,
    id: ids[at] ?? `edge:${edge.from}>${edge.to}`
  }))
  const stack: Stack.Stack = {
    cards: shown.map((node): Stack.Card => ({
      id: `node:${node.id}`,
      ...(runOf.has(node.id) ? { group: runOf.get(node.id) } : {}),
      draw: ({ x, y, width }) => {
        const id = `node:${node.id}`
        const index = diagram.nodes.indexOf(node)
        const inner = Math.max(40, width - Flowchart.WORDS.padX * 2)
        const label = Label.layout(node.label, { size: GraphMarks.TEXT.label, weight: 600, maxWidth: inner, measure, ...resolve })
        const note = node.note === undefined ? undefined : Label.layout(node.note, { size: GraphMarks.TEXT.note, maxWidth: inner, measure, ...resolve })
        const height = Math.max(Flowchart.WORDS.least.height, Math.ceil(label.height + (note?.height ?? 0) + Flowchart.WORDS.padY * 2))
        // A collapsed group's box is drawn in its shape, as the wide drawing draws it: a card with one behind it. A
        // group with nothing in it is a step's card, as the wide drawing draws its box as a step's.
        const shape = index >= 0 || node.shape === undefined ? undefined : Shapes.of(node.shape)
        const box = { x, y, width, height: shape === undefined ? height : Shapes.grow(shape, { width, height }).height }
        const words = shape === undefined ? box : Shapes.inner(shape, box)
        const top = words.y + (words.height - label.height - (note?.height ?? 0)) / 2
        const of: MarkTypes.Of = index >= 0 ? ["nodes", index] : ["groups", (diagram.groups ?? []).findIndex((group) => group.id === node.id)]
        return {
          height: box.height,
          marks: [
            ...(shape === undefined ? [] : Shapes.behind(shape, box).map((part, at): MarkTypes.Mark => ({ id: `${id}:behind:${at}`, role: "node-detail", of, shape: part, fill: "bg", stroke: "line", card: true }))),
            { id, role: "node", of, shape: shape === undefined ? { type: "box", ...box, radius: 6 } : Shapes.outline(shape, box), fill: "bg", stroke: "line", press: true, card: true, name: [names.get(node.id), node.note === undefined ? undefined : Label.plain(node.note)].filter(Boolean).join(", ") },
            { id: `${id}:label`, role: "node-label", of: [...of, "label"], shape: { type: "text", x: x + Flowchart.WORDS.padX, y: top, width: inner, height: label.height }, fill: "fg", words: label, card: true },
            ...(note === undefined ? [] : [{ id: `${id}:note`, role: "node-note", of: [...of, "note"], shape: { type: "text" as const, x: x + Flowchart.WORDS.padX, y: top + label.height, width: inner, height: note.height }, fill: "muted", words: note, card: true }])
          ]
        }
      }
    })),
    lines: lined.map(({ edge, index, id }): Stack.Line => {
      const end = ends.get(edge.to) ?? edge.to
      // A line to a group the stack frames goes to its first frame.
      const isFramed = frames.has(edge.to) && !shown.some((node) => node.id === edge.to)
      return {
        id,
        from: `node:${leaves(edge.from)}`,
        to: isFramed ? Stack.keyOf(edge.to) : `node:${edge.to}`,
        end,
        ...(edge.label === undefined ? {} : { label: edge.label }),
        of: ["edges", index],
        way: edge.arrow === "both" ? "both" : edge.arrow === "none" ? "none" : "to",
        dashed: edge.line === "dashed" || edge.line === "dotted",
        name: GraphMarks.lineName(diagram, edge)
      }
    }),
    groups
  }
  const drawn = Stack.draw(stack, { room: options.room, measure, inset: walked ? RAIL : 0, ...resolve })
  // Each line's mark says what it joins, as the wide drawing's does: the model's parts at its two ends, a node or a
  // group. So a step lights the line between two of its nodes, and a pinned card lights its lines, whether the
  // stack draws a line as an arrow or says it under its step.
  const partOf = (id: string): MarkTypes.Of => {
    const node = diagram.nodes.findIndex((each) => each.id === id)
    return node >= 0 ? ["nodes", node] : ["groups", (diagram.groups ?? []).findIndex((group) => group.id === id)]
  }
  const joins = new Map(lined.map(({ edge, id }) => [id, [partOf(edge.from), partOf(edge.to)]]))
  const marks = drawn.marks.map((mark) => {
    const joined = joins.get(mark.id)
    return joined === undefined ? mark : { ...mark, joins: joined }
  })
  const picture = { title: titleOf(diagram), width: drawn.width, height: drawn.height, marks }
  if (!walked) return picture
  const at = Math.min(Math.max(0, options.step ?? 0), steps.length - 1)
  const middles = steps.map((step) => {
    const box = step.nodes.map((id) => drawn.boxes.get(`node:${id}`)).find((found) => found !== undefined)
    return box === undefined ? undefined : box.y + box.height / 2
  })
  const placed = middles.filter((middle): middle is number => middle !== undefined)
  const x = RAIL / 2 - 2
  const rail: Array<MarkTypes.Mark> = placed.length < 2 ? [] : [{ id: "step-rail", role: "step-rail", of: ["steps"], shape: { type: "path", segments: [["M", x, Math.min(...placed)], ["L", x, Math.max(...placed)]] }, stroke: "line-faint", strokeWidth: 2 }]
  middles.forEach((middle, index) => {
    if (middle === undefined) return
    rail.push({ id: `step-dot:${index}`, role: "step-dot", of: ["steps", index], shape: { type: "ellipse", cx: x, cy: middle, rx: 4, ry: 4 }, fill: "line", title: Label.decode(steps[index]?.note ?? "") })
  })
  const middle = middles[at]
  if (middle !== undefined) {
    const label = String(at + 1)
    rail.push({
      id: "marker",
      role: "marker",
      of: ["steps", at],
      shape: { type: "box", x: x - MARKER / 2, y: middle - MARKER / 2, width: MARKER, height: MARKER, radius: MARKER / 2 },
      fill: "accent",
      stroke: "bg",
      strokeWidth: 2,
      ink: "on-accent",
      words: Label.layout(label, { size: 12, weight: 600, measure }),
      title: `Step ${label}: ${Label.decode(steps[at]?.note ?? "")}`
    })
  }
  return { ...picture, marks: [...rail, ...picture.marks] }
}

/** The swimlane's forms by room: drawn, and the stack, in any room the drawing doesn't fit across. */
const FORMS: ReadonlyArray<Forming.Form> = [{ name: "drawn", set: {} }, Forming.fallback({ name: "stack", set: {} })]

/**
 * The swimlane diagram as a type: its name, title and check; the flowchart's drawing with each lane's band behind it,
 * or in its form named stack, the stack; and the flowchart's words and steps.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = Type.make({
  name: "swimlane",
  title: titleOf,
  check,
  draw: (diagram, options) => {
    const description = describe(diagram)
    if (options?.form === "stack") return { ...stacked(diagram, { room: options.room ?? 0, measure: options.measure, icons: options.icons, math: options.math }), description }
    return Result.match(Flowchart.drawing(diagram, options), {
      onFailure: () => Picture.empty(titleOf(diagram)),
      onSuccess: (drawn) => ({ ...Flowchart.owned(diagram, Scene.picture({ ...drawn, scene: { ...drawn.scene, marks: [...bandsOf(drawn), ...drawn.scene.marks] } })), title: titleOf(diagram), description })
    })
  },
  forms: () => FORMS,
  describe,
  // The flowchart's steps, since the wide drawing is the flowchart's: the nodes each names, and on a route the run
  // it is in. The narrow stack draws each node as a card of the same part and draws no route, so a step lights its
  // cards there.
  steps: Flowchart.steps
})

// ---------------------------------------------------------------------------------------------- make

/**
 * A swimlane diagram, with each lane, group, node and line named by an id that has to exist; it reads from left to right unless it says otherwise.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = <
  const Id extends string,
  const Lid extends string,
  const Gid extends string = never,
  const Kid extends string = string
>(
  spec: DiagramOf.Spec<Id, Lid, Gid, Kid> & Readonly<{ lanes: { readonly [K in Lid]: LaneSpec } }>
): Diagram => {
  const built = DiagramOf.make<Id, Lid, Gid, Kid>(spec)
  return built.layout === undefined ? { ...built, layout: { type: "flow", direction: "right" } } : built
}
