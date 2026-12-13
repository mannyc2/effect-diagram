# Module Curation Sheet 05: Phase 5 — Ecosystem Integrations (`Agent`, `Agent/AgUi`, Hardened `Assets.layerHttp`, HLC `Board/EventLog`, `apps/cli` Host Adapters)

- **Governs:** Phase 5 ([specs/07-ecosystem-integrations.md](../07-ecosystem-integrations.md)) — Layer 5 opt-in
  integrations & host runtime boundaries
- **Audits:** [packages/agent/etc/agent.api.md](../../packages/agent/etc/agent.api.md) (43 v1 exports) plus new
  subpaths (`Agent/AgUi`, `Assets.layerHttp`, `Board/EventLog`, `apps/cli` host layers)
- **Conforms to:** [docs/api-design.md](../../docs/api-design.md) (`API-01`–`API-10`) &
  [docs/patterns.md](../../docs/patterns.md) (`PAT-01`–`PAT-20`)
- **Status:** Ready for Review & Type-First Stubbing (`packages/effect-diagram/test/types/ecosystem.type.test.ts`)

---

## 1. Mental Model & Non-Goals

Phase 5 wires `effect-diagram` into the broader Effect 4.2.1 ecosystem strictly through **tree-shakeable Tier-B subpath
exports and swappable `Layer`s** (`PAT-20`, `API-09`):

- **`@effect-diagram/agent` (`Agent` & subpath `Agent/AgUi`):**
  - Schema-first agent verbs (`guide`, `check`, `draw`, `edit`, `diff`, `moves`, plus new **`animate`**) served
    uniformly over `RpcGroup`, `effect/ai/Toolkit`, MCP (`mcpHttp`/`mcpStdio`), and streaming AG-UI (`Agent/AgUi`).
  - Fixes `agent/refs.ts:20` module-global `storeSeq` to a deterministic per-store counter inside each `Refs` instance
    (`PAT-19`).
- **Hardened `@effect-diagram/render/Assets` (`layerHttp`):**
  - Opt-in HTTP/HTTPS image provider backed by `HttpClient` + `RequestResolver.withCache`, enforcing the mandatory
    6-part security contract (per-hop redirect `allow` re-check, DNS/IP pinning against private/loopback/link-local
    ranges, magic-byte allowlist rejecting SVG XSS, streaming `maxBytes`, pre-decode `maxPixels` IHDR/SOF check, typed
    `AssetError`).
- **HLC Collaborative `@effect-diagram/board/EventLog`:**
  - Implements `Board.Persistence` over `effect/eventlog` (`EventGroup`, `EventJournal`, `EventLogRemote`) ordered by
    Hybrid Logical Clock `(hlc, replicaId)` rather than integer versions, replaying pure `accept` deterministically and
    rebasing active local drags without aborting non-conflicting gestures.
- **Host-Only Platform Adapters (`apps/cli` & `apps/docs`):**
  - Owns `Video.layerFfmpeg` (`effect/process/ChildProcess`), `effect/Config` (`ED_OTLP_URL`, `ED_WORKERS`, `ED_FFMPEG`),
    `Otlp.layerJson` (`--otlp`), and `LayerRef`/`LayerMap` config hot-reload.
- **Explicit Non-Goals:**
  - Zero `effect/observability/*`, `effect/Config` ambient env reads, `node:*`, `bun:*`, or `@effect/platform-*` imports
    anywhere inside `packages/*` (`LAY-08`).
  - None of these modules are re-exported from the root barrel `packages/effect-diagram/src/index.ts` (`API-09` Tier B).

---

## 2. Complete Diff Audit Against `packages/agent/etc/agent.api.md` (43 v1 Exports)

