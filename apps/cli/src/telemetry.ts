/**
 * Where a host sends what its program says of itself: traces to Effect DevTools, and traces, metrics and logs as OTLP
 * JSON to an OpenTelemetry collector. The bin's host (`./host.ts`) reads the two knobs here beside its own, and the
 * repo's dev runtimes (the bench scripts and the tests: `./dev/telemetry.ts`, which the package does not ship) read
 * the same two, so one variable turns the same exporters on in each. Nothing is sent unless a flag or a knob asks.
 *
 * The knobs are read through `effect/Config` from the `ConfigProvider` in context, the environment by default: the
 * library under `packages/` reads no environment and imports no exporter.
 */
import * as Config from "effect/Config"
import * as DevTools from "effect/devtools/DevTools"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Layer from "effect/Layer"
import * as Otlp from "effect/observability/Otlp"
import type * as OtlpExporter from "effect/observability/OtlpExporter"
import * as OtlpSerialization from "effect/observability/OtlpSerialization"
import * as OtlpTracer from "effect/observability/OtlpTracer"
import * as Option from "effect/Option"
import * as String from "effect/String"

/** Where an OpenTelemetry collector listens for OTLP over HTTP by default. */
export const OTLP_URL = "http://localhost:4318"

/** The name a host's telemetry goes by unless it gives its own: the command's. */
const SERVICE = "effect-diagram"

/** `ED_DEVTOOLS_URL`: send traces to Effect DevTools at this URL. None when unset. */
export const devtools: Config.Config<Option.Option<string>> = /*#__PURE__*/ Config.option(
  /*#__PURE__*/ Config.String("ED_DEVTOOLS_URL")
)

/** `ED_OTLP_URL`: send traces, metrics and logs as OTLP JSON to this collector. None when unset. */
export const otlp: Config.Config<Option.Option<string>> = /*#__PURE__*/ Config.option(
  /*#__PURE__*/ Config.String("ED_OTLP_URL")
)

/** How a host exports OTLP, where it differs from the command. */
export interface OtlpOptions {
  /** The service the telemetry is filed under; `SERVICE` unless given. */
  readonly serviceName?: string | undefined
  /** Attributes of the resource, beside its name: the script, the test file. */
  readonly attributes?: Record<string, unknown> | undefined
  /** The most spans or log lines waiting to be sent; past it they are dropped. The exporter's own (2048) unless given. */
  readonly maxQueueSize?: number | undefined
  /** Told how many were dropped, each time some are. */
  readonly onDrop?: ((count: number) => void) | undefined
  /** What is sent: traces, metrics and logs (`all`, unless given), or `traces` alone, for a collector that takes only those. */
  readonly signals?: "all" | "traces" | undefined
}

/**
 * Traces, metrics and logs as OTLP JSON to the collector at `url`, over fetch (`Otlp.layerJson`), as the command
 * `effect-diagram` unless `options` names another service; flushed when the program ends, and by the `Flusher` it
 * gives. Traces alone (`OtlpTracer.layer`, to `<url>/v1/traces`) when `options.signals` says so.
 */
export const layerOtlp = (url: string, options?: OtlpOptions): Layer.Layer<OtlpExporter.Flusher> => {
  const resource = {
    serviceName: options?.serviceName ?? SERVICE,
    ...(options?.attributes !== undefined && { attributes: options.attributes })
  }
  const queue = { maxQueueSize: options?.maxQueueSize, onDrop: options?.onDrop }
  const sent = options?.signals === "traces"
    ? OtlpTracer.layer({ url: `${String.replace(url, /\/+$/, "")}/v1/traces`, resource, ...queue }).pipe(
      Layer.provide(OtlpSerialization.layerJson)
    )
    : Otlp.layerJson({ baseUrl: url, resource, ...queue })
  return Layer.provide(sent, FetchHttpClient.layer)
}

/** Where a host's telemetry goes, once its flags and knobs are read: each none when nothing asked. */
export interface Targets {
  /** The DevTools URL, `undefined` for the default one. */
  readonly devtools: Option.Option<string | undefined>
  /** The collector's URL. */
  readonly otlp: Option.Option<string>
}

/**
 * The exporters `targets` ask for, DevTools (at its default, ws://localhost:34437, for `undefined`) before OTLP: none
 * when they ask for none.
 */
export const layers = (targets: Targets, options?: OtlpOptions): ReadonlyArray<Layer.Layer<never>> => [
  ...Option.toArray(Option.map(targets.devtools, (url) => DevTools.layer(url))),
  ...Option.toArray(Option.map(targets.otlp, (url) => layerOtlp(url, options)))
]
