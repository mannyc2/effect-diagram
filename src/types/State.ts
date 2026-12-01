/**
 * The state diagram: states, the transitions between them, and what each is inside. A composite state holds
 * states of its own, and a region is one of the parts a composite is split into that run side by side.
 * It draws through `Diagram` and `Arrange.draw`, adding what a graph's marks don't hold.
 *
 * @since 0.1.0
 */
import { Schema } from "effect"
import * as Check from "../internal/kit/Checks.ts"
import * as Draggable from "../model/Draggable.ts"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Common from "../internal/types/CommonSchema.ts"
import * as GraphDraw from "../internal/types/GraphDraw.ts"
import type { Diagram, Edge, Group, Node } from "../model/Diagram.ts"
import * as GraphMarks from "../internal/scene/GraphMarks.ts"
import * as Parts from "../internal/picture/Parts.ts"
import * as Text from "../internal/kit/Text.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import type { Mark, Of } from "../model/Mark.ts"
import type * as Measure from "../internal/text/Measure.ts"
import * as Problem from "../model/Problem.ts"
import * as Type from "../draw/Type.ts"
import * as Forming from "../internal/draw/Forming.ts"
import * as Stack from "../internal/types/chart/Stack.ts"

export { None as Layout } from "../internal/types/Layout.ts"

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const StateSchema = Schema.Struct({
    id: Schema.NonEmptyString.annotate({
      description: "What a transition names it by. A start or end state is `<parent>_start` or `<parent>_end`, with `root` for the diagram's own"
    }),
    label: Schema.String.annotate({ description: "What the state is called. Empty for a start, end, fork, join or choice, which are drawn as marks and not words" }),
    details: Schema.Array(Schema.String).annotate({ description: "Lines under the name, such as what the state does" }),
    kind: Schema.Literals(["state", "start", "end", "fork", "join", "choice", "composite", "region"]).annotate({
      description: "state is an ordinary state; start and end are the filled and ringed dots; fork and join are bars that split and merge; choice is a diamond; a composite holds states of its own; a region is one of the parts a composite is split into, which run side by side"
    }),
    parent: Schema.optional(Schema.String.annotate({ description: "The id of the composite state or region it's inside", [Draggable.names]: ["states"] })),
    direction: Schema.optional(Common.Direction.annotate({ description: "On a composite state, the way what's inside it reads, where it differs from the diagram" })),
    note: Schema.optional(Schema.Struct({
      position: Schema.Literals(["left", "right"]),
      text: Schema.String
    }).annotate({ description: "A note beside the state" })),
    classes: Schema.Array(Schema.String).annotate({ description: "The ids of the classes whose styles the state takes" }),
    style: Schema.optional(Common.StyleRecord),
    link: Schema.optional(Schema.Struct({
      href: Schema.String,
      tooltip: Schema.optional(Schema.String)
    }).annotate({ description: "Where pressing the state goes" }))
  }).annotate({ ...Part.named("state", { steps: true }), title: "State", description: "A state, a mark that starts or ends or splits or merges, or a composite state that holds others" })
  const Transition = Schema.Struct({
    from: Schema.String.annotate({ description: "The id of the state it leaves", [Draggable.names]: ["states"] }),
    to: Schema.String.annotate({ description: "The id of the state it reaches", [Draggable.names]: ["states"] }),
    label: Schema.optional(Schema.String.annotate({ description: "What causes it, such as submit or if n < 0" }))
  }).annotate({ ...Part.named("transition"), title: "Transition", description: "A change from one state to another" })
  return Schema.Struct({
    title: Schema.String.annotate({ description: "The diagram's name, read out by screen readers and used as its heading" }),
    direction: Common.Direction,
    states: Schema.Array(StateSchema),
    transitions: Schema.Array(Transition),
    classes: Schema.Array(Common.styleClass("A set of styles that states name in their classes", "Class"))
  }).annotate({ title: "State diagram", description: "States, the transitions between them, and what each is inside" })
})()
export type Model = typeof Model.Type

