/**
 * A Jison lexer run from its rules as a table, and a place in its tokens for a grammar read by hand. Mermaid
 * writes each of its older diagram types for Jison: a lexer that is a list of rules, each a pattern, the states
 * of the lexer it is tried in and what a match does, and a grammar over the tokens. A reader keeps the list as
 * Mermaid's grammar file has it, one row a rule, and this module runs it the way Jison does: at each place in
 * the text, the first rule of the lexer's state whose pattern matches there takes what it matches.
 *
 * Jison ends a rule that is a word with a word boundary, which a row here writes out as `\b`.
 */
import { Array, Option, Record, Result } from "effect"
import type { Failure, Place } from "../../mermaid/Grammar.ts"

export type Token = Readonly<{
  /** The rule's token. `END` where the text ends, and `ERROR` where no rule matches or a rule says the text is wrong. */
  name: string
  text: string
  /** Where in the text it starts. */
  at: number
}>

export const END = "$end"
export const ERROR = "ERROR"

/** The state a lexer starts in. */
export const INITIAL = "INITIAL"

/** What a rule's match does. With none of these it is skipped, as a blank or a comment is. */
export type Does = Readonly<{
  /** The token it gives, or how what it matched names it, as a rule that returns `yytext[0]` is named by its character. */
  token?: string | ((matched: string) => string) | undefined
  /** The token's text, from what matched. */
  text?: ((matched: string) => string) | undefined
  /** It leaves the lexer's state for the one before it, or with 2 that one too, as a rule that pops Jison's states twice. */
  leave?: true | 2 | undefined
  /** It enters a state, after leaving one where it does both. */
  enter?: string | undefined
  /** It enters its state only the first time a rule with `once` matches in a text, as Mermaid's rules for a flowchart's keyword do. */
  once?: true | undefined
  /** The match ends where this text starts in it, and where it starts with it the match is skipped and does nothing. */
  cut?: string | undefined
  /** The rest of the pattern, tried where the first part ends: the part that reads on along the line with `.*`. */
  then?: RegExp | undefined
  /** The text is wrong where this matches: what is wrong with it. */
  wrong?: ((matched: string) => string) | undefined
}>

export type Rule = Does & Readonly<{ states: ReadonlyArray<string>; pattern: RegExp }>

/** A row of the table: the states the rule is tried in, with a space between them, its pattern and what a match does. */
export const rule = (states: string, pattern: RegExp, does: Does = {}): Rule => ({ ...does, states: states.split(" "), pattern })

/** A rule ready to run: its patterns sticky, and the characters a match starts with where its pattern says. */
type Compiled = Rule & Readonly<{ starts: ReadonlySet<string> | undefined }>

/** The characters a match starts with, where a pattern starts with one written plainly, not made optional, and has no `|`. */
const startsOf = (pattern: RegExp, anyCase: boolean): ReadonlySet<string> | undefined => {
  const [, escaped, plain] = /^(?:\\(\W)|([^\\^$.*+?()[\]{}|]))(?![?*{])/.exec(pattern.source) ?? []
  const first = escaped ?? plain
  if (first === undefined || pattern.source.includes("|")) return undefined
  return new Set(anyCase ? [first, first.toLowerCase(), first.toUpperCase()] : [first])
}

/** A pattern's first part where it is any character, or any but a few, repeated, as `.*` and `[^\s"]+` are: the run it reads along a line. */
const RUN = /^(\.|\[\^(?:\\.|[^\\\]])*\])[*+]/

/**
 * The lexer of a table of rules: a text's tokens, the last of them `END` or `ERROR`. `anyCase` is Jison's
 * `case-insensitive` option.
 *
 * A pattern that starts with a run, as `.*` reads to the end of its line, reads along it for what it wants, and
 * where it finds nothing it would find nothing from anywhere further along that run. It isn't tried there again,
 * so a long line is read once and not once for each of its tokens. A pattern that starts with a character is
 * tried only where the text has it, so a word isn't tried against each keyword of a table in turn.
 *
 * A rule may match nothing where it leaves or enters a state, or where the text ends. One that matches nothing
 * and changes nothing would match there again, and Jison reads on for ever; this lexer stops with an error.
 */
