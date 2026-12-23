/**
 * A graph type from a table: what each collection of its model draws, as nodes and groups (`parts`) or as lines
 * (`lines`). The builder keys every part, finds each line's ends and each part's group, says what is left out, joins
 * notes to what they are for, and writes the alt text; the graph kit draws the spec.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import { type Count, namesOf, pictured, says } from "@effect-diagram/core/kit/Draw"
import * as Kit from "@effect-diagram/core/kit/Graph"
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import { memoize } from "effect/Function"
import * as Number from "effect/Number"
import * as Predicate from "effect/Predicate"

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
  readonly description?: string
  readonly notes?: ReadonlyArray<{ readonly id: string; readonly text: string; readonly for?: string }>
}

/** What a part is drawn as: a node in the group `in` (a box with the part's label unless said), or a group. */
export interface Drawn extends Partial<Omit<Kit.NodeSpec, keyof Kit.PartSpec | "group" | "label">> {
  readonly holds?: boolean
  readonly in?: string | undefined
  readonly icon?: string | undefined
  readonly label?: string | undefined
  /** How it is painted, under the look's rules. */
  readonly style?: Look.Style | undefined
}
/** What a line is drawn as: solid from the element's `from` to its `to` with an arrow and its label, unless said. */
export type Line = Partial<Omit<Kit.EdgeSpec, keyof Kit.PartSpec | "part">>

/** An element, its part's key, and what its row draws it as. */
interface Row<Own> {
  readonly id: string
  readonly key: string
  readonly element: Element
  readonly own: Own
}

const rows = <A extends Element, Own>(keying: Part.Keying, list: ReadonlyArray<A> = [], draw: (e: A) => Own) =>
  Array.zipWith(Part.keysOf(list, keying), list, (id, element): Row<Own> => ({
    id: element.id ?? id,
    key: `${keying.key}/${id}`,
    element,
    own: draw(element)
  }))

/** A collection's parts. One drawn as an id is hidden in that part, and its lines are drawn to it. */
export const parts = <A extends Element>(
  key: string,
  list: ReadonlyArray<A> | undefined,
  draw: (e: A) => Drawn | string | undefined
) => rows({ key, id: "id" }, list, draw)

/** A collection's lines, `one` the word for one. */
export const lines = <A extends Element>(
  key: string,
  one: string,
  list: ReadonlyArray<A> | undefined,
  draw: (e: A) => Line
) => Array.map(rows({ key, ends: ["from", "to"] }, list, draw), (row) => ({ ...row, what: `the ${one} ${row.id}` }))

/** A graph type. */
export interface Table<M> {
  readonly name: string
  readonly kind: string | ((model: M) => string)
  /** What the alt text counts, what those are in, and the parts it names. */
  readonly counts: (model: M) => ReadonlyArray<Count>
  readonly within?: (model: M) => Count
  readonly names: (model: M) => ReadonlyArray<{ readonly id: string; readonly label?: string }>
  readonly parts: (model: M) => ReturnType<typeof parts>
  readonly lines: (model: M) => ReturnType<typeof lines>
  /** Whether a note for a group is drawn inside it. */
  readonly notesInside?: boolean
  readonly shapes?: Kit.Spec["shapes"]
  readonly markers?: Kit.Spec["markers"]
  /** In the forms that put labels in notes, how wide words run, in px. */
  readonly narrow?: (model: M, attempt: Diagram.DrawAttempt) => number | undefined
  readonly arrange?: (model: M, p: Kit.Prepared) => Kit.Arranged
  readonly forms?: ReadonlyArray<Fit.Form<M>>
  readonly engines?: ReadonlyArray<Layout.Engine>
  /** Whether the drawing is handed on as a visual, its parts bound to their keys, in place of a scene. */
  readonly visual?: boolean
}