| v1 Export (`Agent.*`)                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Cross-Repo Usage                               | Disposition            | v2 Contract / Rationale                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `guide`, `check`, `draw`, `edit`, `diff`, `moves`, `GuideParams`/`Result`, `CheckParams`/`Result`, `DrawParams`/`Result`, `EditParams`/`Result`, `DiffParams`/`Result`, `MovesParams`/`Result`, `Input`, `Reply`, `Verb`, `Verbs`, `Tools`, `VerbTool`, `descriptions`, `handlers`, `toolkit`, `toolkitLayer`, `instructions`, `skill`, `mcp`, `mcpHttp`, `mcpStdio`, `McpOptions`, `Requirements`, `capabilities`, `describeCapabilities`, `Capabilities`, `Capability` | `cli`, `docs`, `testing`, `effect-diagram`     | **Keep & Upgrade**     | Add `"animate"` to `Verb` & `Verbs` (`AnimateParams`, `AnimateResult`, `animate`); add `"video"` to `Capability["id"]`; add complete TSDoc to all verb Schemas & functions (zero `// (undocumented)`).                                                      |
| `Refs`, `RefId`, `RefsOptions`, `refs`                                                                                                                                                                                                                                                                                                                                                                                                                                   | `cli`, `testing`, `docs`, `effect-diagram-cli` | **Upgrade (`PAT-19`)** | Replace process-global `storeSeq` counter (`agent/refs.ts:20`) with a deterministic per-store counter so independent `Refs` layers produce identical deterministic `RefId`s in tests and concurrent HTTP sessions.                                          |
| _(new)_                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | —                                              | **Add**                | `AnimateParams`, `AnimateResult`, `animate`; subpath **`@effect-diagram/agent/AgUi`**; **`Assets.layerHttp`** (in `@effect-diagram/render/Assets`); subpath **`@effect-diagram/board/EventLog`**; `apps/cli` **`Video.layerFfmpeg`** + `--otlp` + `Config`. |

---

## 3. Complete Public Surface (Zero `...` Ellipses, `API-01` Sections 1–6)

### 3.1 `@effect-diagram/agent` Additions (`animate` Verb) & Subpath `@effect-diagram/agent/AgUi`

```ts
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Signal from "@effect-diagram/motion/Signal"
import type * as LanguageModel from "effect/ai/LanguageModel"
import type * as Effect from "effect/Effect"
import type * as Schema from "effect/Schema"
import type * as Stream from "effect/Stream"
import type * as Agent from "./Agent.ts"

// ── New `animate` Verb on `@effect-diagram/agent/Agent` ──────────────────────

export interface AnimateParams {
  /** Base diagram (`{ type, model }`, Mermaid string, or `{ ref }`) or sequence of `Story` steps. */
  readonly diagram: Agent.Input
  /** Declarative animation spec validated against `Motion.SpecSchema`. */
  readonly motion: unknown
  /** Audit frame rate (default `30`). */
  readonly fps?: Signal.Fps | undefined
  /** Minimum legible text floor for `Motion.audit` (default `12` px). */
  readonly minText?: number | undefined
  /** Output format (`"audit"` reports findings only; `"frames"` returns keyframe SVGs/PNGs). */
  readonly as?: "audit" | "frames" | undefined
}

export interface AnimateResult {
  readonly ok: boolean
  readonly durationMs: number
  readonly findings: ReadonlyArray<
    {
      readonly startMs: number
      readonly endMs: number
      readonly clipId?: string | undefined
      readonly problem: Problem.Problem
    }
  >
  readonly summary: string
  readonly ref?: Agent.RefId | undefined
}

export const AnimateParams: Schema.Codec<AnimateParams, unknown>
export const AnimateResult: Schema.Codec<AnimateResult, unknown>
/** Compile, audit, and optionally render an agent-authored animation spec (`Effect.fn("effect-diagram/Agent/animate")`). */
export const animate: (params: AnimateParams) => Effect.Effect<AnimateResult, never, Agent.Requirements>

// ── Subpath `@effect-diagram/agent/AgUi` (`effect/ai/AgUi`, Tier B) ──────────

export declare namespace AgUi {
  export interface AgUiOptions {
    /** Which agent verbs to expose to the model (default: `["guide", "check", "draw", "edit", "animate"]`). */
    readonly verbs?: ReadonlyArray<Agent.Verb> | undefined
    /** Emit incremental `Diagram.prefixes` provisional scenes while the LLM streams model JSON (default `true`). */
    readonly streamProvisional?: boolean | undefined
    /** Optional system instructions appended after `Agent.instructions`. */
    readonly system?: string | undefined
  }

  export type AgUiEvent =
    | { readonly _tag: "RUN_STARTED"; readonly runId: string }
    | {
      readonly _tag: "PROVISIONAL_SCENE"
      readonly runId: string
      readonly svg: string
      readonly problems: ReadonlyArray<Problem.Problem>
    }
    | { readonly _tag: "TOOL_CALL_RESULT"; readonly runId: string; readonly verb: Agent.Verb; readonly summary: string }
    | { readonly _tag: "TEXT_DELTA"; readonly runId: string; readonly delta: string }
    | { readonly _tag: "RUN_FINISHED"; readonly runId: string; readonly ref?: Agent.RefId | undefined }
    | { readonly _tag: "RUN_ERROR"; readonly runId: string; readonly message: string }

  export interface AgUiHandler {
    readonly stream: (
      input: { readonly runId: string; readonly prompt: string; readonly ref?: Agent.RefId | undefined }
    ) => Stream.Stream<AgUiEvent>
  }

  /** Build a provider-agnostic AG-UI streaming handler over any `LanguageModel` (`Effect.fn`). */
  export const handler: (
    options?: AgUiOptions
  ) => Effect.Effect<AgUiHandler, never, Agent.Requirements | LanguageModel.LanguageModel>
}
```

