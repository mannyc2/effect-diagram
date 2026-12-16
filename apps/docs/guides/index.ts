/**
 * Every guide, in the order the guides' pages list them (each under its group, src/guidesPage.ts). A guide is a page
 * document with the files its code blocks show and the types it makes itself (guide.ts); the build draws each
 * example it shows from the example itself.
 *
 * The catalog's examples of a feature are each shown by one guide, but these, which show the docs' own character and
 * the live timing on their sheets, and stay there.
 */
import { guide as agents } from "./agents.ts"
import { guide as boards } from "./boards.ts"
import { guide as checkAndFix } from "./check-and-fix.ts"
import { guide as cli } from "./cli.ts"
import { guide as dragging } from "./dragging.ts"
import { guide as effect } from "./effect.ts"
import { guide as gettingStarted } from "./getting-started.ts"
import type { Guide } from "./guide.ts"
import { guide as looks } from "./looks.ts"
import { guide as mermaid } from "./mermaid.ts"
import { guide as motion } from "./motion.ts"
import { guide as ownType } from "./own-type.ts"
import { guide as responsive } from "./responsive.ts"
import { guide as testing } from "./testing.ts"
import { guide as visual } from "./visual.ts"

export type { Guide } from "./guide.ts"

export const guides: ReadonlyArray<Guide> = [
  gettingStarted,
  mermaid,
  responsive,
  looks,
  visual,
  motion,
  dragging,
  boards,
  checkAndFix,
  testing,
  cli,
  agents,
  effect,
  ownType
]

/** The examples of a feature no guide shows: the character's, its page edit, and the live timing. */
export const sheetsOnly: ReadonlyArray<string> = [
  "character-draws-diagram",
  "character-morph-split-merge",
  "character-on-the-page",
  "character-points-at-part",
  "character-posed-on-a-board",
  "character-reduced-motion",
  "character-tour",
  "genui-page-edit",
  "perf-layout-budgets"
]
