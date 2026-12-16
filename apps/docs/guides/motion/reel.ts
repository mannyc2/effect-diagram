// A story of two steps, scripted as a timeline, audited, and filmed through whatever encoder the host provides.
import * as Frames from "effect-diagram/Frames"
import * as Motion from "effect-diagram/Motion"
import * as Story from "effect-diagram/Story"
import { Flowchart, type Model_ } from "effect-diagram/types/flowchart"
import * as Video from "effect-diagram/Video"
import * as Viewport from "effect-diagram/Viewport"
import * as Effect from "effect/Effect"

const base: Model_ = {
  layout: { direction: "LR" },
  nodes: [{ id: "web", label: "Web" }, { id: "api", label: "API" }, { id: "mail", label: "Mailer" }],
  edges: [{ id: "call", from: "web", to: "api", label: "POST" }, { id: "send", from: "api", to: "mail", label: "Send" }]
}

// A story holds one diagram at several moments. A step is a change to the step before it (the first, to the base),
// and its drawing starts from that step's, so what the change leaves alone stays where it was.
export const story = Story.make(Flowchart, base).pipe(
  Story.step("queue", (m: Model_): Model_ => ({
    ...m,
    nodes: [...m.nodes, { id: "queue", label: "Queue" }],
    edges: [...m.edges, { id: "defer", from: "api", to: "queue", label: "Later" }]
  }))
)

// `Story.drawAll` draws every entry in order. `Motion.gen` writes a timeline as a generator: each clip yielded (with
// `yield*`, as in `Effect.gen`) plays after the one before, unless the cursor `m` gives it a place of its own.
export const timeline = Effect.gen(function*() {
  const [before, after] = yield* Story.drawAll(story)
  if (before === undefined || after === undefined) return yield* Effect.die("the story draws two entries")
  // A part of the model, by its collection and id: what a camera frames and an emphasis marks.
  const [web, api, mail] = [
    Flowchart.part("nodes", "web"),
    Flowchart.part("nodes", "api"),
    Flowchart.part("nodes", "mail")
  ]

  return Motion.gen(function*(m) {
    yield* Motion.show(before.prepared)
    yield* Motion.camera({ focus: [web, api, mail], duration: "600 millis" })
    // With the clip before, 200 ms after its start: the frame is drawn round `api` from 200 to 600.
    yield* m.withPrev(Motion.circumscribe(api, { duration: "400 millis" }), "200 millis")
    // A morph's options are a transition's. `contrast` keeps a text that both drawings have at 4.5:1 or more against
    // the fill under it while its colours blend. A text only one of them has, as `queue`'s label here, is not held:
    // it fades in from nothing.
    yield* Motion.morph(before.prepared, after.prepared, {
      duration: "900 millis",
      contrast: { min: 4.5, policy: "hold" }
    })
    yield* Motion.camera("reset", { duration: "500 millis" })
    yield* Motion.hold("600 millis")
  }).pipe(
    // Every frame takes the viewport's size, and a camera frames into its safe box.
    Motion.inViewport(Viewport.landscape())
  )
})

// The audit reads the timeline as it will be filmed: text a camera shrinks under `minText` px, or pushes outside the
// safe area. A timeline is plain data, so this needs no rasterizer and no clock.
export const findings = (minText: number) => Effect.map(timeline, (reel) => Motion.audit(reel, { fps: 30, minText }))

// Filmed: audited first, then each frame drawn once, in order, and handed to the `Video.Encoder` in context. The
// program names no encoder and no rasterizer: its entry point provides `Layers.render` and an encoder (a host
// ffmpeg's, a page WebCodecs', a test one that counts).
export const film = (out: string, fps = 30) =>
  Effect.gen(function*() {
    const reel = yield* timeline
    const found = Motion.audit(reel, { fps, minText: 14 })
    if (found.length > 0) return yield* Effect.fail(found)
    return yield* Frames.stream(reel, { fps }).pipe(
      Video.encode({ format: "mp4", fps, width: 1920, height: 1080, out })
    )
  })
