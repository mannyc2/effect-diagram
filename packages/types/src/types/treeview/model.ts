/**
 * Tree view, part 1 of 4: the model Schema. Files and directories as a flat list of entries, each naming the
 * directory it sits in, so every entry is a part with an id, selectors, patches and drags. An entry with no parent
 * is at the top; entries keep their order in the list.
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import type * as Schema from "effect/Schema"

export const Entry = /*#__PURE__*/ (() =>
  M.struct({
    id: Part.Id,
    /** The name as written, without a closing slash; absent, the id. */
    name: M.str,
    parent: M.optRef("entries", true),
    /** Absent, a file. A directory is written with a closing slash and drawn bold. */
    kind: M.optLit(["file", "directory"]),
    /** An icon name (`logos:react`); kept and written back, not drawn. */
    icon: M.str,
    /** Class names for look rules; `highlight` tints the entry and draws its lines in the accent. */
    class: M.str,
    /** Words drawn after the names, muted. */
    note: M.str
  }, ["TreeViewEntry", "A file or a directory, in the directory it names"]))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    entries: Part.collection(Entry, { role: "node", label: "name", order: true })
  }, { identifier: "TreeView", title: "Tree view" }).check(Part.acyclic("entries", "parent")))()

export interface TreeView extends M.Of<typeof _Model> {}
export type Entry = typeof Entry.Type
export const Model: Schema.Codec<TreeView, unknown> = _Model
