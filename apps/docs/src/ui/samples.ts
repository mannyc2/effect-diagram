/**
 * Real examples for /design's drawings: a card, a figure and a grid show what the site shows, read from examples/
 * and drawn by the library the first time a drawing asks, so a page that draws none of them reads none.
 */
import type * as Scene from "effect-diagram/Scene"
import { DiagramView, Responsive } from "effect-diagram/ui"
import flowchart from "../../examples/flowchart-uscis-naturalization.ts"
import gantt from "../../examples/gantt-node-releases.ts"
import kanban from "../../examples/kanban-rewrite-plan.ts"
import mindmap from "../../examples/mindmap-owasp-top10.ts"
import pie from "../../examples/pie-corpus-by-type.ts"
import sequence from "../../examples/sequence-oauth-pkce.ts"
import timeline from "../../examples/timeline-http-versions.ts"
import treemap from "../../examples/treemap-src-by-folder.ts"
import { altOf, at, forms, type Prepared, prepareExample } from "../draw.ts"
import type { Example } from "../Example.ts"
import { isKey, type Key, names } from "../keys.ts"
import { playHref as playLink } from "../playLink.ts"
import type { Content, H } from "./Design.ts"

/** The width a card's drawing is drawn at: a phone's, as the examples' thumbnails are. */
export const cardWidth = 390

/** A drawing taller than this many times its width is cut on a card, and fades where it is cut. */
export const tallest = 1.4

export interface Sample {
  readonly id: string
  readonly title: string
  readonly type: Key
  /** The type's name on the page. */
  readonly name: string
  /** The text it is drawn from, and the format it is in. */
  readonly text: string
  readonly format: string
  /** The drawing in words, short enough for a screen reader to say before it loses you. */
  readonly alt: () => string
  /** The drawing at a card's width. */
  readonly card: () => Scene.Scene
  /** Every form between 320 and 1440 px, each from the width it starts at. */
  readonly forms: () => ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>
}

const once = <A>(f: () => A): () => A => {
  let value: { readonly a: A } | undefined
  return () => (value ??= { a: f() }).a
}

const sample = (e: Example): Sample => {
  const key = e.types[0]
  if (key === undefined || !isKey(key)) throw new Error(`samples: ${e.id} is not of one of the 33 types`)
  const prepared = once((): Prepared => prepareExample(e))
  return {
    id: e.id,
    title: e.title,
    type: key,
    name: names[key],
    text: e.text,
    format: e.format,
    alt: once(() => altOf(prepared())),
    card: once(() => at(prepared(), cardWidth).scene),
    forms: once(() => forms(prepared()))
  }
}

/** The samples, by the name /design's drawings use. */
export const samples = {
  flowchart: sample(flowchart),
  pie: sample(pie),
  sequence: sample(sequence),
  gantt: sample(gantt),
  mindmap: sample(mindmap),
  timeline: sample(timeline),
  treemap: sample(treemap),
  kanban: sample(kanban)
} as const

/** The playground with a sample's text, where its card goes. */
export const playHref = (s: Sample): string => playLink(s.id, s.format, s.type) ?? "/play"

/** A sample at a card's width, as one SVG. */
export const cardDrawing = (h: H, s: Sample): Content => DiagramView(h, s.card(), { label: s.alt(), scheme: "auto" })

/** Whether a sample's card drawing is taller than a card shows whole. */
export const isTall = (s: Sample): boolean => {
  const scene = s.card()
  return scene.height > scene.width * tallest
}

/** A sample in every form, re-forming with its box. */
export const formsDrawing = (h: H, s: Sample): Content => Responsive(h, s.forms(), { label: s.alt(), scheme: "auto" })
