/**
 * A drawer: a figure drawn with a host's choices, as pure functions. A host's choices, its font among them, are
 * Context.References, and `fromContext` reads them from a context once and gives the functions that draw with them,
 * as Effect's runtime reads its clock once per context. Its `draw`, `stages` and `check` are named as Effect names
 * `runSync`, `runSyncExit` and their kin: a picture, each stage's value or the model's problems, and everything
 * wrong with the model and its drawing; `anchors` the points of its layout a note can name, with nothing drawn;
 * `forms` and `formAt` say the widths each of a figure's forms is drawn in and the one a call draws it in; and
 * `toType` is the figure as a type it draws, which a board, a still or `Format.render` takes as any type. `make`
 * is the drawer of the context an Effect runs in, `fromOptions` the drawer of choices given as a value, and
 * `DEFAULT` the drawer of none, Geist's, which `Figure.draw` is. Drawing yields and runs nothing, so a board, a drag
 * and a frame draw with a drawer synchronously. A drawer is never a Reference itself: a Reference's default is made
 * once, so it would never see a font provided after it.
 *
 * @since 0.1.0
 */
import { Context, Effect, Option, Result } from "effect"
import type * as Algorithm from "./Algorithm.ts"
import * as Host from "../internal/draw/Host.ts"
import * as Forming from "../internal/draw/Forming.ts"
import { anchors, formsOf, type Kept, run, type Of, type Staged, typeIn } from "../internal/draw/Stages.ts"
import type { Picture, Point } from "../model/Mark.ts"
import { errors, type InvalidDiagram, type Problem } from "../model/Problem.ts"
import * as Pictures from "../picture/Picture.ts"
import * as Font from "../text/Font.ts"
import type * as Label from "../text/Label.ts"
import * as Form from "./Form.ts"
import * as Type from "./Type.ts"

/**
 * A figure's model drawn with a host's choices: its picture (`draw`), each of its stages' values or the errors its
 * type's check finds (`stages`), everything wrong with the model and with its drawing (`check`), and the anchors of
 * its layout, its stages run to there and no further (`anchors`), each at the call's `At`; the widths each of its
 * forms is the first to hold in (`forms`), and the form a call draws it in, none where it's drawn as written
 * (`formAt`); and the figure as a type whose draw is this drawer's (`toType`), the same type for the same figure,
 * so a board, which keeps its drawings by the type, keeps them for the figure.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface Drawer {
  readonly draw: <M, P extends Type.Places>(figure: Of<M, P>, model: M, at?: Type.At) => Picture
  readonly stages: <M, P extends Type.Places>(figure: Of<M, P>, model: M, at?: Type.At) => Result.Result<Staged, InvalidDiagram>
  readonly check: <M, P extends Type.Places>(figure: Of<M, P>, model: M, at?: Type.At) => ReadonlyArray<Problem>
  readonly anchors: <M, P extends Type.Places>(figure: Of<M, P>, model: M, at?: Type.At) => Readonly<Record<string, Point>>
  readonly forms: <M, P extends Type.Places>(figure: Of<M, P>, model: M) => ReadonlyArray<Forming.Band>
  readonly formAt: <M, P extends Type.Places>(figure: Of<M, P>, model: M, at?: Type.At) => Option.Option<string>
  readonly toType: <M, P extends Type.Places>(figure: Of<M, P>) => Type.Type<M>
}

/**
 * A host's choices given as a value: the font words are set in, what an icon and a formula are drawn as, whether a
 * picture a diagram points to is drawn, how each type is placed, and the forms each is drawn in, each as its
 * Reference holds it.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Options = Readonly<{
  font?: Font.Font | undefined
  icons?: Label.Icons | undefined
  math?: Label.Math | undefined
  images?: boolean | undefined
  layouts?: Readonly<Record<string, Algorithm.Any>> | undefined
  forms?: Readonly<Record<string, ReadonlyArray<Form.Own>>> | undefined
}>

/**
 * What an icon such as `fa:fa-user` is drawn as, for every drawing a drawer of the context makes: a glyph of an icon
 * font the page loads, an SVG path, or SVG markup the host trusts. None by default, so an icon is left out with the
 * space after it.
 *
 * @stability unstable
 * @category services
 * @since 0.1.0
 */
export const Icons: Context.Reference<Label.Icons | undefined> = Host.Icons

/**
 * What the TeX between `$$` and `$$` in a label is typeset as, for every drawing a drawer of the context makes: SVG
 * markup the host trusts or a path. None by default, so a formula stays as written.
 *
 * @stability unstable
 * @category services
 * @since 0.1.0
 */
