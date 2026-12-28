/**
 * A graph type from a table: what each collection of its model draws, said once. `parts` draws its elements as nodes
 * and groups, `groups` as boxes round the parts that name them, `lines` as lines between parts. From the same entries
 * the builder keys every part, finds each line's ends and each part's group, says what is left out, and writes the alt
 * text; it joins notes to what they are for, and the graph kit draws the spec. A collection with no entry is a type
 * error, so a new one cannot be forgotten.
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import { memoize } from "effect/Function"
import * as Number from "effect/Number"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import type * as Diagram from "../Diagram.ts"
import type * as Fit from "../Fit.ts"
import { type Count, namesOf, pictured, says } from "./Draw.ts"
import * as Kit from "./Graph.ts"

/** What the builder reads of any element: a part's words, link and parent, a line's ends. */
interface Element {
  readonly id?: string
  readonly label?: string
  readonly link?: string
  readonly parent?: string
  readonly from?: string
  readonly to?: string
  readonly length?: number
}
interface Titled {
  readonly title?: string
  readonly notes?: ReadonlyArray<{ readonly id: string; readonly text: string; readonly for?: string }>
}

/** What a part is drawn as: a node in the group `in` (a box with the part's label unless said), or a group. */
export interface Drawn extends Partial<Omit<Kit.NodeSpec, keyof Kit.PartSpec | "group" | "label">> {
  readonly holds?: boolean
  readonly in?: string | undefined
  /** The part it hangs from in a tree: a plain line to it, which belongs to this part and a rule names `lines/<id>`. */
  readonly under?: string | undefined
  readonly icon?: string | undefined
  readonly label?: string | undefined
  /** How it is painted, under the look's rules. */
  readonly style?: Look.Style | undefined
  /** A field that is kept and not drawn, and what to say of it. */
  readonly omits?: readonly [field: string, why: string] | undefined
  /** Why it is not drawn at all, where it cannot be. */
  readonly undrawn?: string | undefined
}
/** What a line is drawn as: solid from the element's `from` to its `to` with an arrow and its label, unless said. */
export type Line = Partial<Omit<Kit.EdgeSpec, keyof Kit.PartSpec | "part">>

/** An element, its part's key, and what its entry draws it as. */
interface Row<Own> {
  readonly id: string
  readonly key: string
  readonly element: Element
  readonly own: Own
}
type Words = readonly [one: string, many: string]

/** One collection's entry: its elements, the words for one and for many of them, and its rows by its key. */
export interface Entry<A> {
  readonly list: ReadonlyArray<A>
  readonly words?: Words | undefined
  readonly within?: boolean
  readonly names: () => ReadonlyArray<string>
  readonly parts?: (key: string) => ReadonlyArray<Row<Drawn | string | undefined>>
  readonly lines?: (key: string) => ReadonlyArray<Row<Line>>
}

const rows =
  <A extends Element, Own>(keying: Omit<Part.Keying, "key">, list: ReadonlyArray<A>, draw: (e: A) => Own) =>
  (key: string) =>
    Array.zipWith(Part.keysOf(list, { key, ...keying }), list, (id, element): Row<Own> => ({
      id: element.id ?? id,
      key: `${key}/${id}`,
      element,
      own: draw(element)
    }))
const entry = <A extends Element>(list: ReadonlyArray<A>, words: Words | undefined) => ({
  list,
  words,
  names: () => Array.map(list, (e) => e.label ?? e.id ?? "")
})

/**
 * A collection's parts. One drawn as an id is hidden in that part, its lines drawn to it. `list` is the whole collection,
 * as a part without an id is keyed by its place in it; the alt text counts and names `said`, unless all.
 */
export const parts = <A extends Element>(
  words: Words | undefined,
  list: ReadonlyArray<A> = [],
  draw: (e: A) => Drawn | string | undefined,
  said: ReadonlyArray<A> = list
): Entry<A> => ({ ...entry(said, words), parts: rows({ id: "id" }, list, draw) })

/** A collection's lines, counted in the alt text. */
export const lines = <A extends Element>(
  words: Words,
  list: ReadonlyArray<A> = [],
  draw: (e: A) => Line
): Entry<A> => ({
  ...entry(list, words),
  lines: rows({ ends: ["from", "to"] }, list, draw)
})

