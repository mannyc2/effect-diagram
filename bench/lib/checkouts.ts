/** The other checkouts a benchmark times beside the one it runs in (`ED_BENCH_CHECKOUTS`). */
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as String from "effect/String"

/**
 * The checkouts `given` names, `label=path` each, in its order, which is the order they are loaded in; a pair that is
 * none is left out. Or why they cannot be compared: one of them is `own`, the checkout the benchmark runs in, whatever
 * path it is named by (`real` says where a path leads).
 *
 * The first copy of the packages in a process runs faster than a later one (about 30% on flowchart), and the first is
 * the benchmark's own. Under a label among the others it would hide a slowdown of that size.
 */
export const checkoutsOf = (
  given: string,
  own: string,
  real: (at: string) => string
): Result.Result<ReadonlyArray<readonly [label: string, at: string]>, string> => {
  const checkouts = Array.filterMap(
    Array.filter(String.split(given, ","), String.isNonEmpty),
    (pair) => {
      const [label, at] = String.split(pair, "=")
      return label === undefined || at === undefined ? Result.failVoid : Result.succeed([label, at] as const)
    }
  )
  return Option.match(Array.findFirst(checkouts, ([, at]) => real(at) === real(own)), {
    onNone: () => Result.succeed(checkouts),
    onSome: ([label]) =>
      Result.fail(
        `${label} is the benchmark's own checkout, the first and fastest copy: name another checkout of its commit`
      )
  })
}
