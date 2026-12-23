/**
 * What was made for the keys used last: a cache an author's stream of values cannot grow without bound. No Effect and
 * no Schema.
 */

/** `make`, its answers kept by `keyOf` for the `most` keys used last. An answer is shared: read it, never change it. */
export const recent = <A, B extends object>(most: number, keyOf: (a: A) => string, make: (a: A) => B): (a: A) => B => {
  const kept = new Map<string, B>()
  return (a) => {
    const key = keyOf(a)
    const known = kept.get(key)
    const out = known ?? make(a)
    // Set again when used again, so the first key is the one used longest ago.
    if (known !== undefined) kept.delete(key)
    kept.set(key, out)
    const [oldest] = kept.size > most ? kept.keys() : []
    if (oldest !== undefined) kept.delete(oldest)
    return out
  }
}
