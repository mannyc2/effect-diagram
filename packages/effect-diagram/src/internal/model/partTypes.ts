/** The catalog types `Part` shares with its plain helpers (`./keys.ts`); `Part` re-exports them. */

/** What the parts of a collection are. It drives the graph view, the line form and the `network` drawing. */
export type Role = "node" | "edge" | "group" | "item" | "note"

/** Numeric field(s) a value drag varies: a field (`"value"`), a `/`-path (`"values/0"`), or a 2D pair (`["x", "y"]`). */
export type ValueField = string | readonly [string, string]

/** One collection in a catalog. */
export interface Collection {
  readonly key: string
  readonly id: string
  readonly role: Role
  readonly label: string | undefined
  readonly order: boolean
  readonly value: ValueField | undefined
}

/**
 * One place where a part names another; `at` is a path inside an element of `from` (`"*"` for every element). A list
 * of ids whose element is a `ref` (`after: ["a", "b"]`) is a site at `[...at, "*"]`, checked entry by entry; its fix
 * never offers the part itself.
 */
export interface RefSite {
  readonly from: string
  readonly at: ReadonlyArray<string>
  readonly to: ReadonlyArray<string>
  readonly end: "from" | "to" | undefined
  readonly parent: boolean
  /** The field may be left out: a deep remove unsets it rather than removing the part that holds it. */
  readonly optional: boolean
}

/** The parts and references a model Schema declares. */
export interface Catalog {
  readonly collections: ReadonlyArray<Collection>
  readonly refs: ReadonlyArray<RefSite>
}

/**
 * A collection as plain code keys its parts, with no Schema: its field, its id field (default `"id"`, as `collection`
 * has it) and an edge's two end fields. A part's key is its id; else `from->to` (`#2` for a repeat); else `#index`.
 */
export interface Keying {
  readonly key: string
  readonly id?: string | undefined
  readonly ends?: readonly [from: string, to: string] | undefined
}
