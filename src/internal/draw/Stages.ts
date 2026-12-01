/**
 * A figure's five stages, each a value the next reads: the model's parts, what the rules set on each, the layout, the
 * look, and the paint. A type that draws in one pass, as every type but the four charts, the pie, the xy chart, the
 * radar and the quadrant chart, does, has its `draw` as its look, and its layout is its placement without paint
 * (`Type.place`), as the flowchart's, where it gives one and its stages are asked for; one that gives `stages` is
 * laid out, then drawn piece by piece. A figure with forms runs them in the form its call or its room takes, with
 * that form's look merged over its own. Its anchors are its layout's, run to there and no further.
 *
 * @since 0.1.0
 */
import { Array as Arr, Option, type Schema } from "effect"
import type * as Type from "../../draw/Type.ts"
import * as Look from "../../model/Look.ts"
import { bounds, type Box, middle, type Picture, type Point } from "../../model/Mark.ts"
import * as Part from "../../model/Part.ts"
import * as Paint from "../../picture/Paint.ts"
import { type Held, resolve, type Resolved, toPredicate } from "../model/Picks.ts"
import * as Forming from "./Forming.ts"
import * as Host from "./Host.ts"
import * as Pieces from "./Pieces.ts"

/**
 * What the stages run: a look, its type, its model's Schema where it has one, and pieces of its own.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Of<M, P extends Type.Places> = Look.Look &
  Readonly<{ type: Type.Type<M, P>; Model?: Schema.Codec<M, unknown, never, never> | undefined; pieces?: Partial<Type.Pieces<P>> | undefined }>

/**
 * Each stage's value: the model's instances (`parts`), what the rules set on each (`rules`), the type's placement,
 * none for a type that draws in one pass (`layout`), the picture before the paint (`look`), and after it (`paint`).
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Staged = Readonly<{
  parts: ReadonlyArray<Part.Instance>
  rules: Resolved
  layout: Type.Placement | undefined
  look: Picture
  paint: Picture
}>

/** The look's selections, each held as what it picks. */
const heldOf = (selections: Look.Look["selections"]): Held =>
  Object.fromEntries(Object.entries(selections ?? {}).map(([name, selection]) => [name, toPredicate(selection.select)]))

/** Each part's instances in the order its sort gives, in the places that part's instances held among the rest. */
const sorted = (parts: ReadonlyArray<Part.Instance>, sort: Look.Look["sort"]): ReadonlyArray<Part.Instance> => {
  let out = parts
  for (const [name, by] of Object.entries(sort ?? {})) {
    if (by === undefined) continue
    const ordered = Arr.sort(out.filter((instance) => instance.part === name), Part.order(by))
    let next = 0
    out = out.map((instance) => {
      if (instance.part !== name) return instance
      next += 1
      return ordered[next - 1] ?? instance
    })
  }
  return out
}

/** Each instance drawn by its part's piece at its place, the figure's own pieces in place of the type's. */
const piecesAt = <M, P extends Type.Places>(figure: Of<M, P>, model: M, placement: Type.Placement, parts: ReadonlyArray<Part.Instance>, rules: Resolved): Picture =>
  Pieces.draw(figure.type, model, placement, parts, rules.layout, { ...figure.type.stages?.pieces, ...figure.pieces })

/**
 * A one-pass type's layout, its placement without paint where it gives one: the placement's size, each instance's
 * place the box of the first mark of its path, none where no mark draws it, and each mark's middle by its id, the
 * anchors a note can name.
 */
const placementOf = (placed: Picture, parts: ReadonlyArray<Part.Instance>): Type.Placement => {
  const boxes = new Map<string, Box>()
  for (const mark of placed.marks) if (!boxes.has(mark.of.join("/"))) boxes.set(mark.of.join("/"), bounds(mark))
  const anchors: Record<string, Point> = {}
  for (const mark of placed.marks) anchors[mark.id] ??= middle(mark)
  return { width: placed.width, height: placed.height, places: parts.map((instance) => boxes.get(instance.of.join("/"))), anchors }
}

/**
 * The figure's first three stages over the model in the drawing given, each run once: its parts, its rules and its
 * layout, a one-pass type's where `placed` asks for it, with the options the type's draw reads.
 */
const laidOut = <M, P extends Type.Places>(figure: Of<M, P>, model: M, drawing: Type.Drawing, placed: boolean) => {
  const stages = figure.type.stages
  const options = Forming.laid(drawing, figure.layout)
  const parts = sorted(stages !== undefined ? stages.instances(model) : figure.Model === undefined ? [] : Part.instances(figure.Model, model), figure.sort)
  const rules = resolve(figure.rules ?? [], parts, heldOf(figure.selections))
  const place = placed ? figure.type.place : undefined
  const layout = stages !== undefined
    ? stages.layout(model, { instances: parts, layout: rules.layout, options: figure.layout ?? {}, guides: figure.guides ?? {}, draw: options })
    : place === undefined ? undefined : placementOf(place(model, options), parts)
  return { parts, rules, layout, options }
}

/**
 * Each mark in the layer of the part it draws, where the parts' Schema names layers: the instance in a layer whose
 * path is the longest that starts the mark's. The picture as it was where no instance is in one.
 */
const layered = (picture: Picture, parts: ReadonlyArray<Part.Instance>): Picture => {
  const owners = parts.filter((instance) => instance.layer !== undefined)
  if (owners.length === 0) return picture
  const ownerOf = Part.find(owners)
  return {
    ...picture,
    marks: picture.marks.map((mark) => {
      const layer = ownerOf(mark.of)?.layer
      return layer === undefined ? mark : { ...mark, layer }
    })
  }
}

