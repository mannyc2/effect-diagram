/**
 * The character's commands: reading the page's boxes, settling after scroll, keeping a choice, and landing or undoing
 * an edit on the reader's copy. Each waits out the frame it was issued in before it reads the layout: it yields to a
 * later task (`Effect.yieldNow`), which runs after the view has rendered that frame onto the page.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { Command, Component } from "effect/ui"
import type * as PageDoc from "../Page.ts"
import * as Doc from "./Document.ts"
import * as Dom from "./Dom.ts"
import { Msg, type Names, type Runtime } from "./Model.ts"
import type { Stage } from "./Stage.ts"

const insertAfter = (main: Element, prev: Element | null, el: Element): void => {
  if (prev === null) main.prepend(el)
  else prev.after(el)
}

/** The commands of one character, over its runtime and what its page names. */
export const commands = (rt: Runtime, names: Names) => {
  /** Reads the page's boxes: a layout read, so only ever from a command that has waited out its frame. */
  const measure = (): Stage => {
    rt.stage = Dom.read(rt.doc, rt.win, names.anchors, names.marks, names.order)
    return rt.stage
  }
  const Measure = Command.make(
    "Measure",
    { args: { start: Schema.NullOr(Schema.String) } },
    ({ start }) =>
      Effect.yieldNow.pipe(Effect.andThen(Effect.sync(() => {
        const stage = measure()
        return Msg.Measured({ width: stage.width, height: stage.height, start })
      })))
  )
  const Settle = Command.make(
    "Settle",
    { args: { at: Schema.Finite } },
    ({ at }) => Effect.sleep(160).pipe(Effect.as(Msg.Settled({ at })))
  )
  const Keep = Command.make(
    "Keep",
    { args: { key: Schema.String, value: Schema.String, local: Schema.Boolean } },
    (a) =>
      Effect.sync(() => {
        const s = a.local ? rt.storage.local : rt.storage.session
        try {
          s?.setItem(a.key, a.value)
        } catch {
          // Storage refused (private mode): the choice holds for this page view only.
        }
        return Component.noop
      })
  )

  /** The page's blocks as published, by id, found once: what undo puts back. */
  const published = (): Map<string, Element> =>
    new Map(Array.flatMap(rt.cast.doc?.blocks ?? [], (b) => {
      const el = rt.doc.getElementById(b.id)
      return el === null ? [] : [[b.id, el] as const]
    }))
  /** The build's markup of a block, marked as added; one being built is hidden until its parts land. */
  const markup = (id: string, html: string, building: ReadonlyArray<string>): Element | null => {
    const tpl = rt.doc.createElement("template")
    tpl.innerHTML = html
    const made = tpl.content.firstElementChild
    if (made === null) return null
    made.setAttribute("data-ch-added", "")
    if (building.includes(id)) made.classList.add("ch-building")
    return made
  }
  /** Puts one block of the copy after `prev`: the element that now stands for it, if any. */
  const place = (
    main: Element,
    prev: Element | null,
    id: string,
    html: string | undefined,
    building: ReadonlyArray<string>,
    original: ReadonlyMap<string, Element>
  ): Element | null => {
    const el = rt.doc.getElementById(id)
    if (html !== undefined) {
      const made = markup(id, html, building)
      if (made === null) return el
      if (el !== null) el.replaceWith(made)
      else insertAfter(main, prev, made)
      return made
    }
    if (el !== null) return el
    const back = original.get(id)
    if (back === undefined) return null
    insertAfter(main, prev, back)
    return back
  }
  // The reader's copy on the page: its blocks, in order, in the element that holds the page's own (a type page's
  // `main.doc`, a guide's article), each added or changed one as the build rendered it, each removed one kept aside.
  const reconcile = (doc: PageDoc.Page, html: Readonly<Record<string, string>>, building: ReadonlyArray<string>) => {
    const original = rt.original ??= published()
    const main = Option.match(Array.findFirst(original.values(), (el) => el.isConnected), {
      onNone: () => null,
      onSome: (el) => el.parentElement
    })
    if (main === null) return
    const keep = new Set(Array.map(doc.blocks, (b) => b.id))
    for (const el of [...main.children]) if (el.id !== "" && original.has(el.id) && !keep.has(el.id)) el.remove()
    for (const el of [...main.querySelectorAll(":scope > [data-ch-added]")]) if (!keep.has(el.id)) el.remove()
    let prev: Element | null = main.querySelector(":scope > .story")
    for (const b of doc.blocks) prev = place(main, prev, b.id, html[b.id], building, original) ?? prev
  }
  const Land = Command.make(
    "Land",
    { args: { edit: Schema.String, show: Schema.Literals(["draw", "swap"]) } },
    ({ edit, show }) =>
      Effect.sync(() => {
        const e = rt.cast.edits[edit]
        const before = rt.copy ?? rt.cast.doc
        if (e === undefined || before === undefined) return { ok: false, words: "That edit is not on this page." }
        if (rt.last?.edit === edit) return { ok: false, words: "Your copy has this edit already: undo it first." }
        const after = Doc.apply(before, e, new Set(rt.cast.checked))
        if (Result.isFailure(after)) return { ok: false, words: `The edit was refused: ${after.failure}` }
        reconcile(after.success, e.html, show === "draw" ? e.added : [])
        rt.last = { edit, before }
        rt.copy = after.success
        return { ok: true, words: e.words }
      }).pipe(
        Effect.tap(Effect.yieldNow),
        Effect.tap(() => Effect.sync(measure)),
        Effect.map((r) => Msg.Landed(r))
      )
  )
  const UndoEdit = Command.make("UndoEdit", {}, () =>
    Effect.sync(() => {
      const last = rt.last
      if (last === undefined || rt.copy === undefined) return Msg.Undone({ words: "Nothing to undo." })
      const edit = rt.cast.edits[last.edit]
      if (edit === undefined) return Msg.Undone({ words: "Nothing to undo." })
      const back = Doc.apply(rt.copy, Doc.inverse(last.before, edit), new Set(rt.cast.checked))
      if (Result.isFailure(back)) return Msg.Undone({ words: `Undo was refused: ${back.failure}` })
      reconcile(back.success, {}, [])
      rt.copy = back.success
      rt.last = undefined
      return Msg.Undone({ words: `Undone: ${rt.cast.edits[last.edit]?.words ?? "the edit"}` })
    }))
  return { Measure, Settle, Keep, Land, UndoEdit }
}