/** A model's spec for the kit, and its parts' own paint. */
const read = <M extends Titled>(t: Table<M>, model: M) => {
  const problems: Array<Problem.Problem> = []
  const at = new Map<string | undefined, string>()
  const groups = new Map<string | undefined, string>()
  const hidden = new Map<string | undefined, { readonly key: string; readonly box: string }>()
  const shown = Array.flatMap(t.parts(model), ({ own, ...part }) => {
    if (Predicate.isString(own)) hidden.set(part.id, { key: part.key, box: own })
    if (own === undefined || Predicate.isString(own)) return []
    if (!at.has(part.id)) at.set(part.id, part.key)
    if (own.holds === true) groups.set(part.id, part.key)
    return [{ ...part, own }]
  })
  for (const [id, { box, key }] of hidden) {
    Kit.omit(problems, `/${key}`, `${id} is inside ${box}, drawn closed; it is not drawn`)
    at.set(id, at.get(box) ?? "")
  }
  const nodes: Array<Kit.NodeSpec> = []
  const boxes: Array<Kit.GroupSpec> = []
  const styles: Array<readonly [string, Look.Style]> = []
  for (const { element, id, key, own: { holds, in: inside = element.parent, style, ...own } } of shown) {
    const part = { key, id, element, label: element.label ?? id, link: element.link, shape: "box", ...own }
    if (holds === true) boxes.push({ ...part, parent: groups.get(inside) })
    else nodes.push({ ...part, label: part.label ?? "", group: groups.get(inside) })
    if (style !== undefined) styles.push([key, style])
  }
  const edges = Array.flatMap(t.lines(model), ({ element: e, id, key, own, what }): Array<Kit.EdgeSpec> => {
    const a = own.from ?? e.from
    const b = own.to ?? e.to
    const from = at.get(a)
    const to = at.get(b)
    if (!from || !to) return Kit.omit(problems, `/${key}/${from ? "to" : "from"}`, `${what} names no part`)
    const closed = hidden.get(a) ?? hidden.get(b)
    if (from === to && closed !== undefined) return Kit.omit(problems, `/${key}`, `${what} is inside ${closed.box}`)
    // A line spans 1 to 16 ranks; more (or fewer) is drawn at the nearest and said.
    const length = e.length === undefined ? undefined : Number.clamp(e.length, { minimum: 1, maximum: 16 })
    if (length !== e.length) {
      problems.push(Problem.make("unhonored", `/${key}/length`, `${what} spans ${length} ranks, not ${e.length}`))
    }
    const base = { key, id, element: e, label: e.label, line: "solid", head: "arrow", tail: "none", length } as const
    return [{ ...base, ...own, from, to }]
  })
  for (const note of model.notes ?? []) {
    const key = `notes/${note.id}`
    const part = { key, id: note.id, element: note }
    const to = note.for === undefined ? undefined : at.get(note.for)
    nodes.push({ ...part, label: note.text, shape: "note", group: t.notesInside ? groups.get(note.for) : undefined })
    if (to) {
      edges.push({ ...part, key: `${key}#for`, part: key, from: key, to, line: "dotted", head: "none", tail: "none" })
    }
  }
  return { spec: { nodes, edges, groups: boxes, problems }, styles }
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
  const describe = (model: M): string => {
    const within = t.within?.(model)
    return says({
      title: model.title,
      kind: Predicate.isString(t.kind) ? t.kind : t.kind(model),
      counts: t.counts(model),
      within: within?.[0] === 0 ? undefined : within,
      items: namesOf(t.names(model))
    })
  }
  const { arrange, engines = Kit.engines, markers, name, narrow, shapes } = t
  /** Asked for by each form that says what it needs, and by the drawing and its styles. */
  const specOf = memoize((model: M) => read(t, model))
  const specIn = (model: M, attempt: Diagram.DrawAttempt): Kit.Spec => {
    const said = { type: name, title: model.title, description: model.description ?? describe(model) }
    const words = attempt.settings.edgeLabels === "notes" ? narrow?.(model, attempt) : undefined
    return { ...specOf(model).spec, ...said, shapes, markers, narrow: words }
  }
  const factsOf = (
    model: M,
    a: Diagram.DrawAttempt
  ): ReadonlyArray<unknown> => [t, model, a.engines, a.look, a.measure, a.previous, a.settings, a.style, a.width]
  /**
   * What a form needs from its measured parts before layout, so one that cannot fit is not laid out: the least width of
   * the layered engine, so only where that engine lays the type out.
   */
  const needs = (model: M, attempt: Diagram.DrawAttempt): Fit.Need => {
    const p = Kit.prepare(specIn(model, attempt), attempt)
    return { ...Kit.needs(p), prepared: new Measured(factsOf(model, attempt), p) }
  }
  const forms: ReadonlyArray<Fit.Form<M>> = t.forms ?? Kit.forms
  return {
    name,
    describe,
    drawing: (model, attempt) => {
      const { prepared } = attempt
      const facts = factsOf(model, attempt)
      const kept = prepared instanceof Measured && Array.every(prepared.from, (f, i) => f === facts[i])
      const p = kept ? prepared.p : Kit.prepare(specIn(model, attempt), attempt)
      const scene = Kit.drawPrepared(p, arrange && ((p) => arrange(model, p)))
      return t.visual === true ? pictured(scene, attempt, Kit.DRAWS) : scene
    },
    forms: arrange === undefined && engines[0] === Layout.layered
      ? Array.map(forms, (f, i) => (i < forms.length - 1 ? { ...f, needs } : f))
      : forms,
    engines,
    draws: Kit.DRAWS,
    styles: (model) => specOf(model).styles
  }
}
