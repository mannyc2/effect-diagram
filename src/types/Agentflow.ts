/**
 * An agent flow: what an agent does, as flows (a frame per agent or team) of steps. A step is a task, a tool,
 * an input, a decision, a reference document, an action or a connector to an outside service, and a line
 * between two of them says what follows what, what reads what, or what fails to where. It draws through
 * `Diagram` and the graph family's drawer, placed by its flow as it is, and adds its own marks: a colour per kind
 * of step, a frame per flow, a collapsed flow as one box with three dots.
 *
 * @since 0.1.0
 */
import { Option, Result, Schema } from "effect"
import * as Draggable from "../model/Draggable.ts"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Check from "../internal/kit/Checks.ts"
import * as GraphDraw from "../internal/types/GraphDraw.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import type { Diagram, Edge, Group, Node } from "../model/Diagram.ts"
import * as Mark from "../model/Mark.ts"
import type { Picture } from "../model/Mark.ts"
import * as Paint from "../picture/Paint.ts"
import * as PictureOf from "../picture/Picture.ts"
import * as Problem from "../model/Problem.ts"
import * as Type from "../draw/Type.ts"

export { None as Layout } from "../internal/types/Layout.ts"

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const Id = Schema.NonEmptyString
  const Meta = Schema.Record(Schema.String, Schema.String).annotate({
    description: "Notes on a step or flow as written, by key: value, params, returns, connectorRef, instruction, protocol, endpoint"
  })
  const Kind = Schema.Literals(["task", "tool", "input", "decision", "refdoc", "action", "connector"]).annotate({
    description: "What a step is: a task the agent does, a tool it calls, an input it's given, a decision it makes, a reference document it reads, an action it takes, or a connector to an outside service"
  })
  const Direction = Schema.Literals(["right", "down", "left", "up"]).annotate({ description: "The way steps read, from the first toward the last" })
  const Step = Schema.Struct({
    id: Id,
    label: Schema.String.annotate({ description: "What the step is called, as a reader should see it" }),
    kind: Kind,
    flow: Schema.optional(Id.annotate({ description: "The id of the flow whose frame the step sits in", [Draggable.names]: ["flows"] })),
    meta: Schema.optional(Meta)
  }).annotate({ ...Part.named("step", { steps: true }), title: "Step", description: "One thing an agent does, uses or reads" })
  const Flow = Schema.Struct({
    id: Id,
    label: Schema.String.annotate({ description: "Written at the top of the flow's frame, such as the agent's name" }),
    flow: Schema.optional(Id.annotate({ description: "The id of the flow this one sits inside", [Draggable.names]: ["flows"] })),
    direction: Schema.optional(Direction),
    collapsed: Schema.optional(Schema.Boolean.annotate({ description: "Drawn as one box with its steps hidden, and the lines to them ending at it" })),
    global: Schema.optional(Schema.Boolean.annotate({ description: "A flow with no frame of its own, holding what every other flow may read" })),
    meta: Schema.optional(Meta)
  }).annotate({ ...Part.named("flow"), title: "Flow", description: "A frame around the steps of one agent or team, which can hold more flows" })
  const Line = Schema.Struct({
    from: Id.annotate({ description: "The id of the step or flow the line leaves", [Draggable.names]: ["steps", "flows"] }),
    to: Id.annotate({ description: "The id of the step or flow the line reaches", [Draggable.names]: ["steps", "flows"] }),
    label: Schema.optional(Schema.String.annotate({ description: "A few words on the line, such as yes or no" })),
    semantic: Schema.Literals(["sequence", "reference", "failure"]).annotate({
      description: "sequence says what follows what, reference what reads what, failure what fails to where"
    })
  }).annotate({ ...Part.named("line"), title: "Line", description: "What one step or flow leads to, reads or fails to" })
  return Schema.Struct({
    title: Schema.String.annotate({ description: "The drawing's name, read out by screen readers" }),
    direction: Direction,
    steps: Schema.Array(Step),
    flows: Schema.Array(Flow),
    lines: Schema.Array(Line)
  }).annotate({ title: "Agentflow", description: "What an agent does: its flows, steps and the lines between them" })
})()
export type Model = typeof Model.Type

