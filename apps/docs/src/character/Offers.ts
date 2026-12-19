/**
 * Offers come from rules, not models (DECISIONS 9, r10 §6): a table from a page signal to an offer, each with a
 * threshold. At most one offer per page view; a dismissed offer stays away for the session; "stop offering" holds
 * across visits. An offer only offers: nothing plays until the reader presses it. Tested by replaying signals.
 */
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as String from "effect/String"
import type { Step } from "./Script.ts"

export type Signal =
  | { readonly _tag: "InView"; readonly block: string; readonly at: number }
  | { readonly _tag: "OutOfView"; readonly block: string; readonly at: number }
  | { readonly _tag: "Selected"; readonly block: string; readonly at: number }
  | { readonly _tag: "EmptySearch"; readonly at: number }
  | { readonly _tag: "Tick"; readonly at: number }

/** `Signal`'s variants, told apart by tag. */
const { $is: isSignal } = /*#__PURE__*/ Data.taggedEnum<Signal>()
const isInView = /*#__PURE__*/ isSignal("InView")
const isOutOfView = /*#__PURE__*/ isSignal("OutOfView")
const isSelected = /*#__PURE__*/ isSignal("Selected")
const isEmptySearch = /*#__PURE__*/ isSignal("EmptySearch")

export interface Offer {
  /** The rule that made it: what a dismissal puts away for the session. */
  readonly rule: Rule["id"]
  readonly label: string
  /** A tour of the page by id, or a build of one drawn block. */
  readonly tour?: string | undefined
  readonly block?: string | undefined
  readonly steps?: ReadonlyArray<Step> | undefined
}

/** What a page has that rules can offer. */
export interface Page {
  /** Drawn blocks a reader can watch built. */
  readonly diagrams: ReadonlyArray<string>
  /** Code blocks, each with the drawn block that shows what it makes. */
  readonly codes: Readonly<Record<string, string>>
  /** The page's tours, the first offered when a search finds nothing. */
  readonly tours: ReadonlyArray<{ readonly id: string; readonly title: string }>
}

export interface Rule {
  readonly id: "build" | "draw-code" | "tour"
  readonly signal: Signal["_tag"]
  /** How long the signal must hold, in ms. */
  readonly after: number
  readonly label: string
}

export const rules: ReadonlyArray<Rule> = [
  { id: "build", signal: "InView", after: 3000, label: "Build this step by step" },
  { id: "draw-code", signal: "Selected", after: 0, label: "Draw what this makes" },
  { id: "tour", signal: "EmptySearch", after: 0, label: "Nothing here? Take the tour" }
]

export interface Memory {
  /** An offer was made this page view. */
  readonly offered: boolean
  /** Rules dismissed this session. */
  readonly dismissed: ReadonlyArray<string>
  /** The reader asked for no more offers (kept across visits). */
  readonly stopped: boolean
}

export const fresh: Memory = { offered: false, dismissed: [], stopped: false }

/** What a build offer plays: a hop to the drawing, the build, a cheer. */
export const drawSteps = (block: string): ReadonlyArray<Step> => [
  { _tag: "go", to: block, by: "hop" },
  { _tag: "draw", block },
  { _tag: "react", kind: "cheer" }
]

/**
 * The offer due after these signals, if any: replays them in order, tracking how long each drawn block has been in
 * view, and stops at the first rule that fires. Pure, so a recorded session replays to the same offer.
 */
export const decide = (signals: ReadonlyArray<Signal>, page: Page, memory: Memory): Offer | undefined => {
  if (memory.offered || memory.stopped) return undefined
  const allowed = (id: Rule["id"]) => !memory.dismissed.includes(id)
  const since = new Map<string, number>()
  for (const s of signals) {
    if (isInView(s) && page.diagrams.includes(s.block) && !since.has(s.block)) since.set(s.block, s.at)
    if (isOutOfView(s)) since.delete(s.block)
    if (isSelected(s) && allowed("draw-code")) {
      const block = page.codes[s.block]
      if (block !== undefined) {
        return { rule: "draw-code", label: "Draw what this makes", block, steps: drawSteps(block) }
      }
    }
    if (isEmptySearch(s) && allowed("tour") && page.tours[0] !== undefined) {
      return { rule: "tour", label: `Nothing here? ${page.tours[0].title}`, tour: page.tours[0].id }
    }
    if (allowed("build")) {
      for (const [block, from] of since) {
        if (s.at - from >= 3000) {
          return { rule: "build", label: "Build this step by step", block, steps: drawSteps(block) }
        }
      }
    }
  }
  return undefined
}

/** Where memory lives: the session for dismissals, local storage for "stop offering". */
export const keys = { dismissed: "ch-dismissed", stopped: "ch-stop-offering", setting: "ch-motion" } as const

export const remembered = (session: Storage | undefined, local: Storage | undefined): Memory => ({
  offered: false,
  dismissed: Array.filter(String.split(session?.getItem(keys.dismissed) ?? "", " "), (x) => x !== ""),
  stopped: local?.getItem(keys.stopped) === "1"
})
