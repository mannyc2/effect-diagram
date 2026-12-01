/**
 * A score played on an Effect UI page by either clock: on the screen's frames (Play), or on the page's scroll.
 */
import { Subscription, UiSchema } from "@effect/ui"
import { Html, HtmlSubscription } from "@effect/ui/html"
import { Schema, Stream } from "effect"
import { Marks } from "effect-diagram/ui"
import { Paint } from "effect-diagram"
import { type Cue, Score } from "effect-diagram/score"
import { Flowchart } from "effect-diagram/types"
import { LABEL_FLOW } from "../frameworks/figures.ts"

const WORDS: Cue.Words = {
  L1: [["A", 0, 200], ["label", 200, 600], ["is", 600, 750], ["printed.", 750, 1300]],
  L2: [["The", 2000, 2150], ["plant", 2150, 2550], ["scans", 2550, 3050], ["it", 3050, 3200], ["first.", 3200, 3700]],
  L3: [["Then", 4000, 4300], ["its", 4300, 4450], ["postage", 4450, 4950], ["is", 4950, 5100], ["checked.", 5100, 5700]]
}

export const SCORE = Score.make(
  "flowchart",
  LABEL_FLOW,
  [
    { _tag: "Pin", at: { line: "L1", word: "printed" }, part: "node:printed" },
    { _tag: "Pin", at: { line: "L2", word: "scans" }, part: "node:scanned" },
    { _tag: "Edit", at: { line: "L3", word: "checked" }, patch: [{ op: "replace", path: "/nodes/2/label", value: "Postage checked, paid" }] }
  ],
  { words: WORDS, duration: 6500 }
)

const TIMELINE = Score.resolve(Flowchart, SCORE)

const LINES = Object.entries(WORDS)
  .map(([id, words]) => ({ id, text: words.map(([word]) => word).join(" "), start: words[0]?.[1] ?? 0 }))
  .sort((a, b) => a.start - b.start)

export const timeAt = (at: number): number => {
  const index = Math.max(0, Math.floor(at))
  const line = LINES[index]
  if (line === undefined) return TIMELINE.duration
  const end = LINES[index + 1]?.start ?? TIMELINE.duration
  return line.start + (Math.max(0, at) - index) * (end - line.start)
}

export const Message = UiSchema.TaggedEnum({
  PressedPlay: {},
  Ticked: { deltaTime: Schema.Finite },
  Scrolled: { at: Schema.Finite }
})

const svgOf = (frame: Score.Frame): Paint.Element => ({
  tag: "svg",
  attrs: {
    class: "ed-score",
    role: "img",
    "aria-label": SCORE.model.title ?? "",
    viewBox: `${frame.view.x} ${frame.view.y} ${frame.view.width} ${frame.view.height}`
  },
  children: Paint.marks(frame.picture)
})

export const ScoreOnScroll = Html.component({
  name: "ScoreOnScroll",
  model: Schema.Struct({ ms: Schema.Finite, isPlaying: Schema.Boolean }),
  message: Message
}).make({
  init: () => ({ ms: 0, isPlaying: false }),
  update: {
    PressedPlay: ($) => $.evolve({ ms: (ms) => (ms >= TIMELINE.duration ? 0 : ms), isPlaying: () => true }),
    Ticked: ($, { deltaTime }) => {
      if (!$.model.isPlaying) return $.model
      const ms = Math.min(TIMELINE.duration, $.model.ms + deltaTime)
      return $.set({ ms, isPlaying: ms < TIMELINE.duration })
    },
    Scrolled: ($, { at }) => $.set({ ms: timeAt(at), isPlaying: false })
  },
  subscriptions: ({ model }) => [
    model.isPlaying && HtmlSubscription.onAnimationFrame((deltaTime) => Message.Ticked({ deltaTime })),
    Subscription.make("Scroll", "window", () =>
      Stream.map(Stream.fromEventListener(window, "scroll", { passive: true }), () => Message.Scrolled({ at: window.scrollY / window.innerHeight }))
    )
  ],
  view: (h, model) =>
    h.div.class("guide").children(
      h.figure.class("guide-figure").children(
        Marks.toView(svgOf(Score.frame(TIMELINE, model.ms)), h),
        h.button.class("play").attr("aria-pressed", String(model.isPlaying)).on("click", Message.PressedPlay()).children("Play")
      ),
      ...LINES.map((line) => h.p.key(line.id).class("guide-line").attr("data-line", line.id).children(line.text))
    )
})