const box = (): Drawn => ({ holds: true })

/** Boxes round the parts that name them. */
export const groups = <A extends Element>(list?: ReadonlyArray<A>): Entry<A> => parts(undefined, list, box)

/** Parts the alt text says the rest is in ("in 2 groups"), when there are any: boxes, unless said. */
export const within = <A extends Element>(
  words: Words,
  list?: ReadonlyArray<A>,
  draw: (e: A) => Drawn | string | undefined = box
): Entry<A> => ({ ...parts(words, list, draw), within: true })

/** A graph type. */
export interface Table<M> {
  readonly name: string
  readonly kind: string | ((model: M) => string)
  /** What each collection draws. */
  readonly draws: (model: M) => { readonly [K in Exclude<Part.Collections<M>, "notes">]: Entry<Part.ElementOf<M, K>> }
  /** The parts the alt text names, unless those of the first entry. */
  readonly names?: (model: M) => ReadonlyArray<{ readonly id: string; readonly label?: string }>
  /** The alt text of a type that counts nothing by collection. */
  readonly describe?: (model: M) => string
  /** The model as look rules see it, with the fields its drawing derives. */
  readonly derive?: Diagram.Drawable<M>["derive"]
  /** Whether a note for a group is drawn inside it. */
  readonly notesInside?: boolean
  readonly shapes?: Kit.Spec["shapes"] | ((model: M) => Kit.Spec["shapes"])
  readonly markers?: Kit.Spec["markers"]
  /** The look's measures as the type sets them: a tree's tight rows. */
  readonly metrics?: (m: Look.Metrics, model: M) => Look.Metrics
  /** In the forms that put labels in notes, how wide words run, in px. */
  readonly narrow?: (model: M, attempt: Diagram.DrawAttempt) => number | undefined
  readonly arrange?: (model: M, p: Kit.Prepared) => Kit.Arranged
  /** What every form but the last needs, from its measured parts: the layered engine's least width, unless said. */
  readonly needs?: (model: M, p: Kit.Prepared) => Fit.Need
  readonly forms?: ReadonlyArray<Fit.Form<M>>
  readonly engines?: ReadonlyArray<Layout.Engine>
  /** Whether the drawing is handed on as a visual, its parts bound to their keys, in place of a scene. */
  readonly visual?: boolean
}

/** What the entries' parts come to: those that are drawn, what each id is drawn by, and what is said on the way. */
const knownOf = (entries: ReadonlyArray<readonly [collection: string, Entry<unknown>]>) => {
  const problems: Array<Problem.Problem> = []
  /** The key each id is drawn by: of a part inside one drawn closed, that one's. */
  const at = new Map<string | undefined, string>()
  const groups = new Map<string | undefined, string>()
  /** The parts inside one drawn closed, with its id. */
  const hidden = new Map<string | undefined, { readonly key: string; readonly box: string }>()
  const undrawn = new Set<string | undefined>()
  const drawn = ({ own, ...part }: Row<Drawn | string | undefined>): ReadonlyArray<Row<Drawn>> => {
    if (Predicate.isString(own)) hidden.set(part.id, { key: part.key, box: own })
    if (Predicate.isString(own)) return []
    if (own === undefined || own.undrawn !== undefined) {
      undrawn.add(part.id)
      return own?.undrawn === undefined ? [] : Kit.omit(problems, `/${part.key}`, own.undrawn)
    }
    if (!at.has(part.id)) at.set(part.id, part.key)
    if (own.holds === true) groups.set(part.id, part.key)
    return [{ ...part, own }]
  }
  const shown = Array.flatMap(entries, ([key, e]) => Array.flatMap(e.parts?.(key) ?? [], drawn))
  for (const [id, { box, key }] of hidden) {
    Kit.omit(problems, `/${key}`, `${id} is inside ${box}, drawn closed; it is not drawn`)
    at.set(id, at.get(box) ?? "")
  }
  return { shown, at, groups, hidden, undrawn, problems }
}
type Known = ReturnType<typeof knownOf>

