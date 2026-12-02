/**
 * Tree view, part 1 of 4: the model Schema. Files and directories as a flat list of entries, each naming the
 * directory it sits in, so every entry is a part with an id, selectors, patches and drags. An entry with no parent
 * is at the top; entries keep their order in the list.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import * as Part from "../../Part.ts"

export const Entry = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    /** The name as written, without a closing slash; absent, the id. */
    name: Schema.optionalKey(Schema.String),
    parent: Schema.optionalKey(Part.ref("entries", { parent: true })),
    /** Absent, a file. A directory is written with a closing slash and drawn bold. */
    kind: Schema.optionalKey(Schema.Literals(["file", "directory"])),
    /** An icon name (`logos:react`); kept and written back, not drawn. */
    icon: Schema.optionalKey(Schema.String),
    /** Class names for look rules; `highlight` tints the entry. */
    class: Schema.optionalKey(Schema.String),
    /** Words drawn after the names, muted. */
    note: Schema.optionalKey(Schema.String)
  }).annotate({ identifier: "TreeViewEntry", description: "A file or a directory, in the directory it names" }))()

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    entries: Part.collection(Entry, { role: "node", label: "name" })
  }).check(Part.acyclic("entries", "parent")).annotate({ identifier: "TreeView", title: "Tree view" }))()

export type TreeView = typeof Model.Type
