/**
 * What a board or a stage says aloud for a reader of assistive technology: an `Announcer` each tells when a part is
 * selected, picked up, moves to a target, lands or goes home, and when the camera zooms (`words.ts`). A host provides
 * one: a page's live regions (`Layers.browser`), a ref a view shows (`layerRef`), a test's recorder (`layerRecorder`).
 * Given none, each speaks through its own, `layerRef` over a ref its view's live region shows (`voiceOf`).
 * Announcements are throttled per key (Zag's live region): a key says at most one thing every 250 ms, the
 * latest of a burst said when its window ends, so a keyboard drag over ten targets says where it is without a queue of
 * stale words. Public as `A11y` (`../../A11y.ts`).
 */
import * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Ref from "effect/Ref"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"

/** How loud an announcement is: `polite` waits for the reader's pause, `assertive` interrupts. */
export type Level = "polite" | "assertive"

/** How to say something: its level (`polite`), and its key, which throttles announcements that share it. */
export interface AnnounceOptions {
  readonly level?: Level | undefined
  readonly key?: string | undefined
}

/** One thing said: its words, level, key and when, in ms on the `Clock`. */
export interface Announcement {
  readonly message: string
  readonly level: Level
  readonly key: string
  readonly at: number
}

/** The ms a key waits between two announcements. */
export const WINDOW_MS = 250

/** Says things aloud for a reader (`announce`), throttled per key. */
export class Announcer extends /*#__PURE__*/ Context.Service<Announcer, {
  readonly announce: (message: string, options?: AnnounceOptions) => Effect.Effect<void>
}>()("~effect-diagram/board/A11y/Announcer") {}

/** A key's window: open while it lasts, with the latest announcement waiting for its end, if any. */
type Window = { readonly pending: Announcement | undefined }

/**
 * An announcer that hands each announcement to `say` (a live region's setter, a log), throttled per key: the first of
 * a key is said at once, then the key waits `WINDOW_MS`; what arrives meanwhile replaces what is waiting, and the
 * latest is said when the window ends. The waits run in `scope`.
 */
export const make = (
  say: (announcement: Announcement) => Effect.Effect<void>
): Effect.Effect<Announcer["Service"], never, Scope.Scope> =>
  Effect.gen(function*() {
    const scope = yield* Effect.scope
    const windows = yield* Ref.make(new Map<string, Window>())
    const close = (key: string): Effect.Effect<void> =>
      Effect.gen(function*() {
        yield* Effect.sleep(WINDOW_MS)
        const now = yield* Clock.currentTimeMillis
        const waiting = yield* Ref.modify(windows, (m) => {
          const w = m.get(key)
          const next = new Map(m)
          if (w?.pending === undefined) {
            next.delete(key)
            return [undefined, next] as const
          }
          next.set(key, { pending: undefined })
          return [w.pending, next] as const
        })
        if (waiting === undefined) return
        yield* say({ ...waiting, at: now })
        yield* close(key)
      })
    const announce = (message: string, options?: AnnounceOptions): Effect.Effect<void> =>
      Effect.gen(function*() {
        const now = yield* Clock.currentTimeMillis
        const key = options?.key ?? "board"
        const said: Announcement = { message, level: options?.level ?? "polite", key, at: now }
        // The key's window opens and its close is forked in one step no interrupt splits, before anything is said: a
        // say interrupted leaves the close to free the key. p4 forked the close once `say` returned, and an
        // interrupted say held the key for good.
        const open = yield* Effect.uninterruptible(Effect.gen(function*() {
          const opened = yield* Ref.modify(windows, (m) => {
            const next = new Map(m)
            next.set(key, { pending: m.has(key) ? said : undefined })
            return [!m.has(key), next] as const
          })
          if (opened) yield* Effect.forkIn(close(key), scope)
          return opened
        }))
        if (open) yield* say(said)
      })
    return { announce }
  })

/** An announcer that writes the latest announcement to `ref`: what a page's live region shows. */
export const layerRef = (ref: SubscriptionRef.SubscriptionRef<Announcement | undefined>): Layer.Layer<Announcer> =>
  Layer.effect(Announcer, Effect.map(make((a) => SubscriptionRef.set(ref, a)), Announcer.of))

/** What a board or a stage speaks through, and where its own words can be read. */
export interface Voice {
  readonly voice: Announcer["Service"]
  /** What its own voice said last: its view's live region shows it. None where the page's announcer speaks. */
  readonly heard: SubscriptionRef.SubscriptionRef<Announcement | undefined> | undefined
}

/**
 * The voice of a board or a stage: the page's announcer, where it gives one (read optionally); else its own, `layerRef`
 * over a ref of its own (`heard`). The waits of its windows run in the scope.
 */
export const voiceOf: Effect.Effect<Voice, never, Scope.Scope> = /*#__PURE__*/ Effect.gen(function*() {
  const page = yield* Effect.serviceOption(Announcer)
  if (Option.isSome(page)) return { voice: page.value, heard: undefined }
  const heard = yield* SubscriptionRef.make<Announcement | undefined>(undefined)
  return { voice: Context.get(yield* Layer.build(layerRef(heard)), Announcer), heard }
})

/** Each new announcement of a voice of its own, from when it is read: none said before, none where the page speaks. */
export const heardOf = ({ heard }: Pick<Voice, "heard">): ReadonlyArray<Stream.Stream<Announcement | undefined>> =>
  heard === undefined ? [] : [Stream.drop(SubscriptionRef.changes(heard), 1)]

/** A test's recorder of announcements: everything said, in order, with the same throttle a page's has. */
export class AnnouncementLog extends /*#__PURE__*/ Context.Service<AnnouncementLog, {
  readonly said: Effect.Effect<ReadonlyArray<Announcement>>
}>()("~effect-diagram/board/A11y/AnnouncementLog") {}

/** An announcer that keeps everything it says (`AnnouncementLog`), throttled as a page's is. */
export const layerRecorder: Layer.Layer<Announcer | AnnouncementLog> = /*#__PURE__*/ Layer.effectContext(
  /*#__PURE__*/ Effect.gen(function*() {
    const log = yield* Ref.make<ReadonlyArray<Announcement>>([])
    const announcer = yield* make((a) => Ref.update(log, (all) => [...all, a]))
    return Context.make(Announcer, Announcer.of(announcer)).pipe(
      Context.add(AnnouncementLog, AnnouncementLog.of({ said: Ref.get(log) }))
    )
  })
)

/** Says `message` through the announcer in context, if there is one; nothing otherwise. */
export const announce = (message: string, options?: AnnounceOptions): Effect.Effect<void> =>
  Effect.flatMap(
    Effect.serviceOption(Announcer),
    (o) => Option.match(o, { onNone: () => Effect.void, onSome: (a) => a.announce(message, options) })
  )