export const lexer = (rules: ReadonlyArray<Rule>, options: Readonly<{ anyCase?: boolean }> = {}): ((text: string) => Array.NonEmptyReadonlyArray<Token>) => {
  // NOTE: four guards here and in `cursor` meet a rule no grammar's table has, so no test holds them: no entry runs a
  // table of its own, and since step 14 the tests read only through the entries. A rule that matches nothing and
  // changes nothing stops the lexer with an error; a first character a pattern may leave out is no character it
  // starts with (`startsOf`); a run's pattern with a `|`, or whose first part ends further along than a later try's,
  // is tried again (`runs`); and a cursor moved past its last token stays on it. They stay because without the first,
  // a table that gained such a rule would read on at one place until the worker was out of memory, and the others
  // read such a table as Jison does. A table that gains one, with its guard broken, fails its grammar's own tests,
  // where it hangs at their 30-second timeout.
  const anyCase = options.anyCase === true
  const sticky = (source: string): RegExp => new RegExp(source, anyCase ? "iy" : "y")
  const compiled = rules.map((item): Compiled => ({
    ...item,
    pattern: sticky(item.pattern.source),
    then: item.then === undefined ? undefined : sticky(item.then.source),
    starts: startsOf(item.pattern, anyCase)
  }))
  const byState = new Map<string, ReadonlyArray<Compiled>>()
  const rulesOf = (state: string): ReadonlyArray<Compiled> => {
    const known = byState.get(state) ?? compiled.filter((item) => item.states.includes(state))
    byState.set(state, known)
    return known
  }
  const patterns = compiled.flatMap((item) => (item.then === undefined ? [item.pattern] : [item.pattern, item.then]))
  // Each pattern that starts with a run and reads on past it, and the run alone. One that is its run alone fails only
  // where the run is empty, which says nothing of further along, and one with a `|` may find a match its run doesn't lead to.
  const runs = new Map<RegExp, RegExp>()
  for (const pattern of patterns) {
    const [started, run] = RUN.exec(pattern.source) ?? []
    if (run !== undefined && started !== pattern.source && !pattern.source.includes("|")) runs.set(pattern, sticky(`(?:${run})*`))
  }
  return (text) => {
    // Where each pattern that starts with a run last found nothing: from there to the end of that run.
    const fails = new Map<RegExp, readonly [from: number, to: number]>()
    const match = (pattern: RegExp, at: number): string | undefined => {
      const run = runs.get(pattern)
      if (run === undefined) {
        pattern.lastIndex = at
        return pattern.exec(text)?.[0]
      }
      const [from, to] = fails.get(pattern) ?? [0, -1]
      if (at >= from && at <= to) return undefined
      pattern.lastIndex = at
      const found = pattern.exec(text)?.[0]
      if (found === undefined) {
        run.lastIndex = at
        run.exec(text)
        fails.set(pattern, [at, run.lastIndex])
      }
      return found
    }
    const first = (state: string, at: number): readonly [Rule, string] | undefined => {
      const here = text.charAt(at)
      for (const item of rulesOf(state)) {
        if (item.starts !== undefined && !item.starts.has(here)) continue
        const head = match(item.pattern, at)
        const tail = head === undefined || item.then === undefined ? "" : match(item.then, at + head.length)
        if (head !== undefined && tail !== undefined) return [item, head + tail]
      }
      return undefined
    }
    const out: Array<Token> = []
    const stack: Array<string> = []
    let at = 0
    let entered = false
    // Jison tries its rules once more on what is left when that is nothing, which is where a rule for the end matches.
    for (let last = false; !last;) {
      last = at >= text.length
      const found = first(stack[stack.length - 1] ?? INITIAL, at)
      if (found === undefined) return Array.append(out, { name: last ? END : ERROR, text: "", at })
      const [does, matched] = found
      if (does.wrong !== undefined) return Array.append(out, { name: ERROR, text: does.wrong(matched), at })
      const cut = does.cut === undefined ? -1 : matched.indexOf(does.cut)
      const kept = cut > 0 ? matched.slice(0, cut) : matched
      if (kept === "" && !last && does.leave === undefined && does.enter === undefined) return Array.append(out, { name: ERROR, text: "", at })
      if (cut !== 0) {
        if (does.token !== undefined) {
          out.push({ name: typeof does.token === "string" ? does.token : does.token(kept), text: does.text === undefined ? kept : does.text(kept), at })
        }
        if (does.leave !== undefined) stack.splice(does.leave === 2 ? -2 : -1)
        if (does.enter !== undefined && !(does.once === true && entered)) stack.push(does.enter)
        if (does.once === true) entered = true
      }
      at += kept.length
    }
    return Array.append(out, { name: END, text: "", at })
  }
}