/** The parts as nodes and boxes with their own paint, and a plain line to each from the part it hangs from. */
const partsOf = ({ at, groups, problems, shown }: Known) => {
  const nodes: Array<Kit.NodeSpec> = []
  const boxes: Array<Kit.GroupSpec> = []
  const edges: Array<Kit.EdgeSpec> = []
  const styles: Array<readonly [string, Look.Style]> = []
  for (const { element, id, key, own: { holds, in: inside = element.parent, omits, style, under, ...own } } of shown) {
    const part = { key, id, element, label: element.label ?? id, link: element.link, shape: "box", ...own }
    if (holds === true) boxes.push({ ...part, parent: groups.get(inside) })
    else nodes.push({ ...part, label: part.label ?? "", group: groups.get(inside) })
    if (style !== undefined) styles.push([key, style])
    if (omits !== undefined) Kit.omit(problems, `/${key}/${omits[0]}`, omits[1])
    const from = under === id ? undefined : at.get(under)
    const plain = { line: "solid", head: "none", tail: "none" } as const
    if (from !== undefined) edges.push({ ...plain, key: `lines/${id}`, part: key, id, element, from, to: key })
  }
  return { nodes, boxes, edges, styles }
}

/** The parts a line goes between: none, and said why, when one is not drawn or both are inside one drawn closed. */
const endsOf = ({ at, hidden, problems, undrawn }: Known, what: string, { element, key, own }: Row<Line>) => {
  const a = own.from ?? element.from
  const b = own.to ?? element.to
  const from = at.get(a)
  const to = at.get(b)
  if (!from || !to) {
    const end = from ? b : a
    return undrawn.has(end)
      ? Kit.omit(problems, `/${key}`, `${what} ends at ${end}, which is not drawn`)
      : Kit.omit(problems, `/${key}/${from ? "to" : "from"}`, `${what} names ${end}, which is no part`)
  }
  const closed = hidden.get(a) ?? hidden.get(b)
  if (from === to && closed !== undefined) return Kit.omit(problems, `/${key}`, `${what} is inside ${closed.box}`)
  return [{ from, to }]
}

/** How many ranks a line spans, 1 to 16: more (or fewer) is drawn at the nearest and said. */
const ranksOf = ({ problems }: Known, what: string, { element: { length }, key }: Row<Line>) => {
  const ranks = length === undefined ? undefined : Number.clamp(length, { minimum: 1, maximum: 16 })
  if (ranks !== length) {
    problems.push(Problem.make("unhonored", `/${key}/length`, `${what} spans ${ranks} ranks, not ${length}`))
  }
  return ranks
}

const lineOf = (known: Known, words: Words | undefined) => (row: Row<Line>): ReadonlyArray<Kit.EdgeSpec> => {
  const { element, id, key, own } = row
  const what = `the ${words?.[0] ?? "line"} ${id}`
  return Array.map(endsOf(known, what, row), (ends) => {
    const length = ranksOf(known, what, row)
    const base = { key, id, element, label: element.label, line: "solid", head: "arrow", tail: "none", length } as const
    return { ...base, ...own, ...ends }
  })
}

/** Each note as a node, in its part's group when notes stand `inside`, and a dotted line from it to its part. */
const notesOf = ({ at, groups }: Known, notes: Titled["notes"] = [], inside = false) => {
  const nodes: Array<Kit.NodeSpec> = []
  const edges: Array<Kit.EdgeSpec> = []
  for (const note of notes) {
    const key = `notes/${note.id}`
    const part = { key, id: note.id, element: note }
    const to = note.for === undefined ? undefined : at.get(note.for)
    nodes.push({ ...part, label: note.text, shape: "note", group: inside ? groups.get(note.for) : undefined })
    const lead = { key: `${key}#for`, part: key, from: key, line: "dotted", head: "none", tail: "none" } as const
    if (to) edges.push({ ...part, ...lead, to })
  }
  return { nodes, edges }
}

/** A model's spec for the kit, and its parts' own paint. */
const read = <M extends Titled>(t: Table<M>, model: M) => {
  const entries = Record.toEntries<string, Entry<unknown>>(t.draws(model))
  const known = knownOf(entries)
  const parts = partsOf(known)
  const lines = Array.flatMap(entries, ([key, e]) => Array.flatMap(e.lines?.(key) ?? [], lineOf(known, e.words)))
  const notes = notesOf(known, model.notes, t.notesInside)
  const leaves = (id: string) =>
    Array.some(
      entries,
      ([key, e]) =>
        Array.some([...(e.parts?.(key) ?? []), ...(e.lines?.(key) ?? [])], (r) => r.id === id || r.key === id)
    )
  const nodes = [...parts.nodes, ...notes.nodes]
  const edges = [...parts.edges, ...lines, ...notes.edges]
  return { spec: { nodes, edges, groups: parts.boxes, problems: known.problems, leaves }, styles: parts.styles }
}

