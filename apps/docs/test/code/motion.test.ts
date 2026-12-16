/**
 * The motion examples: transitions between two drawings, timelines played by time, scroll or a stream, and morphs
 * from one type into another, each moving what its story says and ending on its last drawing.
 */
import { expect } from "@effect/vitest"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as morph from "../../examples/code/morph-bars-pie-donut.ts"
import * as toLanes from "../../examples/code/morph-flowchart-to-swimlane.ts"
import * as ceremoniesMorph from "../../examples/code/morph-sequence-ceremonies.ts"
import * as edit from "../../examples/code/motion-edit-plays.ts"
import * as reduced from "../../examples/code/motion-reduced.ts"
import * as scrollScore from "../../examples/code/motion-scroll-score.ts"
import * as streaming from "../../examples/code/motion-streaming-model.ts"
import * as video from "../../examples/code/motion-video-frames.ts"
import { register } from "./checks.ts"

interface Point {
  readonly x: number
  readonly y: number
}

/** Where a mark is drawn, by its id. */
const markBox = (scene: Scene.Scene, id: string) =>
  Array.findFirst(scene.marks, (m) => m.id === id).pipe(Option.map((m) => Scene.bounds([m])), Option.getOrUndefined)

/** Where a part is drawn. */
const partBox = (scene: Scene.Scene, part: string) =>
  Array.findFirst(Scene.parts(scene), (p) => p.part === part).pipe(Option.map((p) => p.box), Option.getOrUndefined)

/** A point partway through a move lies between the move's two ends, to half a pixel. */
const expectBetween = (now: Point, from: Point, to: Point, label: string): void => {
  for (const k of ["x", "y"] as const) {
    expect(now[k], label).toBeGreaterThanOrEqual(Math.min(from[k], to[k]) - 0.5)
    expect(now[k], label).toBeLessThanOrEqual(Math.max(from[k], to[k]) + 0.5)
  }
}