### 3.2 Hardened Remote Assets: `Assets.layerHttp` (`@effect-diagram/render/Assets`, P0-11)

```ts
import type * as Assets from "@effect-diagram/render/Assets"
import type * as Duration from "effect/Duration"
import type * as Effect from "effect/Effect"
import type * as HttpClient from "effect/http/HttpClient"
import type * as Layer from "effect/Layer"
import type * as Schedule from "effect/Schedule"

/** Mandatory security & caching configuration for `Assets.layerHttp` (`Spec 07 §2.2`). */
export interface HttpAssetsOptions {
  /** REQUIRED URL allowlist predicate — re-checked on EVERY manual redirect hop (SSRF protection). */
  readonly allow: (url: URL) => boolean
  /** Maximum manual redirect hops (default `5`, strictly capped `<= 10`). */
  readonly maxRedirects?: number | undefined
  /** Streaming response byte cap enforced while reading chunks, never trusting `Content-Length` (default `20 * 1024 * 1024`). */
  readonly maxBytes?: number | undefined
  /** Maximum decoded pixels checked from PNG IHDR / JPEG SOF / GIF / WebP headers BEFORE decoding (default `64_000_000`). */
  readonly maxPixels?: number | undefined
  /** Per-request timeout (default `"10 seconds"`). */
  readonly timeout?: Duration.Input | undefined
  /** Retry schedule for transient network/5xx errors (default: 2 exponential retries). */
  readonly retry?: Schedule.Schedule<unknown, unknown> | undefined
  /** Cross-frame `RequestResolver.withCache` entry capacity (default `128`). */
  readonly cacheCapacity?: number | undefined
  /** Optional custom DNS resolver hook for IP pinning & deterministic SSRF tests. */
  readonly resolveHost?: ((hostname: string) => Effect.Effect<ReadonlyArray<string>, Assets.AssetError>) | undefined
}

/**
 * Hardened remote image provider (`PAT-20`):
 * 1. Manual redirect verification (`allow(nextUrl)` on every 3xx hop),
 * 2. DNS resolution + IP pinning rejecting loopback, link-local, RFC 1918, and ULA ranges,
 * 3. Magic-byte allowlist (`PNG`, `JPEG`, `GIF`, `WebP`) explicitly rejecting SVG/XML payloads,
 * 4. Streaming `maxBytes` enforcement,
 * 5. Pre-decode `maxPixels` header check,
 * 6. `RequestResolver.withCache` cross-frame deduplication.
 */
export const layerHttp: (options: HttpAssetsOptions) => Layer.Layer<Assets.Assets, never, HttpClient.HttpClient>
```

### 3.3 HLC Collaborative Board Sync: `@effect-diagram/board/EventLog` (P0-10)

