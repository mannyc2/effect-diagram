/**
 * Forms by room, with no Schema, so a board that draws a type's forms loads none: when a form holds, which one the
 * room takes, and the widths each holds in or none does. A form is a name, the rooms it holds in and the look it
 * sets; a type's own may also say that a reader reads it, as the flowchart's rail, and how a drawing in it fits a
 * room, where its size alone doesn't say. `Form` gives these by its own names, beside the Schemas a look decodes by.
 * A type's draw is drawn in its forms by `drawIn`, a figure's stages take a form by `taken`, and the host's forms
 * are `Current`, here so a page
 * that renders text reads them with no Schema.
 *
 * @since 0.1.0
 */
import { Context, Option } from "effect"
import type * as Type from "../../draw/Type.ts"
import type * as Look from "../../model/Look.ts"
import type { Picture } from "../../model/Mark.ts"

/**
 * When a form holds: in a room at least `from` wide, under `below` wide, and with a height under `shorter`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type When = Readonly<{ from?: number | undefined; below?: number | undefined; shorter?: number | undefined }>

/**
 * The room a form's fit is tested in: its width, and its height where the room has one.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Room = Readonly<{ width: number; height?: number | undefined }>

/**
 * A form: its name, the rooms it holds in, and the look it sets over the figure's. Only a type writes the last two:
 * `reader`, a form a reader reads, such as the flowchart's rail, and `fits`, whether a drawing in it fits a room,
 * where its size alone doesn't say, given how another form that holds there draws, by its name, as a flow written
 * down keeps down where across is no shorter.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Form = Readonly<{
  name: string
  when?: When | undefined
  set: Look.Set
  reader?: true | undefined
  fits?: ((picture: Picture, room: Room, other: (name: string) => Picture | undefined) => boolean) | undefined
}>

/**
 * The form a room takes, and the figure drawn in it.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Chosen<F extends Form = Form> = Readonly<{ form: F; picture: Picture }>

/**
 * The widths one form is the first to hold in: from `from`, and under `below`, which is Infinity for every width
 * from there on.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Band = Readonly<{ form: string; from: number; below: number }>

const roomOf = (room: Type.Room): Room => (typeof room === "number" ? { width: room } : room)

/**
 * The forms a host gives every figure of a type it draws, by the type's name: none by default. `Form.Current`.
 *
 * @stability unstable
 * @category services
 * @since 0.1.0
 */
export const Current = /* @__PURE__ */ Context.Reference<Readonly<Record<string, ReadonlyArray<Form>>>>("effect-diagram/draw/Forms", { defaultValue: () => ({}) })

/**
 * Whether a form holds in the room. A room left out holds a form with `from` and none with `below` or `shorter`, as a
 * room as wide as can be with no height would.
 *
 * @stability unstable
 * @category predicates
 * @since 0.1.0
 */
export const holds = (when: When | undefined, room: Type.Room | undefined): boolean => {
  if (when === undefined) return true
  if (room === undefined) return when.below === undefined && when.shorter === undefined
  const { width, height } = roomOf(room)
  const short = when.shorter === undefined || (height !== undefined && height < when.shorter)
  return (when.from === undefined || width >= when.from) && (when.below === undefined || width < when.below) && short
}

/** Whether a picture fits the room by its size: no wider, and no taller where the room has a height. */
const within = (picture: Picture, room: Room): boolean => picture.width <= room.width && (room.height === undefined || picture.height <= room.height)

/**
 * A form a type takes in any room the forms before it don't fit across, as a stack drawn to its room, however wide
 * that comes out: it fits every room with no height, and none for its height, so a room with a height takes a form
 * before it that fits both ways, or else the first that fits across.
 */
// NOTE: the other way was a fallback that fits a room with a height where it's within it both ways. Then a state
// diagram 219 by 871 in a frame of 1280 by 720 would take its stack, its cards 1280 across, where it fits across as
// drawn, and 41 of the four stacks' stills move in rooms with a height, none in the holds. To take it, return
// `room.height === undefined || within(picture, room)`.
export const fallback = (form: Omit<Form, "fits">): Form => ({ ...form, fits: (_, room) => room.height === undefined })

