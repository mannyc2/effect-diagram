/**
 * Layout freedom, as data beside the model: a ladder whose rungs compose per group.
 *
 * Step 2 holds only the shapes `Diagram` names (a type's settings and its engines); step 4 (Layout) declares the
 * settings Schema, the eleven rules, the engines and the composer.
 *
 * @since 1.0.0
 */

/** Layout settings: which engine, and the author's order of forms. */
export interface Settings {
  readonly engine?: string | undefined
  /** The author's order of forms, before the type's; `["as-written"]` keeps these settings at every width. */
  readonly forms?: ReadonlyArray<string> | undefined
}

/** A layout engine, by name. */
export interface Engine {
  readonly name: string
}