/**
 * The way the diagram or a composite state reads: TB from top to bottom, BT, LR or RL.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Direction = Model["direction"]

/**
 * What a state is: an ordinary state, a start or end dot, a fork or join bar, a choice diamond, a composite that
 * holds states, or a region of one.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Kind = State["kind"]

/**
 * A note beside a state, on its left or its right.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Note = NonNullable<State["note"]>

/**
 * Inline CSS by property, kept to the ones a style may set: fill, stroke, colour, widths and dashes.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Style = ClassDef["style"]

/**
 * A state, a mark that starts or ends or splits or merges, or a composite state that holds others.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type State = Model["states"][number]

/**
 * A change from one state to another, with what causes it.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Transition = Model["transitions"][number]

/**
 * A set of styles that states name in their classes.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type ClassDef = Model["classes"][number]

/**
 * Whether a state holds other states: a composite or a region.
 *
 * @stability stable
 * @category predicates
 * @since 0.1.0
 */
export const isComposite = (state: State): boolean => state.kind === "composite" || state.kind === "region"

/**
 * The words a state is called in text: its label, or `start` or `end` where it has none, as where it has an icon alone.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const nameOf = (state: State): string => {
  if (!Label.blank(state.label)) return state.label
  if (state.kind === "start") return state.parent === undefined || state.parent.startsWith("divider-id-") ? "start" : `start of ${state.parent}`
  if (state.kind === "end") return state.parent === undefined || state.parent.startsWith("divider-id-") ? "end" : `end of ${state.parent}`
  return state.id
}

/**
 * Where a transition is written: in the composite state or region that holds both its ends, or at the top where they differ.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const scopeOf = (model: Model, transition: Transition): string | undefined => {
  const from = model.states.find((state) => state.id === transition.from)?.parent
  return from === model.states.find((state) => state.id === transition.to)?.parent ? from : undefined
}

/**
 * The model in the one order a text of it reads back in: the states of each scope in turn, each followed by
 * what it holds, with a scope's start and end states last, in the order its transitions reach them; and the
 * transitions of what each state holds before those of the scope that holds it.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const ordered = (model: Model): Model => {
  const lines = (id: string | undefined): ReadonlyArray<Transition> => model.transitions.filter((transition) => scopeOf(model, transition) === id)
  const members = (id: string | undefined): ReadonlyArray<State> => {
    const held = model.states.filter((state) => state.parent === id)
    const marks = held.filter((state) => state.kind === "start" || state.kind === "end")
    const mentioned = lines(id).flatMap((transition) => [transition.from, transition.to])
    const first = (state: State): number => {
      const at = mentioned.indexOf(state.id)
      return at === -1 ? mentioned.length : at
    }
    return [...held.filter((state) => state.kind !== "start" && state.kind !== "end"), ...[...marks].sort((a, b) => first(a) - first(b))]
  }
  const states = (id: string | undefined): ReadonlyArray<State> =>
    members(id).flatMap((state) => [state, ...states(state.id)])
  const transitions = (id: string | undefined): ReadonlyArray<Transition> => [
    ...members(id).flatMap((state) => transitions(state.id)),
    ...lines(id)
  ]
  const kept = states(undefined)
  return kept.length === model.states.length ? { ...model, states: kept, transitions: transitions(undefined) } : model
}

// ---------------------------------------------------------------------------------------------- check

/**
 * Everything wrong with the state diagram, each problem with its fix: a state or a class named twice, a parent or a
 * transition's end that isn't a state, a parent that isn't a composite or a region, a state inside itself, a region
 * outside a composite, a direction on a state that holds none, and a composite that holds nothing.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const ids = model.states.map((state) => state.id)
  const known = new Set(ids)
  const byId = new Map(model.states.map((state) => [state.id, state]))
  const parentOf = new Map(model.states.map((state) => [state.id, state.parent]))
  const classIds = model.classes.map((item) => item.id)
  return [
    ...Check.duplicateIds("duplicate-state", "states", "states", ids),
    ...model.states.flatMap((state, index): ReadonlyArray<Problem.Problem> => {
      const path = `states[${index}]`
      const parent = state.parent === undefined ? undefined : byId.get(state.parent)
      return [
        ...(state.parent === undefined || known.has(state.parent) ? [] : [
          Check.missing("missing-state", `${path}.parent`, "a state", `"${state.id}" is inside "${state.parent}", and no state has that id`, state.parent, ids)
        ]),
        ...(parent === undefined || isComposite(parent) ? [] : [
          Problem.make({
            code: "parent-not-composite",
            path: `${path}.parent`,
            what: `"${state.id}" is inside "${parent.id}", which isn't a composite state or a region`,
            why: "Only a composite state or a region holds other states",
            fix: `Set the kind of "${parent.id}" to "composite", or move "${state.id}" out of it`,
            change: Problem.set(`states[${ids.indexOf(parent.id)}].kind`, "composite")
          })
        ]),
        ...(Check.loops(state.id, parentOf) ? [
          Problem.make({
            code: "inside-itself",
            path: `${path}.parent`,
            what: `"${state.id}" is inside itself, by way of its parents`,
            why: "It could never be drawn: each would have to hold the other",
            fix: "Move it out of the state it's inside"
          })
        ] : []),
        ...(state.kind === "region" && (parent === undefined || parent.kind !== "composite") ? [
          Problem.make({
            code: "region-alone",
            path: `${path}.parent`,
            what: `The region "${state.id}" isn't in a composite state`,
            why: "A region is one of the parts a composite state is split into",
            fix: "Give it the id of a composite state as its parent"
          })
        ] : []),
        ...(state.direction !== undefined && !isComposite(state) ? [
          Problem.make({
            code: "direction-unused",
            severity: "warning",
            path: `${path}.direction`,
            what: `"${state.id}" has a direction, and holds no states`,
            why: "A direction says how the states inside read",
            fix: "Remove it"
          })
        ] : []),
        ...(state.kind === "composite" && !model.states.some((other) => other.parent === state.id) ? [
          Problem.make({
            code: "empty-composite",
            severity: "warning",
            path,
            what: `The composite state "${state.id}" holds no states`,
            why: "It's drawn as an empty frame",
            fix: `Put states inside it, or set its kind to "state"`
          })
        ] : [])
      ]
    }),
    ...Check.duplicateIds("duplicate-class", "classes", "classes", classIds),
    ...model.transitions.flatMap((transition, index): ReadonlyArray<Problem.Problem> => [
      ...(known.has(transition.from) ? [] : [
        Check.missing("missing-state", `transitions[${index}].from`, "a state", `The transition to "${transition.to}" starts at "${transition.from}", and no state has that id`, transition.from, ids)
      ]),
      ...(known.has(transition.to) ? [] : [
        Check.missing("missing-state", `transitions[${index}].to`, "a state", `The transition from "${transition.from}" goes to "${transition.to}", and no state has that id`, transition.to, ids)
      ])
    ])
  ]
}

// ---------------------------------------------------------------------------------------------- diagram

const NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/

const SHAPES: Readonly<Record<string, string>> = { start: "sm-circ", end: "fr-circ", fork: "fork", join: "join", choice: "choice" }

const SIZES: Readonly<Record<string, readonly [number, number]>> = { start: [20, 20], end: [24, 24], choice: [34, 34] }

/** Where a place the graph names in a state is in the model: its rows are its details, and a note's words its text. */
const fields = (of: Of): Of => {
  const [list, , field, rest, row] = of
  if (list === "states" && field === "rows") return [...of.slice(0, 2), "details", ...(row === undefined ? [] : [row])]
  if (list === "states" && field === "note" && rest === "label") return [...of.slice(0, 3), "text"]
  return of
}