/**
 * What a step is: a task, a tool, an input, a decision, a reference document, an action or a connector to an outside
 * service.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Kind = Step["kind"]

/**
 * The kinds, in the order the legend and the colours go.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const KINDS: ReadonlyArray<Kind> = ["task", "tool", "input", "decision", "refdoc", "action", "connector"]

/**
 * What a line says: sequence what follows what, reference what reads what, failure what fails to where.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Semantic = Line["semantic"]

/**
 * Outside notes on a step or flow, such as its value, params, returns, connectorRef or instruction, as written.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Meta = NonNullable<Step["meta"]>

/**
 * One thing an agent does, uses or reads, by its kind, in the flow it sits in.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Step = Model["steps"][number]

/**
 * A frame around the steps of one agent or team, which can hold more flows, and be drawn collapsed as one box.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Flow = Model["flows"][number]

/**
 * A line from one step or flow to another, with what it says and a few words on it.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Line = Model["lines"][number]

/**
 * The way the steps read, from the first toward the last: right, down, left or up.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Direction = Model["direction"]

// ---------------------------------------------------------------------------------------------- check


/**
 * Everything wrong with the agent flow, each problem with its fix: an id used twice, a flow that isn't one or sits
 * inside itself, a line whose end is neither a step nor a flow or that goes back to where it starts, and a
 * connector a step names that isn't one.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const out: Array<Problem.Problem> = []
  const seen = new Map<string, string>()
  const note = (id: string, path: string): void => {
    const was = seen.get(id)
    if (was !== undefined) {
      out.push(Problem.make({ code: "duplicate-id", path, what: `"${id}" names both ${was} and this`, why: "A line can only end at one thing", fix: `Rename one of them` }))
    } else seen.set(id, path)
  }
  model.steps.forEach((step, index) => note(step.id, `steps[${index}]`))
  model.flows.forEach((flow, index) => note(flow.id, `flows[${index}]`))
  const flowIds = new Set(model.flows.map((flow) => flow.id))
  const parentOf = new Map(model.flows.map((flow) => [flow.id, flow.flow] as const))
  // A flow named that isn't one, changed to the nearest of the flows it could sit in, where one is near.
  const unknownFlow = (path: string, who: string, name: string, flows: ReadonlyArray<string>): Problem.Problem => {
    const near = Problem.closest(name, flows)
    return Problem.make({
      code: "unknown-flow",
      path,
      what: `"${who}" sits in "${name}", which isn't a flow`,
      why: "It has no frame to be drawn in",
      fix: Option.match(near, { onNone: () => `Name one of the flows: ${[...flowIds].join(", ")}`, onSome: (value) => `Change it to \`"${value}"\`, or add a flow with the id \`"${name}"\`` }),
      change: Option.getOrUndefined(Option.map(near, (value) => Problem.set(path, value)))
    })
  }
  model.steps.forEach((step, index) => {
    if (step.flow !== undefined && !flowIds.has(step.flow)) out.push(unknownFlow(`steps[${index}].flow`, step.id, step.flow, [...flowIds]))
  })
  model.flows.forEach((flow, index) => {
    if (flow.flow !== undefined && !flowIds.has(flow.flow)) {
      out.push(unknownFlow(`flows[${index}].flow`, flow.id, flow.flow, [...flowIds].filter((id) => !Check.inside(id, flow.id, parentOf))))
    }
    if (Check.reachesCycle(flow.id, parentOf)) {
      out.push(Problem.make({
        code: "flow-cycle",
        path: `flows[${index}].flow`,
        what: `"${flow.id}" sits inside itself`,
        why: "A frame can't hold the frame it's in",
        fix: `Take "${flow.id}" out of "${flow.flow}"`
      }))
    }
  })
  model.lines.forEach((line, index) => {
    for (const end of ["from", "to"] as const) {
      if (!seen.has(line[end])) {
        const path = `lines[${index}].${end}`
        const near = Problem.closest(line[end], [...seen.keys()])
        out.push(Problem.make({
          code: "unknown-end",
          path,
          what: `The line's ${end} "${line[end]}" is neither a step nor a flow`,
          why: "There's nowhere to draw that end",
          fix: Option.match(near, { onNone: () => `Name a step or flow: ${[...seen.keys()].slice(0, 8).join(", ")}`, onSome: (name) => `Change it to \`"${name}"\`, or add a step with the id \`"${line[end]}"\`` }),
          change: Option.getOrUndefined(Option.map(near, (value) => Problem.set(path, value)))
        }))
      }
    }
  })
  model.steps.forEach((step, index) => {
    const ref = step.meta?.["connectorRef"]
    if (ref === undefined) return
    const connector = ref.split(".")[0] ?? ref
    const found = model.steps.find((other) => other.id === connector)
    if (found === undefined || found.kind !== "connector") {
      // A name that names no step is changed to the nearest connector's, with what it calls kept. One that names
      // a step of another kind names something, so it is left for the writer to say which they meant.
      const path = `steps[${index}].meta.connectorRef`
      const near = found === undefined ? Problem.closest(connector, model.steps.filter((other) => other.kind === "connector").map((other) => other.id)) : Option.none()
      const value = Option.map(near, (name) => `${name}${ref.slice(connector.length)}`)
      out.push(Problem.make({
        code: "connector-unresolved",
        severity: "warning",
        path,
        what: `"${step.id}" names the connector "${connector}", which ${found === undefined ? "no step is" : `is a ${found.kind}, not a connector`}`,
        why: "The tool can't say which service it calls",
        fix: found !== undefined
          ? `Make "${connector}" a connector, or name a connector step`
          : Option.match(value, { onNone: () => `Add a connector step "${connector}", or fix the name`, onSome: (mended) => `Change it to \`"${mended}"\`, or add a connector step "${connector}"` }),
        change: Option.getOrUndefined(Option.map(value, (mended) => Problem.set(path, mended)))
      }))
    }
  })
  // The graph is made only of a model with no error: a flow inside itself has no graph.
  if (out.some((found) => found.severity === "error")) return out
  const { loops } = lowered(model)
  model.lines.forEach((line, index) => {
    if (loops.includes(index)) {
      out.push(Problem.make({
        code: "self-edge",
        severity: "warning",
        path: `lines[${index}]`,
        what: `The line from "${line.from}" goes back to it`,
        why: "A line is drawn between two boxes, so this one is left out",
        fix: `Remove it, or say it in the label of "${line.from}"`
      }))
    }
  })
  return out
}

// ---------------------------------------------------------------------------------------------- draw

const SHAPES: Readonly<Record<Kind, string>> = {
  task: "rounded",
  tool: "subroutine",
  input: "lean-right",
  decision: "diamond",
  refdoc: "lin-doc",
  action: "hexagon",
  connector: "cylinder"
}

const tone = (kind: Kind): string => Paint.series(KINDS.indexOf(kind))

const FLOW_TONE = Paint.series(KINDS.length)

const COLLAPSED = "collapsed"

/**
 * The model as the graph the layout places: flows as groups, a collapsed flow as one node, a line to a flow as
 * one to a step inside it. With it, which lines are written from a step or a flow back to itself and have no
 * edge in the graph, though the step or the flow is drawn.
 */
