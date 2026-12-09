/**
 * Hydrates every place a page left for an island of one name: the island's root markup is inside the place, and the
 * state the server rendered it with is in `<script type="application/json" id="<place>-state">`.
 */
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import type { Renderer } from "effect/ui"

const parse = Schema.decodeResult(Schema.fromJsonString(Schema.Unknown))

/** The JSON in the script with this id, or undefined. */
export const json = (id: string): unknown => {
  const text = document.getElementById(id)?.textContent
  return text === undefined || text === null || text === "" ? undefined : Result.getOrThrow(parse(text))
}

export const each = (name: string, hydrate: (place: HTMLElement, state: Renderer.State) => void): void => {
  for (const place of document.querySelectorAll<HTMLElement>(`[data-island="${name}"]`)) {
    const state = json(`${place.id}-state`)
    // oxlint-disable-next-line typescript/consistent-type-assertions -- the server wrote it with serializeState
    if (state !== undefined) hydrate(place, state as Renderer.State)
  }
}