/** The alt text from the entries: what each counts, what they are in, and the first parts' names. */
const saidOf = <M extends Titled>(t: Table<M>, model: M): string => {
  const entries = Record.values<string, Entry<unknown>>(t.draws(model))
  const counted = (inside: boolean) =>
    Array.flatMap(
      entries,
      ({ list, within = false, words }): Array<Count> =>
        words === undefined || within !== inside ? [] : [[list.length, ...words]]
    )
  const [within] = counted(true)
  return says({
    title: model.title,
    kind: Predicate.isString(t.kind) ? t.kind : t.kind(model),
    counts: counted(false),
    within: within?.[0] === 0 ? undefined : within,
    items: t.names === undefined ? entries[0]?.names() ?? [] : namesOf(t.names(model))
  })
}

/** What a form's `needs` measured, and what it measured it from: a drawing handed on in another look measures anew. */
class Measured {
  readonly from: ReadonlyArray<unknown>
  readonly p: Kit.Prepared
  constructor(from: ReadonlyArray<unknown>, p: Kit.Prepared) {
    this.from = from
    this.p = p
  }
}

/** A graph type's Schema-free members, from its table, or from another type's with its own changes to it. */
export const graph = <M extends Titled>(base: Table<M>, own: Partial<Table<M>> = {}): Diagram.Drawable<M> => {
  const t = { ...base, ...own }
  const { arrange, describe = (model) => saidOf(t, model), engines = Kit.engines, markers, metrics, name, narrow } = t
  /** Asked for by each form that says what it needs, and by the drawing and its styles. */
  const specOf = memoize((model: M) => read(t, model))
  const prepared = (model: M, attempt: Diagram.DrawAttempt): Kit.Prepared => {
    const said = { type: name, title: model.title }
    const words = attempt.settings.edgeLabels === "notes" ? narrow?.(model, attempt) : undefined
    const shapes = Predicate.isFunction(t.shapes) ? t.shapes(model) : t.shapes
    const { look } = attempt
    const set = metrics === undefined
      ? attempt
      : { ...attempt, look: { ...look, metrics: metrics(look.metrics, model) } }
    return Kit.prepare({ ...specOf(model).spec, ...said, shapes, markers, narrow: words }, set)
  }
  const factsOf = (
    model: M,
    a: Diagram.DrawAttempt
  ): ReadonlyArray<unknown> => [t, model, a.engines, a.look, a.measure, a.previous, a.settings, a.style, a.width]
  // What a form needs from its measured parts before layout, so one that cannot fit is not laid out.
  const layered = arrange === undefined && engines[0] === Layout.layered
  const least = t.needs ?? (layered ? (_: M, p: Kit.Prepared) => Kit.needs(p) : undefined)
  const needs = least && ((model: M, attempt: Diagram.DrawAttempt): Fit.Need => {
    const p = prepared(model, attempt)
    return { ...least(model, p), prepared: new Measured(factsOf(model, attempt), p) }
  })
  const forms: ReadonlyArray<Fit.Form<M>> = t.forms ?? Kit.forms
  return {
    name,
    describe,
    drawing: (model, attempt) => {
      const facts = factsOf(model, attempt)
      const { prepared: kept } = attempt
      const p = kept instanceof Measured && Array.every(kept.from, (f, i) => f === facts[i])
        ? kept.p
        : prepared(model, attempt)
      const scene = Kit.drawPrepared(p, arrange && ((p) => arrange(model, p)))
      return t.visual === true ? pictured(scene, attempt, Kit.DRAWS) : scene
    },
    forms: needs === undefined ? forms : Array.map(forms, (f, i) => (i < forms.length - 1 ? { ...f, needs } : f)),
    engines,
    draws: Kit.DRAWS,
    derive: t.derive,
    styles: (model) => specOf(model).styles
  }
}
