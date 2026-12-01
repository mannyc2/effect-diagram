/**
 * A kind of diagram, such as a flowchart, a pie or a sequence: four pure functions over its model. None of
 * them is a syntax. A model is checked, drawn as a picture of marks, and said in words; how it's written, in
 * TypeScript, JSON, YAML, TOML or Mermaid, is a reader's business, and no type knows its readers. A model its type's
 * check finds no error in is `Checked`, Effect's brand on it, which `check` gives and `trusted` takes on trust.
 *
 * @since 0.1.0
 */
import { Function, Predicate, Result, type Schema } from "effect"
import type { Of, Picture } from "../model/Mark.ts"
import type { NoPlaces, Places, Stages } from "../internal/draw/Staging.ts"
import type { MarkSizes, Near } from "../internal/draw/Arrange.ts"
import * as Forming from "../internal/draw/Forming.ts"
import type { Host } from "../internal/draw/Host.ts"
import type * as Look from "../model/Look.ts"
import * as Pictures from "../picture/Picture.ts"
import * as Checked from "../internal/model/Checked.ts"
import type { InvalidDiagram, Problem } from "../model/Problem.ts"
import { errors } from "../model/Problem.ts"

export type { Checked } from "../internal/model/Checked.ts"

export { trusted } from "../internal/model/Checked.ts"

/**
 * The room a drawing has: a width, or a width and a height, such as a slide's or a video frame's.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Room = number | Readonly<{ width: number; height: number }>

/**
 * Where one drawing is drawn, as its call says: the room it has, the words' size, a picture drawn before, the sizes
 * a page measured its cards at, the form it's drawn in, and what a reader did that a reader's form shows. A host's
 * choices for every drawing, such as the font, the icons and the formulas, and how each type is placed, are the
 * drawer's (`Drawer`), not the call's.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type At = Readonly<{
  /**
   * The room the drawing has across, in pixels. A type that can draw narrower does, and a type with forms takes the
   * first that holds and fits it (`Form.choose`), as the flowchart takes its rail below 600.
   */
  room?: number | undefined
  /**
   * The room the drawing has down, in pixels, with `room` across: a type with forms takes the first that fits both,
   * where one does, as the flowchart keeps a drawing that fits over its rail.
   */
  height?: number | undefined
  /** The words' size, in pixels. Each type has its own default. */
  size?: number | undefined
  /**
   * The picture the model was drawn as before, such as before an edit, as `Flowchart.near` reads it. A flowchart
   * keeps, of the orders of its flow with the fewest crossings, the one nearest it, so the edit moves what it must.
   * Other types take no notice.
   */
  near?: Near | undefined
  /**
   * The least room each card takes, by its mark's id, such as the height a page's own card in a node's box was
   * measured at, at the width the box was drawn. A card is drawn at the larger of that and the room its words take.
   * A type with no cards takes no notice.
   */
  sizes?: MarkSizes | undefined
  /**
   * The form to draw in, by its name, in place of the one the room takes, as the board keeps the one its reader is
   * on. The type's draw is told it in every case, and draws as written where none of its forms has the name.
   */
  form?: string | undefined
  /**
   * The way a reader took at each fork of a reader's form, such as the flowchart's rail, by the fork's key, as the
   * board keeps them. Left out, each fork draws every way, one under another, as a still has no reader to pick one.
   */
  ways?: Readonly<Record<string, string>> | undefined
  /** The mark a reader pinned, by its id: a fork no way was picked at shows the way it's on. */
  pinned?: string | undefined
  /** The step being read, counted from 0: a fork no way was picked at, and no pin holds, shows the way of its parts. */
  step?: number | undefined
}>

/**
 * What a type's own `draw` reads beside the model: the call's `At` and the host's choices, which a drawer gives it:
 * how wide words are (`measure`), what an icon and a formula are drawn as (`icons`, `math`), whether a picture a
 * diagram points to is drawn (`images`), the algorithm the type is placed by, the host's for it (`algorithm`), how much
 * work its layout does (`effort`), and the forms it's drawn in, a host's or a figure's (`forms`); and the look's
 * layout options (`layout`).
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Drawing = At &
  Host &
  Readonly<{
    /**
     * The look's layout options, with its form's over them, as a figure's stages give them: each type reads its own
     * there. Their words' size is also `size`, where the call gives none.
     */
    layout?: Look.Layout | undefined
  }>

