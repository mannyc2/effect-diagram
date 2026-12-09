/** `Diagram.Types` and `Diagram.register`: the types a host serves. */
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import type * as Mermaid from "../../Mermaid.ts"
import type { Any } from "./diagramTypes.ts"

// oxlint-disable-next-line typescript/no-explicit-any -- declared: one list holds every type's codec
export type AnyCodec = Mermaid.Codec<any>
export type Served = Any | AnyCodec

export const isCodec = (t: Served): t is AnyCodec => "diagram" in t
export const typeOf = (t: Served): Any => (isCodec(t) ? t.diagram : t)

/**
 * The types a host serves (agents, the CLI, Mermaid detection): each a type, or its Mermaid codec, which carries the
 * type and reads its text. Nothing registers on import.
 */
export class Types extends /*#__PURE__*/ Context.Reference<ReadonlyArray<Served>>(
  "effect-diagram/Diagram/Types",
  { defaultValue: () => [] }
) {}

/**
 * Serves `types` to everything inside, merged over the outer `Types`: an outer type of the same name gives way to the
 * one given here. Serving never chooses.
 */
export const register = (types: ReadonlyArray<Served>): Layer.Layer<never> =>
  Layer.effect(
    Types,
    Effect.map(Types, (outer) => {
      const names = new Set(Array.map(types, (t) => typeOf(t).name))
      return [...Array.filter(outer, (t) => !names.has(typeOf(t).name)), ...types]
    })
  )

/** `register` by its first name. */
export const types: (types: ReadonlyArray<Served>) => Layer.Layer<never> = register
