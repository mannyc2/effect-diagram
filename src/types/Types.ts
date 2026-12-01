/**
 * The types a caller reads with, as a service. A data format reads a text as the type its caller names, or the
 * one whose Schema the value fits, through whichever types the caller provides, as Effect selects any
 * implementation. `layerAll`, in `index.ts`, holds every type, `layer` the types a page gives it, so a page that
 * reads one type loads no other, and `layerLazyAll`, in `Lazy.ts`, loads each type and its Schema the first time a
 * text is of it.
 */
import { Context, Effect, Layer, Option } from "effect"
import * as Format from "../draw/Format.ts"
import type * as Type from "../draw/Type.ts"

/**
 * The types read here: their names, and the type a name names, with its model's Schema.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Lookup = Readonly<{
  /** Every type's name, in the order a text that names no type is tried against them. */
  names: ReadonlyArray<string>
  /** The type a name read at run time names, loaded where it isn't yet, or none where no type read here has the name. */
  get: (name: string) => Effect.Effect<Option.Option<Type.AnyModule>, Format.LoadError>
}>

/**
 * The types a caller reads with, by name: the service a data format reads through, which `layerAll`, `layer`, `layerLazyAll` and `layerLazy` provide.
 *
 * @stability stable
 * @category services
 * @since 0.1.0
 */
export class Types extends Context.Service<Types, Lookup>()("effect-diagram/types/Types") {}

/**
 * Only the types given, each by its name, for a page that reads two.
 *
 * @stability stable
 * @category layers
 * @since 0.1.0
 */
export const layer = (...modules: ReadonlyArray<Type.AnyModule>): Layer.Layer<Types> => {
  const byName = new Map(modules.map((module) => [module.type.name, module]))
  return Layer.succeed(Types)({
    names: modules.map((module) => module.type.name),
    get: (name) => Effect.succeed(Option.fromUndefinedOr(byName.get(name)))
  })
}

/**
 * Every type a loader is given for, each with its model's Schema, loaded the first time a reader asks for it and
 * kept for as long as the layer is: a page builds it once and keeps what it loads. Its names are known before any
 * loads, so a text that names its type loads that type alone. One that names none loads each, to find the one its
 * value fits. A type that won't load fails the read with a `Format.LoadError`, and loads again the next time.
 *
 * @stability stable
 * @category layers
 * @since 0.1.0
 */
export const layerLazy = (loaders: Readonly<Record<string, () => Promise<Type.AnyModule>>>): Layer.Layer<Types> =>
  Layer.effect(Types)(Effect.map(Format.loads(loaders, (name) => `The ${name} type`), (get) => ({ names: Object.keys(loaders), get })))