/**
 * A step a reader walks to: the parts of the model it is about, by their paths, as a mark's `of` names its part.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Step = ReadonlyArray<Of>

export type { Laying, NoPlaces, Piece, Pieces, Placed, Placement, Places, Stages } from "../internal/draw/Staging.ts"

/**
 * The key every type `make` makes carries, with itself as its value, so a type is told from a value that only has a
 * type's functions, as Effect tells its own values by their TypeId.
 *
 * @stability stable
 * @category type IDs
 * @since 0.1.0
 */
export const TypeId = "~effect-diagram/Type" as const

/**
 * The type of a type's id.
 *
 * @stability stable
 * @category type IDs
 * @since 0.1.0
 */
export type TypeId = typeof TypeId

/**
 * A type of diagram as four functions over its model: its title, its check, its drawing and its words, with its
 * count, its steps, its stages and its forms where it has them, and its id, which `make` writes.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export interface Type<Model, Parts extends Places = NoPlaces> {
  readonly [TypeId]: TypeId
  /** The type's name, as a file or a reader names it: flowchart, pie, sequence. */
  readonly name: string
  /** The model's title, for the drawing's accessible name and the text version's heading. */
  readonly title: (model: Model) => string
  /** Everything wrong with the model, each problem with its fix. An error keeps it from being drawn. */
  readonly check: (model: Model) => ReadonlyArray<Problem>
  /** The model drawn. Given a model `check` finds no error in, it can't fail. */
  readonly draw: (model: Model, options?: Drawing) => Picture
  /**
   * The model placed and no more, where the type can place it cheaper than it draws it: each part it places at its
   * place, by the id and the shape its drawing gives the part's mark, with no line run and no words set, in the form
   * its draw would take. What a drag's probe reads, and a figure's layout where the type has no stages.
   */
  readonly place?: ((model: Model, options?: Drawing) => Picture) | undefined
  /**
   * The model said in words, as Markdown, for a screen reader or an agent. A still and a board say them where its
   * drawing gives none of its own.
   */
  readonly describe: (model: Model) => string
  /**
   * How many nodes and edges the model holds, for the limits a host sets before it's laid out. Left out, a model
   * with `nodes` and `edges` lists is counted by them, as a flowchart's is.
   */
  readonly count?: ((model: Model) => Readonly<{ nodes: number; edges: number }>) | undefined
  /**
   * The model's steps, in the order a reader walks them, for a type whose model has steps. `Paint.lit` lights a
   * step's parts by the same rule that lights a pin. Left out, the model has none.
   */
  readonly steps?: ((model: Model) => ReadonlyArray<Step>) | undefined
  /**
   * How the type draws through a figure's stages, its layout and its pieces, where it does: a figure then draws it so,
   * with its own pieces in place of some. Left out, as it is for every type but the four charts (the pie, the xy chart,
   * the radar and the quadrant chart), a figure draws it by `draw`.
   */
  readonly stages?: Stages<Model, Parts> | undefined
  /**
   * The model's forms by room, in order, where the type has any: its draw takes the one `form` names, else the first
   * that holds and fits the room it's given (`Form.choose`), with that form's layout options among its own. A
   * figure takes its look's forms before these, and then a host's. A form a reader reads, as the flowchart's rail
   * (decision 4), is drawn by the board again with the ways its reader picked. Left out, the type draws as written in
   * every room.
   */
  readonly forms?: ((model: Model) => ReadonlyArray<Forming.Form>) | undefined
}

