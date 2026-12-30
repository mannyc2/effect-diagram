# Spec 07: Ecosystem Integrations (`AgUi`, Hardened `Assets.layerHttp`, HLC `EventLog`, Reactive Hot-Reload, `SchemaJITCompiler`, `Otlp`)

- **Phase:** 5 (High-Value Opt-In Integrations)
- **Governs:** `@effect-diagram/agent/AgUi`, `@effect-diagram/render/Assets` (`layerHttp`), `@effect-diagram/board/EventLog`, `apps/docs` & `apps/cli` (`LayerRef`, `LayerMap`, `Config`, `--otlp`), `bench/measure.ts` (`SchemaJITCompiler`)
- **Module Curation Sheet:** [curation/05-ecosystem.md](curation/05-ecosystem.md) (43-export `agent` audit & zero-ellipsis signatures)
- **Status:** Ready (updated with P0-10, P0-11, P1-10 from [99-competitor-api-audit.md](99-competitor-api-audit.md))

## 1. Purpose & Isolation Guarantee (`PAT-20`)

Each capability in this spec leverages a first-class Effect 4.2.1 subsystem purely as a swappable `Layer` or opt-in subpath adapter without adding bloat, platform imports, or vendor lock-in to core packages:

- Every integration lives at its own tree-shakeable subpath export (or inside `apps/*`), preserving `sideEffects: false` across all `packages/*`.
- None is required by `@effect-diagram/scene`, `@effect-diagram/morph`, `@effect-diagram/motion`, `@effect-diagram/drag`, `@effect-diagram/core`, or core `@effect-diagram/board`.

## 2. Normative Capabilities

### 2.1 `@effect-diagram/agent/AgUi` (`effect/ai/AgUi`)

Streams agent-authored diagram generation, live edits, validation problems, and animation previews over the AG-UI protocol directly into `effect/ui` or any AG-UI frontend — completely LLM-provider-agnostic via `effect/ai/LanguageModel`:

```ts
export interface Options {
  /** Which verbs to expose (default: guide, check, draw, edit, animate). */
  readonly verbs?: ReadonlyArray<Agent.Verb> | undefined
  /** Emit incremental `Diagram.prefixes` provisional scenes while the LLM streams model JSON. */
  readonly streamProvisional?: boolean | undefined
  /** Instructions after the verbs' own. */
  readonly system?: string | undefined
  /** The most rounds a run takes (8). */
  readonly maxSteps?: number | undefined
}

/** A run as AG-UI's own events (`effect/ai/AgUiSchema`), what `AgUiServer.handler` serves. */
export interface Handler {
  readonly run: (input: AgUiSchema.RunAgentInput) => Stream.Stream<AgUiSchema.Event>
}

export const handler: (
  options?: Options
) => Effect.Effect<Handler, never, Agent.Requirements | LanguageModel.LanguageModel>
```

The provisional scenes: while the model writes a `draw`, `check` or `edit` call, the diagram so far is sent as a `CUSTOM` event named `effect-diagram/provisional` (`AgUi.PROVISIONAL`), whose value (`AgUi.Provisional`) is the call's id, its verb and type, the drawing as SVG and its problems.

The animation preview: an `animate` call's `TOOL_CALL_RESULT` is followed by a `CUSTOM` event named `effect-diagram/animation` (`AgUi.ANIMATION`), whose value (`AgUi.Animation`) is the call's id, the animation's length and labels, and its keyframes as SVG (at most twelve), whether or not the call asked for frames. A refused call has none.

### 2.2 Hardened Remote Image Resolution: `Assets.layerHttp` (P0-11)

Enables `Svg.writeSelfContained`, `Png.write`, and `Frames.stream` to resolve `https://` / `http://` image URLs safely with `HttpClient` + `Schedule` retries + `RequestResolver.withCache`, hardened against SSRF, DNS rebinding, SVG XSS, and decoder bombs:

