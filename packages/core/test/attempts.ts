/** What the tests of fitting draw: pictures as wide as an attempt's settings say, each attempt kept as it was asked for. */
import type * as Fit from "@effect-diagram/core/Fit"
import type * as Layout from "@effect-diagram/layout/Layout"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"

/** A picture `width` wide and 50 high, with a word of each size in px. */
export const words = (width: number, ...sizes: ReadonlyArray<number>): Scene.Scene =>
  Scene.overlay(
    Scene.empty(width, 50),
    Array.map(sizes, (size, i): Scene.Text => ({
      _tag: "Text",
      id: `word-${i}`,
      role: "label",
      x: 0,
      y: 20,
      lines: ["a"],
      widths: [8],
      font: { family: "half", size },
      anchor: "start"
    }))
  )

/** One attempt, as its drawing was given it. */
export interface Asked {
  readonly model: unknown
  readonly settings: Layout.Settings
  readonly width: number | undefined
  readonly previous: Visual.PreparedVisual | undefined
  readonly prepared: unknown
}

/** A drawing as wide as `widthOf` says for its settings, with a word of `size` px (none at 0), and what it was asked for. */
export const asking = (widthOf: (settings: Layout.Settings) => number, size = 12) => {
  const asked: Array<Asked> = []
  const draw = (
    model: unknown,
    settings: Layout.Settings,
    width: number | undefined,
    previous?: Visual.PreparedVisual,
    prepared?: unknown
  ) =>
    Effect.sync(() => {
      asked.push({ model, settings, width, previous, prepared })
      return words(widthOf(settings), ...(size > 0 ? [size] : []))
    })
  return { asked, draw }
}

/** 900 wide from left to right, 500 from top to bottom and 300 on a rail; a fifth less where its parts are spaced. */
export const widths = ({ direction, engine, spacing }: Layout.Settings): number =>
  (engine === "rail" ? 300 : direction === "TB" ? 500 : 900) * (spacing === undefined ? 1 : 0.8)

/** The three forms of `widths`, widest first. */
export const forms: ReadonlyArray<Fit.Form<unknown>> = [
  { name: "wide", settings: () => ({ direction: "LR" }) },
  { name: "tall", settings: () => ({ direction: "TB" }) },
  { name: "rail", settings: () => ({ engine: "rail" }) }
]