export const Math: Context.Reference<Label.Math | undefined> = Host.Math

/**
 * Whether a picture a diagram points to, such as a flowchart node's `img`, is drawn, for every drawing a drawer of
 * the context makes: true by default, and false for a page that loads nothing from elsewhere.
 *
 * @stability unstable
 * @category services
 * @since 0.1.0
 */
export const Images: Context.Reference<boolean> = Host.Images

/**
 * The algorithm each type is placed by, by its name, for every drawing a drawer of the context makes, such as
 * `{ flowchart: algorithm() }` with effect-diagram/layered's `algorithm`: none by default, so each type is placed
 * by its own the model names (`Algorithm.choose`).
 *
 * @stability unstable
 * @category services
 * @since 0.1.0
 */
export const Layouts: Context.Reference<Readonly<Record<string, Algorithm.Any>>> = Host.Layouts

/** The drawer of a host's choices, each type drawn with its own, and each figure's type kept while the figure is. */
const drawerOf = (hostOf: (name: string) => Host.Host): Drawer => {
  const types: Kept = new WeakMap()
  return {
    draw: (figure, model, at) => run(figure, model, at, hostOf(figure.type.name)).paint,
    stages: (figure, model, at) => Result.map(Type.check(figure.type, model), (checked) => run(figure, checked, at, hostOf(figure.type.name), true)),
    check: (figure, model, at) => {
      const found = figure.type.check(model)
      if (errors(found).length > 0) return found
      const said = new Set(found.map((problem) => `${problem.code} ${problem.path}`))
      const drawn = run(figure, model, at, hostOf(figure.type.name)).paint
      const gaps = figure.forms === undefined ? [] : Form.check(figure.forms, "forms")
      return [...found, ...Pictures.problems(drawn).filter((problem) => !said.has(`${problem.code} ${problem.path}`)), ...gaps]
    },
    anchors: (figure, model, at) => anchors(figure, model, at, hostOf(figure.type.name)),
    forms: (figure, model) => Forming.bands(formsOf(figure, model, hostOf(figure.type.name)) ?? []),
    formAt: (figure, model, at) => Option.fromUndefinedOr(run(figure, model, at, hostOf(figure.type.name)).paint.form?.name),
    toType: (figure) => typeIn(types, figure, hostOf(figure.type.name))
  }
}

// NOTE: the other way was a cache keyed by the choices read, so two contexts with the same font share a drawer. Then
// each read would build a key from functions, which have no value to compare. To take it, key `drawers` by the
// `Host` that `Host.read` gives, kept in a map by its fields.
const drawers = new WeakMap<Context.Context<never>, Drawer>()

const given = new WeakMap<Options, Drawer>()

/**
 * The drawer of the host's choices a context holds, each its default where the context provides none, read once:
 * one context gives one drawer, kept as long as the context is.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const fromContext = (context: Context.Context<never>): Drawer => {
  const known = drawers.get(context)
  if (known !== undefined) return known
  const host = Host.read(context)
  const drawer = drawerOf(host)
  drawers.set(context, drawer)
  return drawer
}

/**
 * The drawer of the choices given, as the context that provides them gives it: one options value gives one drawer,
 * kept as long as the value is.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const fromOptions = (options: Options): Drawer => {
  const known = given.get(options)
  if (known !== undefined) return known
  const context = Context.empty().pipe(
    Context.addOrOmit(Font.Current, Option.fromUndefinedOr(options.font)),
    Context.addOrOmit(Icons, Option.fromUndefinedOr(options.icons)),
    Context.addOrOmit(Math, Option.fromUndefinedOr(options.math)),
    Context.addOrOmit(Images, Option.fromUndefinedOr(options.images)),
    Context.addOrOmit(Layouts, Option.fromUndefinedOr(options.layouts)),
    Context.addOrOmit(Form.Current, Option.fromUndefinedOr(options.forms))
  )
  const drawer = fromContext(context)
  given.set(options, drawer)
  return drawer
}

/**
 * The drawer of no host's choices: Geist, measured by the package's own table. `Figure.draw`, `Figure.stages`,
 * `Figure.check` and `Figure.anchors` are its own.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const DEFAULT: Drawer = /* @__PURE__ */ fromContext(Context.empty())

/**
 * The drawer of the context the Effect runs in, so a font provided around it is the one it measures with.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const make: Effect.Effect<Drawer> = /* @__PURE__ */ Effect.map(Effect.context(), (context) => fromContext(context))
