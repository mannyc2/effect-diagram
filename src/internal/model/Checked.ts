/**
 * A checked model: the model itself, with Effect's `Brand` on it, so a function that takes a `Checked` can't be
 * given a model nothing checked. The mark is the type checker's alone and adds nothing at run time. It lives apart
 * from `Check.ts` so that a page that draws loads no check (MAP.md's rule 1).
 *
 * A check makes one: `check`, once the model's type's check finds no error, as `Type.check`, the flowchart's
 * `checked` in `types/Flowchart.ts` and `Type.render` do, and the flowchart's rule in `ModelCheck.ts`.
 * `trusted` makes one with no check, for a model the program wrote: `Diagram.make` holds every id to its nodes in
 * the type checker, and the lint rule and `effect-diagram check` hold it to the rest at build (MAP.md's piece 5),
 * so a page that draws it needn't check it again. A model a reader or a person gave goes through its type's check.
 *
 * @since 0.1.0
 */
import { type Brand, Result } from "effect"
import { InvalidDiagram, type Problem, errors } from "../../model/Problem.ts"

/**
 * A model a check passed, or one `trusted` took as checked: the model, marked for the type checker alone.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Checked<M> = M & Brand.Brand<"effect-diagram/Checked">

/**
 * The model taken as checked without a check: for one the program wrote, as `Diagram.make` writes a diagram the
 * build checks, never for one a reader or a person gave, which its type's check checks first. It's the one way to
 * make a `Checked` with no check, and it gives the model as it is.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export function trusted<M>(model: M): Checked<M>
export function trusted(model: unknown): unknown {
  return model
}

/**
 * The model checked by its type's own check, or the errors it finds: what makes a `Checked`, for any type, and for
 * any check given as one. A type's `check` gives a list, warnings and all, and this keeps the model where the list
 * holds no error. `Type.check` is this, for a type.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const check = <M>(type: Readonly<{ check: (model: M) => ReadonlyArray<Problem> }>, model: M): Result.Result<Checked<M>, InvalidDiagram> => {
  const failed = errors(type.check(model))
  return failed.length > 0 ? Result.fail(InvalidDiagram.make({ problems: failed })) : Result.succeed(trusted(model))
}