/** The figure's five stages over the model in the drawing given, each run once. */
const once = <M, P extends Type.Places>(figure: Of<M, P>, model: M, drawing: Type.Drawing, placed: boolean): Staged => {
  const { parts, rules, layout, options } = laidOut(figure, model, drawing, placed)
  const drawn = figure.type.stages === undefined || layout === undefined ? figure.type.draw(model, options) : piecesAt(figure, model, layout, parts, rules)
  const look = layered(drawn, parts)
  return { parts, rules, layout, look, paint: (figure.rules ?? []).length === 0 ? look : Paint.apply(look, rules) }
}

/**
 * The forms a figure is drawn in, the first list it finds: its look's, else those its drawing's options give, a
 * host's, else its type's own. None where none gives any.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const formsOf = <M, P extends Type.Places>(
  figure: Of<M, P>,
  model: M,
  drawing: Readonly<{ forms?: ReadonlyArray<Forming.Form> | undefined }>
): ReadonlyArray<Forming.Form> | undefined => figure.forms ?? drawing.forms ?? figure.type.forms?.(model)

/**
 * The figure's five stages over the model, in turn: its parts, as its type's stages give them or as its Schema says
 * them, each part's sorted by the look's sort; its rules, with its selections held; its type's layout, which reads the
 * look's layout options and guides, or a one-pass type's placement without paint where `placed` asks for it; its
 * look, the type's pieces at their places or the type's own drawing, with the look's layout options among the draw's
 * and the host's choices over them; and its paint, the rules' paint on each part's marks. A figure with forms
 * (`formsOf`) is run in the one the call names, else the one the room takes, with that form's look merged over its
 * own by `Look.Reducer`, its guides among it, and its name told to the type's draw, so the type doesn't choose
 * again, and the look and the paint are named as in it; where none holds, it's run as written. A figure drawn as a
 * type, by `Figure.toType`, passes its draw's whole `Drawing` as the at, so the host's choices it was given reach
 * its type.
 *
 * @stability unstable
 * @category destructors
 * @since 0.1.0
 */
export const run = <M, P extends Type.Places>(figure: Of<M, P>, model: M, at: Type.At = {}, host: Host.Host = {}, placed = false): Staged => {
  const options = Host.drawing(at, host)
  const forms = formsOf(figure, model, options)
  if (forms === undefined) return once(figure, model, options, placed)
  const staged = new Map<Forming.Form, Staged>()
  const inForm = (form: Forming.Form): Staged => {
    const known = staged.get(form)
    if (known !== undefined) return known
    const ran = once({ ...figure, ...Look.combine(figure, form.set) }, model, { ...options, forms, form: form.name }, placed)
    const out = { ...ran, look: Forming.stamped(form, ran.look), paint: Forming.stamped(form, ran.paint) }
    staged.set(form, out)
    return out
  }
  return Option.match(Forming.taken(forms, options, (form) => inForm(form).paint), { onNone: () => once(figure, model, { ...options, forms: [] }, placed), onSome: ({ form }) => inForm(form) })
}

/**
 * The anchors of the figure's layout over the model, each a point a note can name by its name: the stages run to
 * the layout and no further, so no piece is drawn and nothing painted. A figure with forms is laid out in the one
 * the call names, else the one the room takes by its layout's size. None where its type gives no layout, as a type
 * that draws in one pass and gives no placement.
 *
 * @stability unstable
 * @category destructors
 * @since 0.1.0
 */
export const anchors = <M, P extends Type.Places>(figure: Of<M, P>, model: M, at: Type.At = {}, host: Host.Host = {}): Readonly<Record<string, Point>> => {
  const options = Host.drawing(at, host)
  const forms = formsOf(figure, model, options)
  const layoutIn = (look: Of<M, P>, drawing: Type.Drawing) => laidOut(look, model, drawing, true).layout
  if (forms === undefined) return layoutIn(figure, options)?.anchors ?? {}
  const laid = new Map<Forming.Form, Type.Placement | undefined>()
  const inForm = (form: Forming.Form): Type.Placement | undefined => {
    if (!laid.has(form)) laid.set(form, layoutIn({ ...figure, ...Look.combine(figure, form.set) }, { ...options, forms, form: form.name }))
    return laid.get(form)
  }
  const sized = (form: Forming.Form): Picture => ({ width: inForm(form)?.width ?? 0, height: inForm(form)?.height ?? 0, marks: [] })
  const taken = Option.map(Forming.taken(forms, options, sized), ({ form }) => inForm(form))
  return Option.getOrElse(taken, () => layoutIn(figure, { ...options, forms: [] }))?.anchors ?? {}
}

/**
 * Types made of figures, each kept while its figure is: one cache per host, so the same figure gives the same type,
 * which a board keeps its drawings by.
 */
export type Kept = WeakMap<object, Type.Any>

// NOTE: the other way was `Type.make`'s draw over the stages, as before forms. Then a host's forms would be chosen
// there, before the stages could take the look's first. To take it, wrap the type in `Type.make` and pass the stages
// a drawing with no `forms`.
/**
 * The figure as a type that draws as the figure, kept in `types`: its type's name, title, check, words, count and
 * steps, and a draw through the figure's stages with the host's choices. Its stages are the figure's, and so are its
 * forms, which the stages take from the look, the host and the type in turn, so it gives none of either of its own.
 */
export const typeIn = <M, P extends Type.Places>(types: Kept, figure: Of<M, P>, host: Host.Host = {}): Type.Type<M> => {
  const known: Type.Type<M> | undefined = types.get(figure)
  if (known !== undefined) return known
  const { stages: _stages, forms: _forms, place: _place, ...type } = figure.type
  const made: Type.Type<M> = { ...type, draw: (model, drawing) => run(figure, model, drawing, host).paint }
  types.set(figure, made)
  return made
}