```ts
export interface HttpAssetsOptions {
  /** Allowed URL predicate (REQUIRED for SSRF safety — re-checked on EVERY redirect hop!). */
  readonly allow: (url: URL) => boolean
  /** Max redirect hops followed manually (default 5). */
  readonly maxRedirects?: number | undefined
  /** Max response size in bytes enforced on the stream, NOT Content-Length (default 20 MiB). */
  readonly maxBytes?: number | undefined
  /** Max decoded pixels verified from IHDR/SOF headers BEFORE decoding (default 64_000_000 = 64 MP). */
  readonly maxPixels?: number | undefined
  /** Per-request timeout (default "10 seconds"). */
  readonly timeout?: Duration.Input | undefined
  /** Retry schedule for transient 5xx / network errors (default 2 exponential retries). */
  readonly retry?: Schedule.Schedule<unknown, unknown> | undefined
  /** Cross-frame cache capacity (default 128 entries). */
  readonly cacheCapacity?: number | undefined
  /** The host's resolver: every address a name resolves to is checked, and handed to the client (none: not resolved). */
  readonly resolveHost?: ((hostname: string) => Effect.Effect<ReadonlyArray<string>, AssetError>) | undefined
}

export const layerHttp: (
  options: HttpAssetsOptions
) => Layer.Layer<Assets.Assets, never, HttpClient.HttpClient>

/** The host a request goes to and the addresses checked for it, in the context the client runs the request in. */
export class PinnedHost extends Context.Service<PinnedHost, {
  readonly hostname: string
  readonly addresses: ReadonlyArray<string>
}>()("effect-diagram/Assets/PinnedHost") {}
```

**Mandatory 6-Part Security Contract (P0-11):**