/**
 * Any type, whatever its model.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export interface Any {
  readonly [TypeId]: TypeId
  readonly name: string
  readonly title: { title(model: unknown): string }["title"]
  readonly check: { check(model: unknown): ReadonlyArray<Problem> }["check"]
  readonly draw: { draw(model: unknown, options?: Drawing): Picture }["draw"]
  readonly place?: ({ place(model: unknown, options?: Drawing): Picture }["place"]) | undefined
  readonly describe: { describe(model: unknown): string }["describe"]
  readonly count?: ({ count(model: unknown): Readonly<{ nodes: number; edges: number }> }["count"]) | undefined
  readonly steps?: ({ steps(model: unknown): ReadonlyArray<Step> }["steps"]) | undefined
  readonly stages?: Stages<unknown, NoPlaces> | undefined
  readonly forms?: ({ forms(model: unknown): ReadonlyArray<Forming.Form> }["forms"]) | undefined
}

/**
 * A kind of change one drag makes to a model: a part to another place in its list, into another list of the same
 * parts, a literal to another, a reference to another part or to none, or a number slid.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Move = "reorder" | "move" | "switch" | "reconnect" | "slide"

/**
 * A model one drag of a part can leave: the kind of change, what it is in words, and the model.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Moved<Model> = Readonly<{ move: Move; label: string; state: Model }>

/**
 * A type as its module gives it: the model as data, a Schema, and the functions over the model. What decodes a
 * model, drags it or writes its JSON Schema takes the module, so it holds no list of its own.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Module<Model> = Readonly<{
  Model: Schema.Codec<Model, unknown, never, never>
  type: Type<Model>
  /**
   * The models a drag of a part can leave that its Schema doesn't give, where the type has any: the flowchart's,
   * which keep a node among its mates in a lane. A drag keeps those the type's check accepts, so they needn't be
   * checked here.
   */
  moves?: ((model: Model, part: Of) => ReadonlyArray<Moved<Model>>) | undefined
}>

/**
 * Any type's module, whatever its model, with the Schema of its layout options, its `Layout`, by which a data format
 * reads a look written beside a model. A drag reads its `moves` where it has them.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type AnyModule = Readonly<{ Model: Schema.Codec<unknown, unknown, never, never>; Layout: Schema.Codec<Readonly<Record<string, unknown>>, unknown>; type: Any }>

/**
 * The model a type draws, read from the type.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type ModelOf<T> = T extends Type<infer Model> ? Model : never

/** Whether a call's first value is a type, so the call is data-first: a model is data, and a type is its functions. */
/**
 * Whether a value is a type: one `make` made, by its id. A dual function reads its first argument by it, so a call
 * is data-first when it is one.
 *
 * @stability stable
 * @category guards
 * @since 0.1.0
 */
export const isType = (value: unknown): value is Any => Predicate.hasProperty(value, TypeId)

/**
 * The picture in its type's words where it gives none of its own (`describe`), which a still writes in its `<desc>`
 * and a still board says to a screen reader, as `Board.drawer` says them too.
 *
 * NOTE: the other way was each type's `draw` giving its words, as the flowchart's and the graphs' do. Then a type
 * whose drawing leaves them out says nothing, as seven did: architecture, cynefin, gantt, info, railroad, sequence
 * and wardley. To take it, give each of those a `description` in its `draw`, and return the picture here.
 */
const described = <Model>(type: Type<Model>, model: Model, picture: Picture): Picture =>
  picture.description !== undefined ? picture : { ...picture, description: type.describe(model) }

/**
 * What a still draws in the options' room, as a still board draws it there: the type's drawing in the form its room
 * takes, with every way of a fork drawn in a reader's form, since a still has no reader to pick one, said in its words.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const still: {
  <Model>(model: Model, options?: At): (type: Type<Model>) => Picture
  <Model>(type: Type<Model>, model: Model, options?: At): Picture
} = /* @__PURE__ */ Function.dual((args) => isType(args[0]), <Model>(type: Type<Model>, model: Model, options?: At): Picture => described(type, model, type.draw(model, options)))

/**
 * The model checked by its type's own check, or the errors it finds: what makes a `Checked`, for any type, where
 * `trusted` takes one as checked with no check. A type's `check` gives a list, warnings and all, and this keeps the
 * model where the list holds no error. Data-first, `Type.check(Pie.type, model)`, or in a pipe from the type,
 * `pipe(Pie.type, Type.check(model))`.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const check: {
  <Model>(model: Model): (type: Type<Model>) => Result.Result<Checked.Checked<Model>, InvalidDiagram>
  <Model>(type: Type<Model>, model: Model): Result.Result<Checked.Checked<Model>, InvalidDiagram>
} = /* @__PURE__ */ Function.dual(2, <Model>(type: Type<Model>, model: Model): Result.Result<Checked.Checked<Model>, InvalidDiagram> => Checked.check(type, model))