/**
 * A state diagram's model as the graph that draws it, with where each part of it came from and what the graph can't hold.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const toDiagram = (model: Model) => {
  const isWide = GraphDraw.isAcross(model.direction)
  const sizes = new Map<string, Readonly<{ width: number; height: number }>>()
  const nodes: Array<Node> = []
  const paths: Array<ReadonlyArray<string | number>> = []
  const groups: Array<Group> = []
  const groupPaths: Array<ReadonlyArray<string | number>> = []
  model.states.forEach((state, index) => {
    if (isComposite(state)) {
      groups.push({
        id: state.id,
        ...(state.kind === "region" || state.label === "" ? {} : { label: state.label }),
        ...(state.kind === "region" ? { kind: "region" } : {}),
        ...(state.parent === undefined ? {} : { group: state.parent }),
        ...(state.direction === undefined ? {} : { direction: GraphDraw.flowOf(state.direction) })
      })
      groupPaths.push(["states", index])
      return
    }
    const style = GraphDraw.styled(model.classes, state.classes, state.style)
    const kind = state.classes.find((name) => NAME.test(name))
    nodes.push({
      id: state.id,
      label: state.label,
      ...(state.details.length === 0 ? {} : { rows: [state.details.map((cells) => ({ cells: [cells] }))] }),
      ...(SHAPES[state.kind] === undefined ? {} : { shape: SHAPES[state.kind] }),
      ...(kind === undefined ? {} : { kind }),
      ...(state.parent === undefined ? {} : { group: state.parent }),
      ...(style === undefined ? {} : { style }),
      ...(state.link === undefined ? {} : { link: state.link.href, ...(state.link.tooltip === undefined || state.link.tooltip === "" ? {} : { tooltip: state.link.tooltip }) })
    })
    paths.push(["states", index])
    const fixed = SIZES[state.kind]
    if (fixed !== undefined) sizes.set(state.id, { width: fixed[0], height: fixed[1] })
    if (state.kind === "fork" || state.kind === "join") sizes.set(state.id, isWide ? { width: 8, height: 72 } : { width: 72, height: 8 })
  })
  const edges: Array<Edge> = []
  const edgePaths: Array<ReadonlyArray<string | number>> = []
  model.transitions.forEach((transition, index) => {
    edges.push({ from: transition.from, to: transition.to, ...(transition.label === undefined || transition.label === "" ? {} : { label: transition.label }) })
    edgePaths.push(["transitions", index])
  })
  const notes: Array<Node> = []
  model.states.forEach((state, index) => {
    if (state.note === undefined || isComposite(state)) return
    const id = `${state.id}-note`
    notes.push({ id, label: state.note.text, kind: "note", ...(state.parent === undefined ? {} : { group: state.parent }) })
    paths.push(["states", index, "note"])
    edges.push(state.note.position === "left" ? { from: id, to: state.id, line: "dotted", arrow: "none" } : { from: state.id, to: id, line: "dotted", arrow: "none" })
    edgePaths.push(["states", index, "note"])
  })
  const diagram: Diagram = {
    title: model.title,
    nodes: [...nodes, ...notes],
    edges,
    ...(groups.length === 0 ? {} : { groups }),
    layout: { type: "flow", direction: GraphDraw.flowOf(model.direction) }
  }
  return { diagram, paths, edgePaths, groupPaths, sizes }
}

// ---------------------------------------------------------------------------------------------- words

const titleOf = (model: Model): string => Prose.titleOf("State diagram", model.title)

/**
 * The state diagram in words, as Markdown: its title, the way it reads, its counts, each transition, what each
 * composite holds, the states with more to say, and the notes.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const describe = (model: Model): string => {
  const names = new Map(model.states.map((state) => [state.id, Label.decode(nameOf(state))]))
  const nameOfId = (id: string): string => names.get(id) ?? id
  const inside = (id: string): ReadonlyArray<State> => model.states.filter((state) => state.parent === id)
  const composites = model.states.filter((state) => state.kind === "composite")
  const plain = model.states.filter((state) => state.kind !== "composite" && state.kind !== "region")
  const counts = [
    `${plain.length} ${plain.length === 1 ? "state" : "states"}`,
    `${model.transitions.length} ${model.transitions.length === 1 ? "transition" : "transitions"}`
  ]
  const said = (state: State): string => {
    const kind = state.kind === "fork" ? " (a fork)" : state.kind === "join" ? " (a join)" : state.kind === "choice" ? " (a choice)" : ""
    const details = state.details.length === 0 ? "" : `: ${state.details.join("; ")}`
    return `${Label.decode(nameOf(state))}${kind}${details}`
  }
  return [
    Prose.heading(titleOf(model)),
    "",
    `State diagram, read ${GraphDraw.directionWords(model.direction)}: ${counts.join(" and ")}.`,
    ...(model.transitions.length === 0 ? [] : ["", ...model.transitions.map((transition) => {
      const label = transition.label === undefined || Label.blank(transition.label) ? "" : `, when ${Label.decode(transition.label)}`
      return `- ${nameOfId(transition.from)} goes to ${nameOfId(transition.to)}${label}.`
    })]),
    ...composites.flatMap((composite) => {
      const regions = inside(composite.id).filter((state) => state.kind === "region")
      const held = regions.length > 0 ? regions.map((region) => inside(region.id)) : [inside(composite.id)]
      return [
        "",
        `${Label.decode(nameOf(composite))} holds ${held.length > 1 ? `${held.length} parts that run together: ` : ""}${held.map((part) => part.filter((state) => state.kind !== "start" && state.kind !== "end").map((state) => Label.decode(nameOf(state))).join(", ") || "nothing else").join("; ")}.`
      ]
    }),
    ...model.states.filter((state) => state.details.length > 0 || state.kind === "fork" || state.kind === "join" || state.kind === "choice").map((state) => `- ${said(state)}`).map((line, index) => (index === 0 ? `\nStates with more to say:\n${line}` : line)),
    ...model.states.flatMap((state) => (state.note === undefined ? [] : [`- Note ${state.note.position} of ${Label.decode(nameOf(state))}: ${Label.decode(state.note.text)}`])).map((line, index) => (index === 0 ? `\nNotes:\n${line}` : line))
  ].join("\n")
}

// ---------------------------------------------------------------------------------------------- narrow

/** A choice, fork or join: a state the column passes through, its ways said under the state before it. */
const PASSED: ReadonlySet<Kind> = new Set(["choice", "fork", "join"])

