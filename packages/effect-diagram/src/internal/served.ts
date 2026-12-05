/** `Diagram.Types` and `Diagram.types`: the types a host serves. */
import * as Context from "effect/Context"
import * as Layer from "effect/Layer"
import type { Any } from "../Diagram.ts"
import type * as Mermaid from "../Mermaid.ts"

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

// oxlint-disable-next-line typescript/no-explicit-any -- declared: public signature in effect-diagram.api.md
export const types = (types: ReadonlyArray<Any | Mermaid.Codec<any>>): Layer.Layer<never> => Layer.succeed(Types, types)