/**
 * The model drawn as a still draws it in the options' room (`still`), or the errors that keep it from being drawn.
 * Data-first, `Type.render(Pie.type, model)`, or in a pipe from the type, `pipe(Pie.type, Type.render(model))`.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const render: {
  <Model>(model: Model, options?: At): (type: Type<Model>) => Result.Result<Picture, InvalidDiagram>
  <Model>(type: Type<Model>, model: Model, options?: At): Result.Result<Picture, InvalidDiagram>
} = /* @__PURE__ */ Function.dual((args) => isType(args[0]), <Model>(type: Type<Model>, model: Model, options?: At): Result.Result<Picture, InvalidDiagram> =>
  Result.map(Checked.check(type, model), (checked) => still(type, checked, options)))

/**
 * Everything wrong with the model and with its drawing, and the picture they were found on, drawn once as a still
 * draws it in the options' room (`still`): what `check` finds, then what the picture's checks find. An error `check`
 * finds keeps the model from being drawn, so there is then no picture. Where both find a problem of one code at one
 * place, such as a box too small to press, it's said once, in the check's words, which name the field that mends it.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const checked: {
  <Model>(model: Model, options?: At): (type: Type<Model>) => Readonly<{ problems: ReadonlyArray<Problem>; picture: Picture | undefined }>
  <Model>(type: Type<Model>, model: Model, options?: At): Readonly<{ problems: ReadonlyArray<Problem>; picture: Picture | undefined }>
} = /* @__PURE__ */ Function.dual((args) => isType(args[0]), <Model>(type: Type<Model>, model: Model, options?: At): Readonly<{ problems: ReadonlyArray<Problem>; picture: Picture | undefined }> => {
  const found = type.check(model)
  if (errors(found).length > 0) return { problems: found, picture: undefined }
  const picture = still(type, model, options)
  const said = new Set(found.map((problem) => `${problem.code} ${problem.path}`))
  return { problems: [...found, ...Pictures.problems(picture).filter((problem) => !said.has(`${problem.code} ${problem.path}`))], picture }
})

/**
 * Everything wrong with the model and with its drawing, as `checked` finds it.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const problems: {
  <Model>(model: Model, options?: At): (type: Type<Model>) => ReadonlyArray<Problem>
  <Model>(type: Type<Model>, model: Model, options?: At): ReadonlyArray<Problem>
} = /* @__PURE__ */ Function.dual((args) => isType(args[0]), <Model>(type: Type<Model>, model: Model, options?: At): ReadonlyArray<Problem> => checked(type, model, options).problems)

/** A picture as a type hands it back: a title that says nothing is none, as a picture with no title has none. */
const titled = (picture: Picture): Picture => {
  if (!("title" in picture) || (picture.title !== undefined && picture.title.trim() !== "")) return picture
  const { title: _none, ...untitled } = picture
  return untitled
}

/**
 * A type from its four functions, with its id. Its draw takes the forms its options give, else the type's own, where
 * there are any: the one `form` names, else the one the room takes (`Form.choose`), each drawn with its layout
 * options and its name, and named on the picture; where none holds, the model is drawn as written. A picture it
 * draws whose title says nothing has none, never an empty one.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = <Model, Parts extends Places = NoPlaces>(type: Omit<Type<Model, Parts>, TypeId>): Type<Model, Parts> => {
  const place = type.place
  return {
    ...type,
    [TypeId]: TypeId,
    draw: (model, options) => {
      const forms = options?.forms ?? type.forms?.(model)
      const drawn = (drawing: Drawing | undefined): Picture => titled(type.draw(model, drawing))
      return forms === undefined ? drawn(options) : Forming.drawIn(forms, options ?? {}, drawn)
    },
    // A placement is in the form its draw would take: the one its options name, else the one the room takes.
    ...(place === undefined ? {} : {
      place: (model: Model, options?: Drawing): Picture => {
        const forms = options?.forms ?? type.forms?.(model)
        return forms === undefined ? place(model, options) : Forming.drawIn(forms, options ?? {}, (drawing) => place(model, drawing))
      }
    })
  }
}