/** A state's card in the column: its name, and its details under a rule, at the size the wide drawing sets them, with the page's icons and formulas. */
const cardOf = (state: State, index: number, measure: Measure.Measure | undefined, resolve: Label.Resolve): Stack.Card => ({
  id: `node:${state.id}`,
  ...(state.parent === undefined ? {} : { group: state.parent }),
  draw: ({ x, y, width }) => {
    const of: Of = ["states", index]
    const id = `node:${state.id}`
    const inner = Math.max(40, width - 20)
    const label = Label.layout(nameOf(state), { size: 14, weight: 600, maxWidth: inner, measure, ...resolve })
    const details = state.details.map((text) => Label.layout(text, { size: 12, maxWidth: inner, measure, ...resolve }))
    const rows = details.reduce((sum, words) => sum + words.height, 0)
    const height = Math.ceil(12 + label.height + (details.length === 0 ? 0 : 9 + rows) + 12)
    const marks: Array<Mark> = [
      { id, role: "node", of, shape: { type: "box", x, y, width, height, radius: 6 }, fill: "bg", stroke: "line", press: true, card: true },
      { id: `${id}:label`, role: "node-label", of: [...of, "label"], shape: { type: "text", x: x + 10, y: y + 12, width: inner, height: label.height }, fill: "fg", words: label, card: true }
    ]
    let top = y + 12 + label.height + 4
    if (details.length > 0) {
      marks.push({ id: `${id}:rule:0`, role: "node-detail", of: [...of, "details"], shape: { type: "path", segments: [["M", x, top], ["L", x + width, top]] }, stroke: "line", card: true })
      top += 5
    }
    // Each row named by its words, as the wide drawing names it.
    const names = Parts.named(state.details)
    details.forEach((words, at) => {
      marks.push({ id: `${id}:row:0:${names[at] ?? at}:0`, role: "node-row", of: [...of, "details", at], shape: { type: "text", x: x + 10, y: top, width: inner, height: words.height }, fill: "fg", words, card: true })
      top += words.height
    })
    if (state.note === undefined) return { height, marks }
    const note = Label.layout(state.note.text, { size: 12, maxWidth: inner, measure, align: "start", ...resolve })
    marks.push(Text.mark(`node:${state.id}-note`, "node-note", [...of, "note"], note, { x: x + 10, top: y + height + 6, round: false, fill: "muted" }))
    return { height: height + 6 + note.height, marks }
  }
})

