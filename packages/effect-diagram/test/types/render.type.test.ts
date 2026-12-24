/**
 * Render used wrongly does not compile (curation sheet 03 §4: D6 and D7): a lookup's `Option` read as its value, and a
 * frame stream piped into a video encoder needing exactly the rasterizer, the fonts and the encoder, never a `Scope`.
 * Each `@ts-expect-error` fails the types gate if the line it covers compiles.
 */
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import * as Assets from "effect-diagram/Assets"
import * as Frames from "effect-diagram/Frames"
import * as Motion from "effect-diagram/Motion"
import type * as Png from "effect-diagram/Png"
import * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import type * as Text from "effect-diagram/Text"
import * as Transition from "effect-diagram/Transition"
import * as Video from "effect-diagram/Video"
import type * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"

const PNG_HEAD = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
const timeline: Frames.Seekable = { durationMs: 100, sample: () => Scene.empty(16, 16) }
const options: Video.EncodeOptions = { format: "mp4", fps: [30_000, 1001], width: 16, height: 16, out: "out.mp4" }

describe("render, used wrongly", () => {
  it("D6: a lookup or a check is an Option, not its value", () => {
    // @ts-expect-error TS2339 `mimeOf` gives an Option, which has no `startsWith`
    expect(() => Assets.mimeOf(PNG_HEAD).startsWith("image/")).toThrow()
    // @ts-expect-error TS2339 `safeHref` gives an Option, which has no `length`
    expect(Svg.safeHref("https://example.com/a.png").length).toBeUndefined()
    // @ts-expect-error TS2322 `sizeOf` gives an Option, not a size
    const size: Scene.Size = Assets.sizeOf(PNG_HEAD)
    expect(Option.isOption(size)).toBe(true)
    expect(Assets.mimeOf(PNG_HEAD)).toStrictEqual(Option.some("image/png"))
    expect(Svg.safeHref("javascript:alert(1)")).toStrictEqual(Option.none())
  })

  it("D7: frames piped into an encoder need the rasterizer, the fonts and the encoder, and no Scope", () => {
    const encoded = Frames.stream(timeline).pipe(Video.encode(options))
    expectTypeOf(encoded).toEqualTypeOf<
      Effect.Effect<
        Video.EncodeReport,
        Video.VideoError | Png.PngError | Text.FontError,
        Png.Rasterizer | Text.Fonts | Video.Encoder
      >
    >()
    expectTypeOf(Video.encode(Frames.stream(timeline), options)).toEqualTypeOf(encoded)
    // @ts-expect-error TS2345 an encoder takes frames, not numbers
    Stream.make(1, 2).pipe(Video.encode(options))
    // @ts-expect-error TS2694 a frame is `Frames.Frame` now, handed back with `release`; `Frames.Still` is gone
    const still: Frames.Still = undefined
    expect(still).toBeUndefined()
  })

  it("D6: a Motion timeline and a Transition are filmed as they are, with no adapter", () => {
    const scene = Scene.empty(16, 16)
    const built = Motion.build(scene)
    const moved = Transition.between(scene, Scene.translate(scene, { x: 4, y: 0 }))
    expectTypeOf(built).toMatchTypeOf<Frames.Seekable>()
    expectTypeOf(moved).toMatchTypeOf<Frames.Seekable>()
    expectTypeOf(Frames.stream(built).pipe(Video.encode(options))).toEqualTypeOf(
      Frames.stream(timeline).pipe(Video.encode(options))
    )
    expect(Frames.times(built, [30_000, 1001]).at(-1)).toBe(built.durationMs)
    expect(Frames.isSeekable(moved)).toBe(true)
    // @ts-expect-error TS2769 the old shape (a `duration` and an `at`) is no seekable: `durationMs` and `sample` are
    const old = () => Frames.stream({ duration: 100, at: () => scene })
    expect(old).toBeTypeOf("function")
  })
})