register("motion", {
  "morph-flowchart-to-swimlane": Effect.sync(() => {
    // Every step and arrow is the same part in both drawings and only the lanes come in; halfway, each step lies
    // between its two places.
    const { came, kept, went } = toLanes.pairs(toLanes.from, toLanes.to)
    expect([kept.length, came, went]).toEqual([11, ["groups/maintainer", "groups/workflow"], []])
    const mid = toLanes.transition.at(toLanes.transition.durationMs / 2)
    for (const id of Array.filter(kept, (p) => String.startsWith(p, "nodes/"))) {
      const a = markBox(toLanes.from, id)
      const m = markBox(mid, id)
      const b = markBox(toLanes.to, id)
      if (a === undefined || m === undefined || b === undefined) throw new Error(`${id} is not drawn`)
      expectBetween(m, a, b, id)
    }
    expect(toLanes.transition.at(toLanes.transition.duration)).toBe(toLanes.to)
  }),
  "morph-sequence-ceremonies": Effect.sync(() => {
    // The four parties and the six messages pair; only notes come or go.
    const { came, kept, went } = ceremoniesMorph.pairs(ceremoniesMorph.from, ceremoniesMorph.to)
    expect(Array.filter(kept, (p) => String.startsWith(p, "participants/"))).toHaveLength(4)
    expect(Array.filter(kept, (p) => String.includes(p, "->"))).toHaveLength(6)
    expect(Array.every([...came, ...went], (p) => /^steps\/#\d+$/.test(p))).toBe(true)
    expect(ceremoniesMorph.transition.at(ceremoniesMorph.transition.duration)).toBe(ceremoniesMorph.to)
  }),
  "motion-scroll-score": Effect.map(
    Stream.runCollect(scrollScore.byScroll(Stream.fromIterable([0, 0.25, 0.5, 0.75, 1]))),
    (scenes) => {
      // Scrolled from the top to the bottom, the walk's arrows grow in one after another, the camera on each step,
      // and at the bottom the camera holds the whole drawing again.
      const grown = (s: Scene.Scene) =>
        Array.filter(scrollScore.arrows, (a) => Array.some(s.marks, (m) => m.id === a)).length
      expect(Array.map(scenes, grown)).toEqual([0, 1, 3, 4, 5])
      // The camera is one map on the scene; the drawing's own marks never move.
      expect(Array.map(scenes, (s) => s.camera !== undefined)).toEqual([false, true, true, true, false])
    }
  ),
  "motion-video-frames": Effect.gen(function*() {
    // At 30 fps every frame of the score, at both sizes: the first shows no part yet, the last all of them, and the
    // last written as a PNG has the video's size.
    for (const size of video.sizes) {
      const frames = yield* video.frames(size)
      expect(frames.length).toBe(Math.ceil((video.score(size).durationMs * 30) / 1000) + 1)
      const first = frames[0]
      const last = frames[frames.length - 1]
      if (first === undefined || last === undefined) throw new Error("no frames")
      expect([first.marks.length, last.marks.length > 0]).toEqual([0, true])
      expect(video.sizeOf(yield* video.png(last))).toEqual([size.width, size.height])
    }
  }),
  "motion-streaming-model": Effect.gen(function*() {
    // Each chunk that completes a part gives a drawing with more parts; between two drawings every part that moves
    // passes between its two places, and the timeline ends on the last drawing.
    const scenes = yield* streaming.drawings
    const counts = Array.map(scenes, (s) => Scene.parts(s).length)
    expect(counts.length).toBeGreaterThan(2)
    expect(Array.every(counts, (n, i) => i === 0 || n > (counts[i - 1] ?? 0))).toBe(true)
    const timeline = yield* streaming.played
    let moved = 0
    for (const [i, b] of scenes.entries()) {
      const a = scenes[i - 1]
      if (a === undefined) continue
      const mid = timeline.at(400 * i - 200)
      for (const { part } of Scene.parts(b)) {
        const from = partBox(a, part)
        const to = partBox(b, part)
        const now = partBox(mid, part)
        if (from === undefined || to === undefined) continue
        if (Math.abs(from.x - to.x) <= 1 && Math.abs(from.y - to.y) <= 1) continue
        moved++
        if (now === undefined) throw new Error(`${part} is not drawn halfway`)
        expectBetween(now, from, to, part)
      }
    }
    expect(moved).toBeGreaterThan(0)
    const last = scenes[scenes.length - 1]
    expect(last && Scene.parts(timeline.at(timeline.duration))).toEqual(last && Scene.parts(last))
  }),
  "motion-edit-plays": Effect.sync(() => {
    const { came, went, moved } = edit.changes(edit.from, edit.to)
    expect(went).toEqual(["edges/vary->asked", "nodes/asked", "edges/asked->validate", "edges/asked->nocache"])
    expect(came).toEqual(["edges/vary->nocache"])
    expect(moved).toContain("nodes/fresh")
    // Halfway, what went is half faded; the transition starts and ends on the two drawings exactly.
    const half = Array.filter(edit.transition.at(edit.transition.durationMs / 2).marks, (m) => m.part === "nodes/asked")
    expect(half.length).toBeGreaterThan(0)
    for (const m of half) expect(m.paint?.opacity).toBeCloseTo(0.5)
    expect(edit.transition.at(0)).toEqual(edit.from)
    expect(edit.transition.at(edit.transition.durationMs)).toEqual(edit.to)
  }),
  "motion-reduced": Effect.sync(() => {
    // Both plans end on the same scene and take as long; halfway, only the staged one has marks between their ends.
    const { reduced: less, staged } = reduced
    expect(less.durationMs).toBe(staged.durationMs)
    expect(less.at(less.durationMs)).toEqual(staged.at(staged.durationMs))
    const from = reduced.placed(staged.from)
    const to = reduced.placed(staged.to)
    const between = (t: typeof staged) =>
      Array.filter([...reduced.placed(t.at(t.durationMs / 2))], ([id, at]) => at !== from.get(id) && at !== to.get(id))
    expect(between(staged).length).toBeGreaterThan(0)
    expect(between(less)).toEqual([])
  }),
  "morph-bars-pie-donut": Effect.sync(() => {
    // Every bar pairs with its own slice, by the folder they share as their key, and the morph runs between them.
    for (const pair of morph.pairs(morph.scenes.bars, morph.scenes.pie)) {
      expect(pair.from, pair.folder).toBeDefined()
      expect(pair.to, pair.folder).toBe(`slices/${pair.folder}`)
    }
    expect(morph.toPie.at(0)).toBe(morph.toPie.from)
    expect(morph.toPie.at(morph.toPie.duration)).toBe(morph.toPie.to)
    expect(morph.toDonut.at(morph.toDonut.duration)).toBe(morph.scenes.donut)
  })
})