const lowered = (model: Model): Readonly<{ diagram: Diagram; loops: ReadonlyArray<number>; lines: ReadonlyArray<number> }> => {
  const flows = new Map(model.flows.map((flow) => [flow.id, flow] as const))
  // A flow inside itself, which the check refuses, is walked once round, as a drag may draw a model unchecked.
  const hidden = (flowId: string | undefined): string | undefined => {
    const seen = new Set<string>()
    for (let up = flowId; up !== undefined && !seen.has(up); up = flows.get(up)?.flow) {
      seen.add(up)
      if (flows.get(up)?.collapsed === true) return up
    }
    return undefined
  }
  const stepsIn = (flowId: string, seen: ReadonlySet<string> = new Set()): ReadonlyArray<string> => seen.has(flowId) ? [] : [
    ...model.steps.filter((step) => step.flow === flowId).map((step) => step.id),
    ...model.flows.filter((flow) => flow.flow === flowId).flatMap((flow) => stepsIn(flow.id, new Set([...seen, flowId])))
  ]
  /** The step a line to or from a flow ends at: the first inside that nothing inside leads to, or the last that leads to nothing inside. */
  const inside = (flowId: string, entering: boolean): string | undefined => {
    const members = new Set(stepsIn(flowId))
    const within = model.lines.filter((line) => members.has(line.from) && members.has(line.to))
    const wanted = [...members].filter((id) => !within.some((line) => (entering ? line.to : line.from) === id))
    return wanted[0] ?? [...members][0]
  }
  const hub = (id: string, entering: boolean): string | undefined => {
    if (flows.has(id)) return flows.get(id)?.collapsed === true ? id : inside(id, entering)
    const owner = model.steps.find((step) => step.id === id)
    const gone = hidden(owner?.flow)
    return gone ?? (owner === undefined ? undefined : id)
  }
  const nodes: Array<Node> = model.steps
    .filter((step) => hidden(step.flow) === undefined)
    .map((step): Node => ({
      id: step.id,
      label: step.label,
      kind: step.kind,
      shape: SHAPES[step.kind],
      ...(step.flow === undefined ? {} : { group: step.flow })
    }))
  const collapsed = model.flows.filter((flow) => flow.collapsed === true && hidden(flow.flow) === undefined)
  collapsed.forEach((flow) => {
    nodes.push({ id: flow.id, label: flow.label, kind: COLLAPSED, shape: "rounded", ...(flow.flow === undefined ? {} : { group: flow.flow }) })
  })
  const groups: Array<Group> = model.flows
    .filter((flow) => flow.collapsed !== true && hidden(flow.flow) === undefined && hidden(flow.id) === undefined)
    .map((flow): Group => ({
      id: flow.id,
      label: flow.label,
      kind: flow.global === true ? "global" : "flow",
      ...(flow.flow === undefined ? {} : { group: flow.flow }),
      ...(flow.direction === undefined ? {} : { direction: flow.direction })
    }))
  /** The flow a step or a flow sits in. */
  const around = (id: string): string | undefined => (flows.get(id) ?? model.steps.find((step) => step.id === id))?.flow
  const loops: Array<number> = []
  const lines: Array<number> = []
  const edges: Array<Edge> = model.lines.flatMap((line, index): ReadonlyArray<Edge> => {
    const from = hub(line.from, false)
    const to = hub(line.to, true)
    if (from === undefined || to === undefined) return []
    if (from === to) {
      // A line between two steps of one collapsed flow is hidden with them, and so is a hidden step's line to itself.
      if (line.from === line.to && hidden(around(line.from)) === undefined) loops.push(index)
      return []
    }
    lines.push(index)
    return [{
      from,
      to,
      kind: line.semantic,
      ...(line.label === undefined || line.label === "" ? {} : { label: line.label }),
      ...(line.semantic === "reference" ? { line: "dotted" as const, arrow: "none" as const } : {}),
      ...(line.semantic === "failure" ? { ends: { end: "cross" as const } } : {})
    }]
  })
  return {
    diagram: {
      title: model.title,
      nodes,
      edges,
      ...(groups.length === 0 ? {} : { groups }),
      layout: { type: "flow", direction: model.direction }
    },
    loops,
    lines
  }
}