/**
 * What a screen reader calls a transition's line, wide or stacked, as `GraphMarks.lineName` calls one: by its
 * label's words, or by the states it is written between, one with no words of its own, such as a start or an end,
 * as the diagram's text calls it, "from Points to end".
 */
const lineNames = (model: Model): ((from: string, to: string, label: string | undefined) => string) => {
  const byId = new Map(model.states.map((state) => [state.id, state]))
  const { diagram } = toDiagram(model)
  const called: Diagram = {
    ...diagram,
    nodes: diagram.nodes.map((node) => {
      const state = byId.get(node.id)
      return state === undefined || !Label.blank(state.label) ? node : { ...node, label: nameOf(state) }
    })
  }
  return (from, to, label) => GraphMarks.lineName(called, { from, to, ...(label === undefined ? {} : { label }) })
}

/**
 * The state diagram for a room too narrow for its drawing, as a stack: its states in one column, each composite
 * a frame around what it holds, and each transition said under the state it leaves. A choice, fork or join is
 * passed through, its ways said under the state before it, "they continue shipping the package, not matched";
 * a start isn't drawn, since the column starts where it does, and a line to an end says so.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const stackOf = (model: Model, measure?: Measure.Measure, resolve: Label.Resolve = {}): Stack.Stack => {
  const byId = new Map(model.states.map((state) => [state.id, state]))
  const named = lineNames(model)
  const lines: Array<Omit<Stack.Line, "id">> = []
  const ends: Array<number | Stack.Ends> = []
  model.states.forEach((state) => {
    if (state.kind !== "state") return
    const walk = (from: string, labels: ReadonlyArray<string>, seen: ReadonlySet<string>): void =>
      model.transitions.forEach((transition, index) => {
        if (transition.from !== from) return
        const target = byId.get(transition.to)
        const said = Stack.draws(transition.label, resolve.icons) ? [...labels, transition.label] : labels
        if (target !== undefined && PASSED.has(target.kind) && !seen.has(target.id)) return walk(target.id, said, new Set([...seen, target.id]))
        const end = target === undefined ? transition.to : nameOf(target)
        const label = said.join(", ")
        // Said by its words alone: an icon the page draws is drawn, and said nowhere.
        const words = said.filter((each) => Stack.hasWords(each)).join(", ")
        ends.push(from === state.id ? index : { from: state.id, to: transition.to })
        lines.push({
          from: `node:${state.id}`,
          to: `node:${transition.to}`,
          end,
          ...(label === "" ? {} : { label }),
          of: ["transitions", index],
          name: named(state.id, transition.to, words === "" ? undefined : words)
        })
      })
    walk(state.id, [], new Set([state.id]))
  })
  // The wide drawing's lines are the transitions', in their order, then the notes'.
  const ids = Stack.lineIds(toDiagram(model).diagram.edges, ends)
  return {
    cards: model.states.flatMap((state, index) => (state.kind === "state" ? [cardOf(state, index, measure, resolve)] : [])),
    lines: lines.map((line, at) => ({ ...line, id: ids[at] ?? "" })),
    groups: model.states.flatMap((state, index) =>
      isComposite(state) ? [{ id: state.id, label: state.kind === "region" ? "" : state.label, of: ["states", index], labelOf: ["states", index, "label"], ...(state.parent === undefined ? {} : { group: state.parent }) }] : []
    )
  }
}

// ---------------------------------------------------------------------------------------------- the type

/** The type as its graph alone draws it: at its words' size, however wide that is. */
const wide: Type.Type<Model> = GraphDraw.type({
  name: "state",
  title: titleOf,
  check,
  graph: (model, options) => {
    const built = toDiagram(model)
    return {
      diagram: built.diagram,
      options: {
        measure: options?.measure,
        effort: options?.effort,
        icons: options?.icons,
        math: options?.math,
        size: (node) => built.sizes.get(node.id),
        paths: { nodes: built.paths, edges: built.edgePaths, groups: built.groupPaths, fields }
      }
    }
  },
  describe
})