/**
 * The form the room takes, drawn: of the forms that hold, the first whose drawing fits the room both ways where it
 * has a height, else the first that fits it across, else the narrowest. A form fits by its own test where it has one
 * (`fits`), which may ask how another form that holds draws, and by its size otherwise. None where no form holds,
 * never the first quietly. A room left out takes the first that holds, as every form fits it. Each form is drawn once
 * at most, and only as the steps need it.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const choose = <F extends Form>(forms: ReadonlyArray<F>, room: Type.Room | undefined, draw: (form: F) => Picture): Option.Option<Chosen<F>> => {
  const held = forms.filter((form) => holds(form.when, room))
  const drawn = new Map<F, Picture>()
  const drawOf = (form: F): Picture => {
    const known = drawn.get(form)
    if (known !== undefined) return known
    const picture = draw(form)
    drawn.set(form, picture)
    return picture
  }
  const chosen = (form: F | undefined): Option.Option<Chosen<F>> => (form === undefined ? Option.none() : Option.some({ form, picture: drawOf(form) }))
  if (room === undefined || held.length === 0) return chosen(held[0])
  const other = (name: string): Picture | undefined => {
    const form = held.find((each) => each.name === name)
    return form === undefined ? undefined : drawOf(form)
  }
  const fits = (form: F, at: Room): boolean => (form.fits === undefined ? within(drawOf(form), at) : form.fits(drawOf(form), at, other))
  const { width, height } = roomOf(room)
  const both = height === undefined ? undefined : held.find((form) => fits(form, { width, height }))
  const across = both ?? held.find((form) => fits(form, { width }))
  if (across !== undefined) return chosen(across)
  let narrowest = held[0]
  for (const form of held) if (narrowest === undefined || drawOf(form).width < drawOf(narrowest).width) narrowest = form
  return chosen(narrowest)
}

/** The room a call gives, with its height where it gives one, and none where it gives no room. */
const roomAt = (at: Type.At): Type.Room | undefined => (at.room === undefined ? undefined : at.height === undefined ? at.room : { width: at.room, height: at.height })

/**
 * The drawing's options with a look's layout options over its own, each the look says, and the look's words' size
 * where the call gives none: what a type's draw reads of a look, and of a form's.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const laid = (drawing: Type.Drawing, layout: Look.Layout | undefined): Type.Drawing => {
  if (layout === undefined) return drawing
  const size = layout["size"]
  const said = Object.fromEntries(Object.entries(layout).filter(([, value]) => value !== undefined))
  return { ...drawing, layout: { ...drawing.layout, ...said }, ...(drawing.size === undefined && typeof size === "number" ? { size } : {}) }
}

/**
 * The picture named as drawn in the form: its name, and `reader` where a reader reads it.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const stamped = (form: Form, picture: Picture): Picture => {
  const isR = form.reader === true
  return picture.form?.name === form.name && (picture.form.reader === true) === isR
    ? picture
    : { ...picture, form: isR ? { name: form.name, reader: true } : { name: form.name } }
}

/**
 * The form a drawing takes, drawn by `draw`: the one the call names (`at.form`), else the one its room takes
 * (`choose`). None where no form has the name the call gives, or none holds: then the drawing is as written.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const taken = <F extends Form>(forms: ReadonlyArray<F>, at: Type.At, draw: (form: F) => Picture): Option.Option<Chosen<F>> => {
  if (at.form === undefined) return choose(forms, roomAt(at), draw)
  const named = forms.find((form) => form.name === at.form)
  return named === undefined ? Option.none() : Option.some({ form: named, picture: draw(named) })
}

/**
 * A type's drawing in the form it takes (`taken`), its draw told the form's name and given its layout options, and
 * the picture named as in it; as written where it takes none.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const drawIn = (forms: ReadonlyArray<Form>, at: Type.Drawing, draw: (drawing: Type.Drawing) => Picture): Picture =>
  Option.match(taken(forms, at, (form) => stamped(form, draw({ ...laid(at, form.set.layout), forms, form: form.name }))), {
    onNone: () => draw(at),
    onSome: ({ picture }) => picture
  })

/** The widths from 0 up cut where any form starts or stops holding, each span with the first form that holds in it. */
const spans = (forms: ReadonlyArray<Form>): ReadonlyArray<Readonly<{ form: Form | undefined; from: number; below: number }>> => {
  const cuts = [...new Set([0, ...forms.flatMap((form) => [form.when?.from ?? 0, form.when?.below ?? 0])])].sort((a, b) => a - b)
  const out: Array<Readonly<{ form: Form | undefined; from: number; below: number }>> = []
  cuts.forEach((from, at) => {
    const below = cuts[at + 1] ?? Infinity
    const form = forms.find((each) => holds(each.when, from))
    const last = out.at(-1)
    if (last !== undefined && last.form === form) out[out.length - 1] = { ...last, below }
    else out.push({ form, from, below })
  })
  return out
}

/**
 * The widths each form is the first to hold in, in a room with no height, widest last: where a still or a board in
 * such a room may draw it, if it fits.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const bands = (forms: ReadonlyArray<Form>): ReadonlyArray<Band> =>
  spans(forms).flatMap(({ form, from, below }) => (form === undefined ? [] : [{ form: form.name, from, below }]))

/**
 * The widths no form holds in, in a room with no height, each from its first width to the one it stops under, which
 * is Infinity for every width from there on: where the figure is drawn as written, with no form.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const gaps = (forms: ReadonlyArray<Form>): ReadonlyArray<readonly [from: number, below: number]> =>
  spans(forms).flatMap(({ form, from, below }): ReadonlyArray<readonly [from: number, below: number]> => (form === undefined ? [[from, below]] : []))
