/**
 * What a board or a stage says aloud for a reader of assistive technology (spec 04 §3.3, curation/04 §3.2): an
 * `Announcer` told when a part is picked up, moves to a target, lands or goes home. A host provides one: a page's live
 * regions (`layerUi`, in `Layers.browser`), a ref a view shows (`layerRef`), a test's recorder (`layerRecorder`), or
 * none, and nothing is said (`announce` reads the announcer optionally). Announcements are throttled per key, as Zag's
 * live region does: a key says at most one thing every 250 ms (`WINDOW_MS`), the latest of a burst said when its window
 * ends, so a keyboard drag over ten targets says where it is without a queue of stale words.
 *
 * @since 1.0.0
 */
import type * as Layer from "effect/Layer"
import type { Announcer } from "./internal/board/a11y.ts"
import * as Live from "./ui/announcer.ts"

export {
  announce,
  type Announcement,
  AnnouncementLog,
  type AnnounceOptions,
  Announcer,
  layerRecorder,
  layerRef,
  type Level,
  make,
  WINDOW_MS
} from "./internal/board/a11y.ts"

/**
 * An announcer that speaks through live regions in the page's document, one a level (`aria-live` polite and
 * assertive), visually hidden at the end of its body and removed with the layer. Platform code, kept with the views;
 * the document is read as the layer is built, and a build with none dies saying so.
 */
export const layerUi: Layer.Layer<Announcer> = Live.layerUi