/**
 * The model as the graph the layout places.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const lower = (model: Model): Diagram => lowered(model).diagram

const NODE_KIND = new Map<string, Kind>(KINDS.map((kind) => [kind, kind] as const))

/** The room a collapsed flow's box takes: its label, a dashed line and three dots. */
const COLLAPSED_SIZE = { width: 196, height: 76 } as const

/** The graph's marks, coloured: a tone per kind of step, a tinted frame per flow, three dots on a collapsed flow. */
const painted = (picture: Picture): Picture => {
  const marks = picture.marks.flatMap((mark): ReadonlyArray<Mark.Mark> => {
    if (mark.role === "node" && mark.kind !== undefined) {
      if (mark.kind === COLLAPSED && mark.shape.type === "box") {
        const { x, y, width, height } = mark.shape
        const line = y + height - 22
        const dots = y + height - 11
        const dash: Mark.Mark = {
          id: `${mark.id}:fold`,
          role: "node-detail",
          of: mark.of,
          shape: Mark.Path.line([{ x: x + 12, y: line }, { x: x + width - 12, y: line }]),
          stroke: FLOW_TONE,
          dash: "dashed",
          card: true
        }
        const dot = (at: number): Mark.Mark => ({
          id: `${mark.id}:dot:${at}`,
          role: "node-detail",
          of: mark.of,
          shape: { type: "ellipse", cx: x + width / 2 + (at - 1) * 10, cy: dots, rx: 2, ry: 2 },
          fill: FLOW_TONE,
          card: true
        })
        return [{ ...mark, stroke: FLOW_TONE }, dash, dot(0), dot(1), dot(2)]
      }
      const kind = NODE_KIND.get(mark.kind)
      return [{ ...mark, stroke: kind === undefined ? FLOW_TONE : tone(kind) }]
    }
    if (mark.role === "frame") return [{ ...mark, stroke: FLOW_TONE }]
    return [mark]
  })
  return { ...picture, marks }
}

/** Where each of the graph's parts is in the model: a node is a step or a collapsed flow, a group a flow and an edge a line. */
const pathsOf = (model: Model, { diagram, lines }: ReturnType<typeof lowered>): GraphDraw.Paths => {
  const partOf = ({ id }: Readonly<{ id: string }>): Mark.Of => {
    const step = model.steps.findIndex((each) => each.id === id)
    return step < 0 ? ["flows", model.flows.findIndex((flow) => flow.id === id)] : ["steps", step]
  }
  return { nodes: diagram.nodes.map(partOf), edges: lines.map((line): Mark.Of => ["lines", line]), groups: (diagram.groups ?? []).map(partOf) }
}

