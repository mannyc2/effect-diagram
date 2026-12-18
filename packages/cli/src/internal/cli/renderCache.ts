/**
 * Where a host may keep what `draw` drew from one run of the command to the next. The library holds no store and
 * reads no environment: it asks the host for a `RenderCache` (`Effect.serviceOption`, PAT-03), hands it what was asked
 * for and the drawing not yet run, and draws as ever where there is none. The bin's (`apps/cli/src/cache.ts`) keeps
 * files in the folder `--cache-dir` or `ED_CACHE_DIR` names.
 */
import * as Agent from "@effect-diagram/agent/Agent"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { Loaded } from "./cliTypes.ts"

/** What to draw, and the folder `--cache-dir` names, when it names one. */
export interface CacheRequest {
  readonly params: Agent.DrawParams
  readonly dir: Option.Option<string>
}

/**
 * The host's store: the answer it kept for the same request, else what `drawn` answers, kept when it can be. It never
 * fails. The module is no entry of the package, so a host provides it by its key, as the bin does.
 */
export class RenderCache extends /*#__PURE__*/ Context.Service<RenderCache, {
  readonly draw: <R>(
    request: CacheRequest,
    drawn: Effect.Effect<Agent.DrawResult, never, R>
  ) => Effect.Effect<Agent.DrawResult, never, R>
}>()("effect-diagram/Cli/RenderCache") {}

/** Whether an answer is a picture, the one kind kept: the scene, the parts and the words are drawn each time. */
const isPicture = (params: Agent.DrawParams): boolean =>
  params.as === undefined || params.as === "png" || params.as === "svg"

/**
 * `Agent.draw` through the host's `RenderCache`, unless `use` is false. A config file's layers (faces, pictures, a
 * rasterizer, engines, types) decide what is drawn and have no content to name them by, so under a config that fills a
 * slot everything is drawn afresh.
 */
export const drawCached = /*#__PURE__*/ Effect.fnUntraced(function*(request: CacheRequest, use: boolean) {
  const drawn = Agent.draw(request.params)
  if (!use || !isPicture(request.params)) return yield* drawn
  const configured = Option.exists(yield* Effect.serviceOption(Loaded), (loaded) => loaded.slots.length > 0)
  const cache = yield* Effect.serviceOption(RenderCache)
  return yield* configured || Option.isNone(cache) ? drawn : cache.value.draw(request, drawn)
})
