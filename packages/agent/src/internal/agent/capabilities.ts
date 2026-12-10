/**
 * What the program an agent talks to can do, after shopify's `inspectCapabilityManifest`: each optional service,
 * provided or not, and how many types it serves. The MCP server's instructions and `guide`'s advice say it in words.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Assets from "@effect-diagram/render/Assets"
import * as Png from "@effect-diagram/render/Png"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"

/** An optional service: `png` a rasterizer (`Png.Rasterizer`), `assets` pictures by address (`Assets.Assets`). */
export interface Capability {
  readonly id: "png" | "assets"
  readonly active: boolean
}

/** What the program can do: each optional service, provided or not, and how many types it serves. */
export interface Capabilities {
  readonly services: ReadonlyArray<Capability>
  readonly types: number
}

/** Whether a context holds a service. */
type Holds = (context: Context.Context<never>) => boolean

const OPTIONAL = [
  {
    id: "png",
    holds: ((context) => Option.isSome(Context.getOption(context, Png.Rasterizer))) satisfies Holds,
    on: "PNG drawing available.",
    off: "PNG drawing unavailable: no rasterizer provided (Png.layerWasm or Png.layerNative), so draw answers with SVG."
  },
  {
    id: "assets",
    holds: ((context) => Option.isSome(Context.getOption(context, Assets.Assets))) satisfies Holds,
    on: "Pictures by address available.",
    off: "Pictures by address unavailable: no Assets service provided, so only data URLs load; other pictures draw as" +
      " placeholders, each a missing-image problem."
  }
] as const

/**
 * The capabilities of the program it runs in: each optional service as the context holds it, and the types served.
 * `Diagram.Types` is a Reference, which always reads as present, so it is read as stored (`getOrUndefined`).
 */
export const capabilities: Effect.Effect<Capabilities> = /*#__PURE__*/ Effect.map(
  /*#__PURE__*/ Effect.context<never>(),
  (context) => ({
    services: Array.map(OPTIONAL, ({ holds, id }) => ({ id, active: holds(context) })),
    types: (Context.getOrUndefined(context, Diagram.Types) ?? []).length
  })
)

/** The capabilities in words, for an agent: how many types are served, and what each optional service gives or not. */
export const describeCapabilities = (capabilities: Capabilities): string =>
  Array.join([
    `This host serves ${capabilities.types === 1 ? "one diagram type" : `${capabilities.types} diagram types`}.`,
    ...Array.map(OPTIONAL, (o) => (Array.some(capabilities.services, (s) => s.id === o.id && s.active) ? o.on : o.off))
  ], " ")