/**
 * The agent flow drawn as a flowchart's graph, a colour for each kind of step and a frame for each flow, or an empty
 * picture where it can't be laid out.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const draw = (model: Model, options?: Type.Drawing): Picture => {
  const low = lowered(model)
  const drawn = GraphDraw.draw({
    diagram: low.diagram,
    options: {
      measure: options?.measure,
      effort: options?.effort,
      icons: options?.icons,
      // A line to a flow runs to a step inside it, so the flow places the graph as it is, with no line cut at a frame.
      arrange: GraphDraw.ownLayout,
      size: (node) => (node.kind === COLLAPSED ? COLLAPSED_SIZE : undefined),
      paint: painted,
      paths: pathsOf(model, low)
    }
  })
  return Result.match(drawn, {
    onFailure: () => PictureOf.empty(titleOf(model)),
    onSuccess: (picture) => ({ ...picture, title: titleOf(model), description: describe(model) })
  })
}

// ---------------------------------------------------------------------------------------------- describe

const FLOWS_OF = (model: Model, id: string | undefined): ReadonlyArray<Step> => model.steps.filter((step) => step.flow === id)

/** The agent flow's title as words say it, or "Agent flow" where it has none that says something, as each type names one. */
const titleOf = (model: Model): string => Prose.titleOf("Agent flow", model.title)

/**
 * The agent flow in words, as Markdown: its title, each step with its kind under the flow it's in, and what each line
 * says.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const describe = (model: Model): string => {
  const labels = new Map<string, string>([...model.steps.map((step) => [step.id, Label.decode(step.label)] as const), ...model.flows.map((flow) => [flow.id, Label.decode(flow.label)] as const)])
  const name = (id: string): string => labels.get(id) ?? id
  const said: Readonly<Record<Semantic, string>> = { sequence: "then", reference: "reads", failure: "fails to" }
  const flowLine = (flow: Flow, depth: number): ReadonlyArray<string> => [
    `${"  ".repeat(depth)}- Flow ${Label.decode(flow.label)}${flow.collapsed === true ? " (collapsed)" : ""}${flow.global === true ? " (shared)" : ""}${flow.meta?.["instruction"] === undefined ? "" : `: ${Label.decode(flow.meta["instruction"])}`}`,
    ...FLOWS_OF(model, flow.id).map((step) => `${"  ".repeat(depth + 1)}- ${Label.decode(step.label)} (${step.kind})`),
    ...model.flows.filter((child) => child.flow === flow.id).flatMap((child) => flowLine(child, depth + 1))
  ]
  return [
    Prose.heading(titleOf(model)),
    "",
    ...FLOWS_OF(model, undefined).map((step) => `- ${Label.decode(step.label)} (${step.kind})`),
    ...model.flows.filter((flow) => flow.flow === undefined).flatMap((flow) => flowLine(flow, 0)),
    ...(model.lines.length === 0 ? [] : [""]),
    ...model.lines.map((line) => `- ${name(line.from)} ${said[line.semantic]} ${name(line.to)}${line.label === undefined || Label.blank(line.label) ? "" : ` (${Label.decode(line.label)})`}`)
  ].join("\n")
}

/**
 * The agent flow as a type: its name, and the functions over its model that title, check, draw and describe it.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = Type.make({
  name: "agentflow",
  title: titleOf,
  check,
  draw,
  describe
})

// ---------------------------------------------------------------------------------------------- make

type StepSpec<Fid extends string> = Omit<Step, "id" | "flow"> & Readonly<{ flow?: Fid }>
type FlowSpec<Fid extends string> = Omit<Flow, "id" | "flow"> & Readonly<{ flow?: Fid }>
type LineSpec<Id extends string> = Omit<Line, "from" | "to" | "semantic"> & Readonly<{ from: Id; to: Id; semantic?: Semantic }>

/**
 * An agent flow from its parts, with each flow, step and line named by an id that has to exist.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = <const Id extends string, const Fid extends string = never>(spec: Readonly<{
  title: string
  direction?: Direction | undefined
  flows?: { readonly [K in Fid]: FlowSpec<NoInfer<Fid>> } | undefined
  steps: { readonly [K in Id]: StepSpec<NoInfer<Fid>> }
  lines?: ReadonlyArray<LineSpec<NoInfer<Id> | NoInfer<Fid>>> | undefined
}>): Model => ({
  title: spec.title,
  direction: spec.direction ?? "down",
  steps: Object.entries<StepSpec<Fid>>(spec.steps).map(([id, step]) => ({ id, ...step })),
  flows: Object.entries<FlowSpec<Fid>>(spec.flows ?? {}).map(([id, flow]) => ({ id, ...flow })),
  lines: (spec.lines ?? []).map((line) => ({ ...line, semantic: line.semantic ?? "sequence" }))
})