/** The state diagram's forms by room: drawn, and the stack, in any room the drawing doesn't fit across. */
const FORMS: ReadonlyArray<Forming.Form> = [{ name: "drawn", set: {} }, Forming.fallback({ name: "stack", set: {} })]

/**
 * The state diagram as a type of the graph family: its name, title, check and words, drawn as its graph or, in its
 * form named stack, as a column of cards.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = Type.make({
  name: wide.name,
  title: titleOf,
  check: wide.check,
  describe,
  forms: () => FORMS,
  draw: (model, options) => {
    if (options?.form === "stack") {
      const resolve: Label.Resolve = { icons: options.icons, math: options.math }
      const stacked = Stack.draw(stackOf(model, options.measure, resolve), { room: options.room ?? 0, measure: options.measure, ...resolve })
      // In the order of the drawing's keys, as the stack was spread over it before, so a picture's JSON is as it was.
      return { width: stacked.width, height: stacked.height, marks: stacked.marks, description: describe(model), title: titleOf(model) }
    }
    const picture = wide.draw(model, options)
    // An end's ring is drawn in its dot's colour, as Pele draws both in its lines' colour; a flowchart's
    // framed circle keeps a node's outline.
    const rings = new Set(model.states.filter((state) => state.kind === "end").map((state) => `node:${state.id}:shape`))
    // And a transition's line is called as the stack calls it.
    const named = lineNames(model)
    return {
      ...picture,
      marks: picture.marks.map((mark) => {
        const [part, at] = mark.of
        const transition = mark.role === "line" && part === "transitions" && typeof at === "number" ? model.transitions[at] : undefined
        const called = transition === undefined ? mark : { ...mark, name: named(transition.from, transition.to, transition.label) }
        return rings.has(mark.id) ? { ...called, stroke: "fg" } : called
      })
    }
  }
})

// ---------------------------------------------------------------------------------------------- make

type StateSpec<Id extends string> = Readonly<{
  label?: string
  details?: ReadonlyArray<string>
  kind?: Kind
  parent?: Id
  direction?: Direction
  note?: Note
  classes?: ReadonlyArray<string>
  style?: Style
  link?: Readonly<{ href: string; tooltip?: string }>
}>

/**
 * What `make` takes: the states by id, the transitions, which name them, and the classes by name.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Spec<Id extends string> = Readonly<{
  title?: string
  direction?: Direction
  states: { readonly [K in Id]: StateSpec<NoInfer<Id>> }
  transitions?: ReadonlyArray<Readonly<{ from: NoInfer<Id>; to: NoInfer<Id>; label?: string }>>
  classes?: Readonly<Record<string, Style>>
}>

const entries = <K extends string, V>(record: Readonly<Record<K, V>>): ReadonlyArray<readonly [K, V]> => {
  const out: Array<readonly [K, V]> = []
  for (const key in record) if (Object.prototype.hasOwnProperty.call(record, key)) out.push([key, record[key]])
  return out
}

/**
 * A state diagram from its parts, in which a wrong id doesn't compile.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = <const Id extends string>(spec: Spec<Id>): Model => ({
  title: spec.title ?? "",
  direction: spec.direction ?? "TB",
  states: entries(spec.states).map(([id, state]): State => ({
    id,
    label: state.label ?? (state.kind === "start" || state.kind === "end" || state.kind === "fork" || state.kind === "join" || state.kind === "choice" || state.kind === "region" ? "" : id),
    details: state.details ?? [],
    kind: state.kind ?? "state",
    ...(state.parent === undefined ? {} : { parent: state.parent }),
    ...(state.direction === undefined ? {} : { direction: state.direction }),
    ...(state.note === undefined ? {} : { note: state.note }),
    classes: state.classes ?? [],
    ...(state.style === undefined ? {} : { style: state.style }),
    ...(state.link === undefined ? {} : { link: state.link })
  })),
  transitions: spec.transitions ?? [],
  classes: Object.entries(spec.classes ?? {}).map(([id, style]) => ({ id, style }))
})