/** Tokens as Jison's parser lists the ones it expects. */
export const expecting = (names: ReadonlyArray<string>): string => names.map((name) => `'${name}'`).join(", ")

/** A place in a text's tokens, moved along as a grammar reads them. */
export type Cursor = Readonly<{
  /** The token there. */
  now: () => Token
  is: (...names: ReadonlyArray<string>) => boolean
  /** Moves past the token there, and gives it. */
  next: () => Token
  /** The text of the token there, which must be one of those named, moving past it. Where it isn't, they are listed in the order given. */
  take: (...names: ReadonlyArray<string>) => Result.Result<string, Failure>
  /** The failure Jison's parser reports where the token there isn't one the grammar allows: `expected` lists those it allows. */
  unexpected: (expected: string) => Result.Result<never, Failure>
  /** What `values` gives for the token there, of the tokens it names, moving past it. */
  choose: <Value>(values: Readonly<Record<string, Value>>) => Result.Result<Value, Failure>
  /** One or more of what `item` reads, with a comma between each. Each of Mermaid's grammars names its comma `COMMA`. */
  commas: <A>(item: () => Result.Result<A, Failure>) => Result.Result<ReadonlyArray<A>, Failure>
  /** The text of the tokens there of those named, run together, one at least. Where there is none, `expected` lists what was wanted, or else the names do. */
  run: (names: ReadonlyArray<string>, expected?: string) => Result.Result<string, Failure>
}>

/** A cursor at a text's first token. `place` says where a token is in the text its author wrote. */
export const cursor = (tokens: Array.NonEmptyReadonlyArray<Token>, place: (at: number) => Place): Cursor => {
  let index = 0
  // Moved past its last token, where the text ends or the lexer stopped, the cursor stays on it.
  const last = Array.lastNonEmpty(tokens)
  const now = (): Token => tokens[index] ?? last
  const is = (...names: ReadonlyArray<string>): boolean => names.includes(now().name)
  const unexpected = (expected: string): Result.Result<never, Failure> => {
    const token = now()
    const at = place(token.at)
    if (token.name !== ERROR) return Result.fail({ what: `Parse error on line ${at.line}: Expecting ${expected}, got '${token.name}'`, at })
    return Result.fail({ what: token.text === "" ? `Lexical error on line ${at.line}. Unrecognized text.` : token.text, at })
  }
  const next = (): Token => {
    const token = now()
    index += 1
    return token
  }
  const choose = <Value>(values: Readonly<Record<string, Value>>): Result.Result<Value, Failure> => {
    const value = Record.get(values, now().name)
    if (Option.isNone(value)) return unexpected(expecting(Object.keys(values)))
    next()
    return Result.succeed(value.value)
  }
  const commas = <A>(item: () => Result.Result<A, Failure>): Result.Result<ReadonlyArray<A>, Failure> =>
    Result.gen(function*() {
      const list = [yield* item()]
      while (is("COMMA")) {
        next()
        list.push(yield* item())
      }
      return list
    })
  const run = (names: ReadonlyArray<string>, expected = expecting(names)): Result.Result<string, Failure> => {
    if (!is(...names)) return unexpected(expected)
    let said = ""
    while (is(...names)) said += next().text
    return Result.succeed(said)
  }
  return {
    now,
    is,
    next,
    take: (...names) => (is(...names) ? Result.succeed(next().text) : unexpected(expecting(names))),
    unexpected,
    choose,
    commas,
    run
  }
}