1. **Manual redirect verification:** Disable auto-redirects and re-run `options.allow(nextUrl)` on every 3xx hop (preventing `cdn.ok -> 302 -> http://169.254.169.254/`).
2. **Addresses checked, and handed over for pinning:** The library resolves no names and opens no connections (it reads no platform). It rejects `localhost` and every address written as an IP, in any form a socket reads (octal, hex and short IPv4; IPv4 carried in IPv6 as mapped, translated, compatible, NAT64 or 6to4), that is loopback (`127.0.0.0/8`, `::1`), link-local (`169.254.0.0/16`, `fe80::/10`), RFC 1918 private (`10/8`, `172.16/12`, `192.168/16`), unique-local (`fc00::/7`), shared, multicast, reserved, documentation, local-use NAT64 (`64:ff9b:1::/48`) or Teredo (`2001::/32`). With `resolveHost` (the host's resolver), every address a name resolves to is checked the same way. The addresses checked, each in one canonical form, are handed to the client in the request's context (`Assets.PinnedHost`); a client that connects only to them (the name kept for TLS and `Host`) pins the connection to what was checked, defeating DNS rebinding. Pinning is the host's client's: one that resolves the name again, as fetch does, is checked but not pinned.
3. **Magic-byte allowlist (never trust `Content-Type`):** Accept strictly PNG (`89 50 4E 47 0D 0A 1A 0A`), JPEG (`FF D8 FF`), GIF (`GIF87a` or `GIF89a`, the whole six bytes), or WebP (`52 49 46 46 ?? ?? ?? ?? 57 45 42 50`), and explicitly reject SVG payloads (`<svg`, `<?xml`) regardless of declared MIME type.
4. **Streaming `maxBytes` cap:** Abort while streaming once accumulated bytes exceed `maxBytes` (never buffer unbounded bodies or trust `Content-Length`). Every response not read to its end (a redirect followed, a non-2xx, a refusal by `Content-Length`, each one retried) is released, its request aborted, as soon as it is followed or refused.
5. **Pre-decode pixel cap (`maxPixels`):** Parse PNG IHDR (its first chunk) / JPEG SOF (every frame header to EOI, the largest, with TEM, SOI and RST0–7 stepped over as markers with no length) / GIF logical screen / WebP dimensions (read only where the chunk holds them whole) before handing bytes to any image decoder, rejecting decoder bombs (e.g., 30,000 × 30,000 PNGs). A header that does not read whole is no size, and refused. A raster `data:` URL that `layerHttp` resolves passes items 3–5 as a fetched picture does.
6. **Typed errors:** Map all rejections and network errors into `Assets.AssetError`.

### 2.3 HLC Collaborative & Offline-First Board Sync: `@effect-diagram/board/EventLog` (P0-10)

Implements `Board.Persistence` (`PAT-20`) cleanly over Effect's `EventLog` (`EventGroup`, `EventJournal`, `EventLogRemote`):

```ts
export const DiagramEvents: EventGroup.EventGroup<...> // ModelPatched (HLC), LookPatched (HLC), SnapshotCompacted (HLC)

/**
 * Live `Board.Persistence` Layer backed by `effect/eventlog`:
 * - Events carry Hybrid Logical Clock `(hlc, replicaId)` ordering (NOT raw integer versions!), guaranteeing
 *   deterministic total order across concurrent replicas.
 * - Every replica replays in HLC order and re-runs pure `accept` validation so rejected edits are no-ops everywhere.
 * - Client-side rebases pending local mutations on pull (Replicache-style) using Spec 04's formal rebase predicate,
 *   preserving active local drags on non-conflicting parts!
 * - `EventLog.groupCompaction` strictly preserves HLC order of retained entries.
 */
export const layer: Layer.Layer<Board.Persistence, never, EventLog.EventLog>

export const sync: <M>(
  board: Board.Board<M>,
  options: { readonly documentId: string }
) => Effect.Effect<void, never, Scope.Scope | EventLog.EventLog> // dual: `board.pipe(sync(options))` too

/** A document's events compacted (the newest snapshot and every event after it, in HLC order): the log's compaction. */
export const compact: (events: ReadonlyArray<DiagramEvent>) => ReadonlyArray<DiagramEvent>

/** A document's events as the log holds them, in the log's order. */
export const events: (
  documentId: string
) => Effect.Effect<ReadonlyArray<DiagramEvent>, EventJournal.EventJournalError, EventLog.EventLog>
```

A write the log refuses is told on the board's events (`Refused`) and taken back by the board's next pull, as no replica has it; so is one that fails at the journal's commit after the log's handler ran (the sync forgets the event it heard).

### 2.4 Live Hot-Swappable Configuration & Reactive Themes (`LayerRef`, `LayerMap` & `SubscriptionRef`, P1-10)

Cleanly separate **rebuilding host layers** from **live state inside long-lived sessions**:

- **`LayerRef` (`apps/cli --watch`, `apps/docs`):** Rebuilds `effect-diagram.config.ts` / `Png.Rasterizer` layers on invalidate; callers consume via `LayerRef.get` / `contextEffect` (NEVER captured once via `Context.pick`!).
- **Reactive `SubscriptionRef` Services (`Board`, `Stage`, `Motion.Player`):** Live-updating themes (`Look.ThemeService` holding `SubscriptionRef<Look>`) and `Motion.Preferences` (`SubscriptionRef<boolean>`) propagate instantaneously to running boards without tearing them down.
- **`LayerMap`:** Keyed dynamic provider layers (e.g., per-document `EventLog` journal or per-project `Assets` root).

### 2.5 `effect/schema/SchemaJITCompiler` Corpus Benchmark (`bench/measure.ts`)

- A/B benchmark default Schema interpretation vs. `SchemaJITCompiler.enable()` across the 522-diagram corpus (`Data.check`, `Data.salvage`, `Patch.apply`) and cold startup. Adopt in `apps/cli` (+ opt-in `Diagram.enableJit()`) ONLY if corpus throughput improves by $\ge 15\%$ with zero regressions.

### 2.6 OpenTelemetry Export & `effect/Config` Host Knobs in `apps/cli` (`effect/observability/Otlp`)

- Wire `effect/Config` + `ConfigProvider` in `apps/cli` for host runtime knobs (`ED_OTLP_URL`, `ED_WORKERS`, `ED_FFMPEG`, `ED_DEVTOOLS_URL`, `ED_LOG_LEVEL`) cleanly separated from `effect-diagram.config.ts` Layer slots (`PAT-02`).
- Add `--otlp[=url]` flag in `apps/cli/src/host.ts` attaching `Otlp.layerJson` (`OtlpTracer` + `OtlpMetrics`). Library packages under `packages/*` MUST NEVER import `effect/observability/*` or read ambient env vars via `effect/Config`.

## 3. Executable Laws (`EcosystemLaws`)

1. **`assetsHttpSecurityLaw` (P0-11, against local test HTTP server):** Verifies `Assets.layerHttp` rejects (a) disallowed hosts, (b) 302 redirect from an allowed host to `127.0.0.1` / `169.254.169.254`, (c) mislabelled `image/png` containing `<svg>`, (d) streamed body exceeding `maxBytes`, and (e) a 30k × 30k PNG IHDR bomb; and deduplicates concurrent + repeated valid fetches via `RequestResolver.withCache` (1 HTTP hit).
2. **`eventLogHlcConvergenceLaw` (P0-10):** Two `Board` instances provided with `BoardEventLog.layer` over a shared in-memory `EventJournal` making concurrent edits (including fractional `OrderKey` reorders and one `accept`-rejected edit) converge to identical `Equal` models under HLC replay without aborting an active drag on a non-conflicting part, and `groupCompaction` preserves HLC order.
3. **`agUiStreamProtocolLaw`:** Running an `AgUi` turn emits valid AG-UI lifecycle events (`RUN_STARTED` → tool/provisional deltas → `RUN_FINISHED`) with clean error termination.
4. **`hotReloadServiceLaw` (P1-10):** Updating a reactive theme / `Motion.Preferences` `SubscriptionRef` propagates live into an active `Board` without restart; invalidating a `LayerRef` cleanly releases prior layer scopes (`FiberDiagnostics` zero-leak).

## 4. Acceptance Criteria

Ticked at M6 (2026-12-16), each clause linked to what proves it.

- [x] `@effect-diagram/agent/AgUi`, hardened 6-part `Assets.layerHttp`, HLC `@effect-diagram/board/EventLog` (`Board.Persistence`), reactive hot-reload services / `LayerRef`, and `apps/cli --otlp` + `Config` implemented.
  - AG-UI: `agUiStreamProtocolLaw` ([`laws/ecosystem.test.ts`](../packages/effect-diagram/test/laws/ecosystem.test.ts)); a run's events in order, a diagram drawn as it is written, the rounds a run may take, and an earlier run's pictures: [`AgUi.test.ts`](../packages/agent/test/AgUi.test.ts); a story animated, its preview, and a run that ends in `RUN_ERROR`: [`AgUiAnimate.test.ts`](../packages/effect-diagram/test/AgUiAnimate.test.ts).
  - `Assets.layerHttp`: `assetsHttpSecurityLaw` (same file); the addresses checked and handed over, every private form refused, `data:` URLs held to the caps: [`AssetsHttp.test.ts`](../packages/render/test/AssetsHttp.test.ts); the headers read before decoding: [`AssetsSniff.test.ts`](../packages/render/test/AssetsSniff.test.ts).
  - The event log: `eventLogHlcConvergenceLaw` (same file), which fails on replicas that replay by integer version, on a replay that does not ask `accept`, and on a compaction that keeps the log's order ([`laws/mutants.test.ts`](../packages/effect-diagram/test/laws/mutants.test.ts)); two boards, undo, a refused write, and a write that fails at the journal's commit: [`board/eventLog.test.ts`](../packages/effect-diagram/test/board/eventLog.test.ts).
  - Live services and `LayerRef`: `hotReloadServiceLaw` (same file: a theme set while a board runs is the board's look with no restart; an invalidated `LayerRef` releases its build, builds afresh and leaves no fiber). The law sets no `Motion.Preferences`: that they follow the page's reduced-motion query as it flips is [`stage/browser.test.ts`](../packages/board/test/stage/browser.test.ts)'s; `--watch` on a `LayerRef`: [`apps/cli/test/Watch.test.ts`](../apps/cli/test/Watch.test.ts). §2.4's `apps/docs` reload: the preview's `--watch` keeps its build in a `LayerRef` ([`apps/docs/test/watch.test.ts`](../apps/docs/test/watch.test.ts), M6).
  - `--otlp` and the knobs read through `Config`: [`apps/cli/test/Bin.test.ts`](../apps/cli/test/Bin.test.ts). The knobs carry §2.6's names, `ED_OTLP_URL`, `ED_WORKERS` and `ED_FFMPEG`, and two more in the same form, `ED_DEVTOOLS_URL` and `ED_LOG_LEVEL` (M6); the old `EFFECT_DIAGRAM_*` names set nothing.
- [x] `SchemaJITCompiler` A/B benchmark recorded in `bench/` with clear adopt-or-keep decision.
  - [`docs/archive/jit.md`](../docs/archive/jit.md): keep the interpreter. The warm gain is about 13%, under the 15% bar, and one document read in a fresh process gets slower. Nothing imports the JIT, and its probe scripts are deleted.
- [x] All 4 `EcosystemLaws` pass under `@effect/vitest` + `FiberDiagnostics`; zero platform or observability imports leak into `packages/*`.
  - The four laws, and `encoderSwapLaw` under every rasterizer: [`laws/ecosystem.test.ts`](../packages/effect-diagram/test/laws/ecosystem.test.ts). They are on a path of their own, `effect-diagram/testing/Ecosystem`, as they expose `effect/eventlog` (M6). The sheet's bad-usage matrix: [`types/ecosystem.type.test.ts`](../packages/effect-diagram/test/types/ecosystem.type.test.ts).
  - No platform import, global or dependency under `packages/`: [`architecture/boundary.test.ts`](../packages/effect-diagram/test/architecture/boundary.test.ts). No `effect/observability/*`, `effect/Config` or `effect/ConfigProvider` import under `packages/*/src`: [`architecture/observability.test.ts`](../packages/effect-diagram/test/architecture/observability.test.ts).
