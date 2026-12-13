/** The presets a host offers by name (`Motion.Presets`): read by a player and by timelines built with them. */
import type * as Look from "@effect-diagram/scene/Look"
import * as Context from "effect/Context"

/** Presets a host offers by name: what `Motion.register` adds, for players and the timelines built with them. */
export interface Registry {
  readonly presets: Readonly<Record<string, Look.PosePreset>>
}

/** Empty by default: the built-in presets need no registry. */
export class Presets extends /*#__PURE__*/ Context.Reference<Registry>("effect-diagram/Motion/Presets", {
  defaultValue: () => ({ presets: {} })
}) {}
