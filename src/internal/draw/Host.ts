/**
 * What a host chooses for every drawing it makes, read from a Context once: each choice is a Context.Reference with a
 * default, as Effect's Clock is, so a context that provides none reads the defaults. `read` takes them with
 * `Context.get` alone, so reading runs no Effect, and a drawer made from a context hands them to each type's draw
 * beside the call's own `At`, with the host's layout and forms for the type it draws. The References are defined
 * here, not beside the types they hold in Label.ts, so the board's path, which draws with what its page gives it,
 * loads none of them.
 *
 * @since 0.1.0
 */
import { Context } from "effect"
import * as Limits from "../../draw/Limits.ts"
import * as Font from "../../text/Font.ts"
import type * as Type from "../../draw/Type.ts"
import type * as Label from "../../text/Label.ts"
import type { Measure } from "../text/Measure.ts"
import type * as Algorithm from "../../draw/Algorithm.ts"
import * as Forming from "./Forming.ts"

/**
 * What a host's choices give a type's draw: how wide words are, what an icon and a formula are drawn as, whether a
 * picture a diagram points to is drawn, how the type is placed, how much work its layout does, and the forms it's
 * drawn in. A choice left out is the type's own: Geist's widths, no icons, formulas as written, pictures drawn, the
 * layout its model names, the flow's own budget, and its own forms.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Host = Readonly<{
  /** How wide words are: a function from a run of text and its font to its width. Geist's, the package's own table of its widths, when left out. */
  measure?: Measure | undefined
  /**
   * What an icon such as `fa:fa-user` is drawn as: a glyph of an icon font the page loads, an SVG path, or SVG
   * markup the host trusts. An icon it gives nothing for is left out.
   */
  icons?: Label.Icons | undefined
  /** The TeX between `$$` and `$$` in a label, typeset as SVG markup the host trusts or as a path. Without it, the text stays as written. */
  math?: Label.Math | undefined
  /**
   * false leaves out every picture a diagram points to, such as a flowchart node's `img`, for a page that loads
   * nothing from elsewhere. Otherwise a picture is drawn where `Sanitize.href` passes its address for images.
   */
  images?: boolean | undefined
  /**
   * The algorithm the type is placed by, such as effect-diagram/layered's `algorithm()` for a flowchart, over the one
   * its data names: the host's for the type, by its name (`Algorithm.choose`). Without it, or where it's of another
   * family than the type's own, the type is placed by its own the data names, or its first.
   */
  algorithm?: Algorithm.Any | undefined
  /** How much work a flow may do to find an order of its boxes that crosses few lines, as `Limits.Current`'s `effort` says. */
  effort?: number | undefined
  /**
   * The forms the type is drawn in, in place of its own: the host's for the type, by its name, as `Form.Current`
   * holds them, or the list a figure's stages took. Left out, the type takes its own, where it has any.
   */
  forms?: ReadonlyArray<Forming.Form> | undefined
}>

/**
 * What an icon such as `fa:fa-user` is drawn as, for every drawing a drawer of the context makes: none by default, so
 * an icon is left out with the space after it.
 *
 * @stability unstable
 * @category services
 * @since 0.1.0
 */
export const Icons = /* @__PURE__ */ Context.Reference<Label.Icons | undefined>("effect-diagram/text/Icons", { defaultValue: () => undefined })

/**
 * What the TeX between `$$` and `$$` in a label is typeset as, for every drawing a drawer of the context makes: none
 * by default, so a formula stays as written.
 *
 * @stability unstable
 * @category services
 * @since 0.1.0
 */
export const Math = /* @__PURE__ */ Context.Reference<Label.Math | undefined>("effect-diagram/text/Math", { defaultValue: () => undefined })

/**
 * Whether a picture a diagram points to, such as a flowchart node's `img`, is drawn: true by default, and false for a
 * page that loads nothing from elsewhere.
 *
 * @stability unstable
 * @category services
 * @since 0.1.0
 */
export const Images = /* @__PURE__ */ Context.Reference<boolean>("effect-diagram/text/Images", { defaultValue: () => true })

/**
 * The algorithm each type is placed by, by its name, for every drawing a drawer of the context makes, such as
 * `{ flowchart: algorithm() }` with effect-diagram/layered's `algorithm`: none by default, so each type is placed
 * by its own the model names.
 *
 * @stability unstable
 * @category services
 * @since 0.1.0
 */
export const Layouts = /* @__PURE__ */ Context.Reference<Readonly<Record<string, Algorithm.Any>>>("effect-diagram/draw/Layouts", { defaultValue: () => ({}) })

/**
 * The host's choices a context holds, for a type by its name: each its Reference's default where the context provides
 * none, a choice its default leaves out left out, so a type falls back to its own, and the type's layout and forms
 * where the host's name it.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const read = (context: Context.Context<never>): (name: string) => Host => {
  const { measure } = Context.get(context, Font.Current)
  const icons = Context.get(context, Icons)
  const math = Context.get(context, Math)
  const layouts = Context.get(context, Layouts)
  const forms = Context.get(context, Forming.Current)
  const { effort } = Context.get(context, Limits.Current)
  const host: Host = {
    ...(measure === undefined ? {} : { measure }),
    ...(effort === undefined ? {} : { effort }),
    ...(icons === undefined ? {} : { icons }),
    ...(math === undefined ? {} : { math }),
    ...(Context.get(context, Images) ? {} : { images: false })
  }
  return (name) => {
    const algorithm = layouts[name]
    const own = forms[name]
    if (algorithm === undefined && own === undefined) return host
    return { ...host, ...(algorithm === undefined ? {} : { algorithm }), ...(own === undefined ? {} : { forms: own }) }
  }
}

/**
 * What a type's draw takes from a call and a host: the call's `At`, with the host's choices over it.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const drawing = (at: Type.At | undefined, host: Host): Type.Drawing => ({ ...at, ...host })