```ts
import type * as Patch from "@effect-diagram/doc/Patch"
import type * as Effect from "effect/Effect"
import type * as EventGroup from "effect/eventlog/EventGroup"
import type * as EventLog from "effect/eventlog/EventLog"
import type * as Layer from "effect/Layer"
import type * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import type * as Board from "./Board.ts"

export const HlcSchema: Schema.Codec<Board.Hlc>

/** EventLog event group carrying HLC-ordered model/look patches and compacted snapshots. */
export const DiagramEvents: EventGroup.EventGroup<
  | EventGroup.Event<
    "ModelPatched",
    { readonly documentId: string; readonly hlc: Board.Hlc; readonly patch: Patch.Patch },
    never
  >
  | EventGroup.Event<
    "LookPatched",
    { readonly documentId: string; readonly hlc: Board.Hlc; readonly patch: Patch.Patch },
    never
  >
  | EventGroup.Event<
    "SnapshotCompacted",
    { readonly documentId: string; readonly hlc: Board.Hlc; readonly snapshot: unknown },
    never
  >
>

/** Live `Board.Persistence` Layer backed by `effect/eventlog` with deterministic HLC replay and drag-preserving rebase. */
export const layer: Layer.Layer<Board.Persistence, never, EventLog.EventLog>

/** Attach scoped live bi-directional EventLog synchronization to an active `Board<M>` (`dual`). */
export const sync: {
  (
    options: { readonly documentId: string }
  ): <M>(self: Board.Board<M>) => Effect.Effect<void, never, Scope.Scope | EventLog.EventLog>
  <M>(
    self: Board.Board<M>,
    options: { readonly documentId: string }
  ): Effect.Effect<void, never, Scope.Scope | EventLog.EventLog>
}
```

### 3.4 Host-Only Adapters (`apps/cli` — Never Under `packages/*`)

```ts
import type * as Video from "@effect-diagram/render/Video"
import type * as Config from "effect/Config"
import type * as Layer from "effect/Layer"

/** Host runtime configuration loaded strictly via `effect/Config` in `apps/cli` (never in library packages). */
export interface HostEnvConfig {
  readonly otlpUrl: string | undefined
  readonly workers: number | undefined
  readonly ffmpegPath: string
}
export const hostEnvConfig: Config.Config<HostEnvConfig>

/** FFmpeg `Video.Encoder` Layer (`apps/cli` only, spawns `ffmpeg` via `effect/process/ChildProcess`). */
export const layerFfmpeg: (options?: { readonly executable?: string | undefined }) => Video.EncoderLayer

/** OpenTelemetry JSON tracer + metrics exporter enabled strictly by `apps/cli --otlp[=url]`. */
export const layerOtlp: (url: string) => Layer.Layer<never>
```

---

## 4. Compile-Time Bad-Usage Matrix (`packages/effect-diagram/test/types/ecosystem.type.test.ts`)

| #      | Assertion (`@ts-expect-error` / `expectTypeOf`)                                  | Proves                                                                                                 |
| ------ | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| **E1** | `Assets.layerHttp({})` (missing required `allow` predicate)                      | SSRF allowlist cannot be accidentally omitted (`P0-11`).                                               |
| **E2** | `BoardEventLog.sync(board, { documentId: "doc-1" })` run without `Effect.scoped` | `sync` requires `Scope.Scope` in `R` (clean teardown).                                                 |
| **E3** | `import { AgUi, EventLog } from "effect-diagram"` (from root barrel)             | Tier-B integrations stay strictly on deep subpaths (`API-09`).                                         |
| **E4** | `AgUi.handler()` inferred `R`                                                    | `expectTypeOf` confirms `R = Agent.Requirements \| LanguageModel.LanguageModel` (zero vendor lock-in). |

---

## 5. Four-Lens Adversarial Review Checklist

- [x] **Effect Maintainer:** Zero `observability/*`, `Config`, or platform imports inside `packages/*` (`LAY-08`);
      `EventLog` uses HLC `(hlc, replicaId)` rather than integer versions; `Assets.layerHttp` composes `HttpClient` +
      `Schedule` + `RequestResolver.withCache`; `Agent.Refs` removes process-global `storeSeq`.
- [x] **First-Time Author:** Adding remote images, collaborative sync, or streaming AG-UI is a single `.pipe(Effect.provide(...))`
      layer swap without touching any core diagram or board code.
- [x] **Extender / Provider Author:** Every integration implements a Layer 4 service contract (`Assets.Assets`,
      `Board.Persistence`, `Video.Encoder`, `LanguageModel.LanguageModel`) cleanly separable from core bundles.
- [x] **AI Agent / LLM Author:** `Agent.animate` exposes `Motion.SpecSchema` + `Motion.audit` directly over MCP/Toolkit/AG-UI
      so agents verify legibility and temporal integrity without eyeballing video frames.
