/**
 * The page's scroll as an actor (DESIGN-3 §14): its state is how far the page has scrolled, a `Scrolled` fact the
 * scroll that shows its part where the scroller is told to rest it, and its move a scroll along its curve, for longer
 * the farther it goes. The actors on the page ride it; the camera crops the frame where it has scrolled to.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { curveOf, lerp } from "./curve.ts"
import { BLEND_LENGTH } from "./manner.ts"
import type { Join } from "./mixTypes.ts"
import { type Actor, Fact, UnknownFact, UnknownPart } from "./scriptTypes.ts"
import { type Box, Stage } from "./stageTypes.ts"
import { moveTo, ms, partBox, positive } from "./view.ts"
import type { ScrollerOptions } from "./viewTypes.ts"

/** Where a part comes to rest when the page scrolls to show it. */
const scrollTo = (
  align: NonNullable<ScrollerOptions["align"]>,
  box: Box,
  scroll: number,
  frame: number,
  margin: number
) => {
  switch (align) {
    case "start":
      return box.y - margin
    case "center":
      return box.y + box.height / 2 - frame / 2
    case "end":
      return box.y + box.height + margin - frame
    case "nearest":
      return box.y - margin < scroll
        ? box.y - margin
        : box.y + box.height + margin > scroll + frame
        ? box.y + box.height + margin - frame
        : scroll
  }
}

/**
 * The page's scroll as an actor: its state is how far the page has scrolled (px from its top), a `Scrolled` fact the
 * scroll that shows its part, and its move a scroll along its curve, for longer the farther it goes.
 */
export const scroller = (options?: ScrollerOptions): Actor<number> => {
  const align = options?.align ?? "start"
  const margin = options?.margin ?? 0
  const most = options?.most ?? Infinity
  const base = options?.pace?.base === undefined ? BLEND_LENGTH : ms(options.pace.base)
  const speed = positive(options?.pace?.speed, 1500)
  const ease = curveOf(options?.pace?.curve, 1000)
  const join: Join<number> = {
    carries: false,
    at: (from, to, p) => Effect.succeed(p.share >= 1 ? to : p.share <= 0 ? from : lerp(from, to, ease(p.share)))
  }
  return {
    name: "scroll",
    state: Schema.Finite,
    facts: Fact,
    update: (scroll, fact) =>
      fact._tag !== "Scrolled"
        ? Effect.fail(new UnknownFact({ fact: fact._tag }))
        : Effect.gen(function*() {
          const snapshot = yield* (yield* Stage).now
          const box = partBox(snapshot, fact.to)
          if (Option.isNone(box)) return yield* new UnknownPart({ part: fact.to })
          const to = scrollTo(align, box.value, scroll, snapshot.view.height, margin)
          return Number.clamp(to, { minimum: 0, maximum: most })
        }),
    manner: (from, to, room) => moveTo(from, to, room, from === to, base + (1000 * Math.abs(to - from)) / speed, join),
    draw: () => Effect.succeed(Scene.empty(0, 0))
  }
}

/** The page at its top: a scroll's first state. */
export const top = 0
