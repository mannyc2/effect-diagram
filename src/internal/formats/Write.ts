/**
 * JSON, JSON5, YAML and TOML written from plain data: objects, arrays, strings, numbers, booleans and null.
 * Effect has parsers for all four and an encoder for none but JSON, so these are small ones, each tested to
 * read back through Effect's parser as the value it wrote. A key whose value is undefined is left out, as
 * JSON leaves it out. TOML can't hold every value, so its writer gives a Result: the text, or why it can't.
 */
import { Predicate, Result } from "effect"
import { Yaml } from "effect/encoding"

type Value = unknown

const isRecord = (value: Value): value is Readonly<Record<string, Value>> => Predicate.isObject(value)

const entriesOf = (value: Readonly<Record<string, Value>>): ReadonlyArray<readonly [string, Value]> =>
  Object.entries(value).filter(([, item]) => item !== undefined)

const number = (value: number): string => {
  if (Number.isNaN(value)) return "NaN"
  if (!Number.isFinite(value)) return value > 0 ? "Infinity" : "-Infinity"
  return finite(value)
}

/** A finite number as all four formats write it, keeping negative zero, which `String` writes as 0. */
const finite = (value: number): string => (Object.is(value, -0) ? "-0" : String(value))

// ---------------------------------------------------------------- JSON and JSON5

const jsonValue = (value: Value, indent: string): string => {
  if (typeof value === "number") return Number.isFinite(value) ? finite(value) : "null"
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]"
    const inner = `${indent}  `
    return `[\n${value.map((item) => `${inner}${jsonValue(item === undefined ? null : item, inner)}`).join(",\n")}\n${indent}]`
  }
  if (isRecord(value)) {
    const entries = entriesOf(value)
    if (entries.length === 0) return "{}"
    const inner = `${indent}  `
    return `{\n${entries.map(([key, item]) => `${inner}${JSON.stringify(key)}: ${jsonValue(item, inner)}`).join(",\n")}\n${indent}}`
  }
  return JSON.stringify(value) ?? "null"
}

/** JSON as `JSON.stringify(value, null, 2)` writes it, but for negative zero, which it writes as 0. */
export const json = (value: Value): string => `${jsonValue(value, "")}\n`

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/

const json5Value = (value: Value, indent: string): string => {
  if (typeof value === "number") return number(value)
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]"
    const inner = `${indent}  `
    return `[\n${value.map((item) => `${inner}${json5Value(item === undefined ? null : item, inner)},`).join("\n")}\n${indent}]`
  }
  if (isRecord(value)) {
    const entries = entriesOf(value)
    if (entries.length === 0) return "{}"
    const inner = `${indent}  `
    return `{\n${entries.map(([key, item]) => `${inner}${IDENTIFIER.test(key) ? key : JSON.stringify(key)}: ${json5Value(item, inner)},`).join("\n")}\n${indent}}`
  }
  return JSON.stringify(value) ?? "null"
}

/** JSON5: keys bare where they're names, a comma after every item, numbers that JSON can't hold written out. */
export const json5 = (value: Value): string => `${json5Value(value, "")}\n`

// ---------------------------------------------------------------- YAML

/**
 * Whether YAML reads a plain scalar as something other than the string it is: null, a boolean, a number, a
 * merge key, or one of YAML 1.1's yes and no words that older readers take as booleans. The rules are Effect's
 * own, which drop underscores from a number and read the words in any case.
 */
const isSpecialInYaml = (text: string): boolean => {
  if (/^(?:null|~|true|false|[-+]?\.inf|\.nan|yes|no|on|off|y|n|<<)$/i.test(text)) return true
  const normalized = text.replace(/_/g, "")
  return /^[-+]?0x[0-9a-f]+$/i.test(normalized) || /^[-+]?0o[0-7]+$/i.test(normalized)
    || /^[-+]?[0-9]/.test(normalized) || /^[-+]?\.[0-9]/.test(normalized)
}

/** Whether Effect's parser reads the plain scalar back as the same string. It reads more as numbers than the core schema does: `_9`, `9_` and `._5` among them. */
const readsBack = (text: string): boolean => {
  try {
    const parsed: unknown = Yaml.parse(`k: ${text}`)
    return Predicate.hasProperty(parsed, "k") && parsed["k"] === text
  } catch {
    return false
  }
}

/** A string written plain where YAML reads it back as the same string, quoted where it wouldn't. */
const yamlString = (text: string): string => {
  const plain = text !== ""
    && !isSpecialInYaml(text)
    && !/^[\s\-?:,[\]{}#&*!|>'"%@`]/.test(text)
    && !/\s$/.test(text)
    && !/: |:$| #|[\n\r\t\u0000-\u001f\u007f\u0085\u2028\u2029\ufeff]/.test(text)
    && readsBack(text)
  return plain ? text : JSON.stringify(text)
}

const yamlScalar = (value: Value): string => {
  if (value === null || value === undefined) return "null"
  if (typeof value === "number") {
    if (Number.isNaN(value)) return ".nan"
    if (!Number.isFinite(value)) return value > 0 ? ".inf" : "-.inf"
    return finite(value)
  }
  if (typeof value === "boolean") return value ? "true" : "false"
  return yamlString(String(value))
}

const yamlBlock = (value: Value, indent: string): ReadonlyArray<string> => {
  if (Array.isArray(value)) {
    if (value.length === 0) return []
    return value.flatMap((item) => {
      // Effect's parser reads no compact nested list, `- - x`, so a list in a list starts on the line under its dash.
      if (Array.isArray(item) && item.length > 0) return [`${indent}-`, ...yamlBlock(item, `${indent}  `)]
      if (isRecord(item) && entriesOf(item).length > 0) {
        const [first, ...rest] = yamlBlock(item, `${indent}  `)
        return [`${indent}- ${(first ?? "").slice(indent.length + 2)}`, ...rest]
      }
      return [`${indent}- ${yamlInline(item)}`]
    })
  }
  if (isRecord(value)) {
    return entriesOf(value).flatMap(([key, item]) => {
      const name = `${indent}${yamlString(key)}:`
      if (Array.isArray(item) && item.length > 0) return [name, ...yamlBlock(item, `${indent}  `)]
      if (isRecord(item) && entriesOf(item).length > 0) return [name, ...yamlBlock(item, `${indent}  `)]
      return [`${name} ${yamlInline(item)}`]
    })
  }
  return [`${indent}${yamlScalar(value)}`]
}

const yamlInline = (value: Value): string => (Array.isArray(value) ? "[]" : isRecord(value) ? "{}" : yamlScalar(value))

/** YAML in block style: a key a line, a list's items under it, each nested part two spaces in, as a person writes it. */
export const yaml = (value: Value): string => {
  if ((Array.isArray(value) && value.length === 0) || (isRecord(value) && entriesOf(value).length === 0)) return `${yamlInline(value)}\n`
  if (!Array.isArray(value) && !isRecord(value)) return `${yamlScalar(value)}\n`
  return `${yamlBlock(value, "").join("\n")}\n`
}

// ---------------------------------------------------------------- TOML

const TOML_ESCAPES: Readonly<Record<string, string>> = { "\b": "\\b", "\t": "\\t", "\n": "\\n", "\f": "\\f", "\r": "\\r", '"': '\\"', "\\": "\\\\" }

const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/

/** Whether a string is whole Unicode, with no half of a surrogate pair alone. */
export const isWellFormed = (text: string): boolean => !LONE_SURROGATE.test(text)

const LONE = "TOML holds only well-formed Unicode, so a string with a lone surrogate can't be written as TOML"

/** A TOML basic string: quotes, backslashes and control characters escaped. A lone surrogate can't be written in TOML at all. */
const tomlString = (text: string): Result.Result<string, string> =>
  isWellFormed(text)
    ? Result.succeed(`"${text.replace(/["\\\u0000-\u001f\u007f]/g, (char) => TOML_ESCAPES[char] ?? `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`)}"`)
    : Result.fail(LONE)

const tomlKey = (key: string): Result.Result<string, string> => (/^[A-Za-z0-9_-]+$/.test(key) ? Result.succeed(key) : tomlString(key))

/** A table's name: its keys from the top, dotted. */
const tomlName = (path: ReadonlyArray<string>): Result.Result<string, string> => Result.map(Result.all(path.map(tomlKey)), (keys) => keys.join("."))

const tomlInline = (value: Value): Result.Result<string, string> => {
  if (value === null || value === undefined) return Result.fail("TOML has no null, so a value that's null can't be written as TOML")
  if (typeof value === "number") {
    if (Number.isNaN(value)) return Result.succeed("nan")
    if (!Number.isFinite(value)) return Result.succeed(value > 0 ? "inf" : "-inf")
    // Effect's parser reads a TOML integer only in the safe range, so a whole number past it is written as a float.
    const text = finite(value)
    return Result.succeed(Number.isInteger(value) && !Number.isSafeInteger(value) && /^-?\d+$/.test(text) ? `${text}.0` : text)
  }
  if (typeof value === "boolean") return Result.succeed(value ? "true" : "false")
  if (typeof value === "string") return tomlString(value)
  if (Array.isArray(value)) return Result.map(Result.all(value.map(tomlInline)), (items) => `[${items.join(", ")}]`)
  if (isRecord(value)) {
    const entries = entriesOf(value)
    return entries.length === 0 ? Result.succeed("{}") : Result.map(Result.all(entries.map(([key, item]) => tomlPair(key, item))), (pairs) => `{ ${pairs.join(", ")} }`)
  }
  return tomlString(String(value))
}

/** `key = value`, its key written first, as it is read. */
const tomlPair = (key: string, value: Value): Result.Result<string, string> =>
  Result.flatMap(tomlKey(key), (written) => Result.map(tomlInline(value), (item) => `${written} = ${item}`))

/** An array TOML writes as `[[name]]` sections: one of tables, each with something in it. */
const isTables = (value: Value): value is ReadonlyArray<Readonly<Record<string, Value>>> =>
  Array.isArray(value) && value.length > 0 && value.every((item) => isRecord(item) && entriesOf(item).length > 0)

const isTable = (value: Value): value is Readonly<Record<string, Value>> => isRecord(value) && entriesOf(value).length > 0

/** A table's lines, each part written in the order it's read, so the first part TOML can't hold is the one refused. */
const tomlTable = (value: Readonly<Record<string, Value>>, path: ReadonlyArray<string>): Result.Result<ReadonlyArray<string>, string> =>
  Result.gen(function*() {
    const entries = entriesOf(value)
    const lines: Array<string> = []
    for (const [key, item] of entries) if (!isTable(item) && !isTables(item)) lines.push(yield* tomlPair(key, item))
    for (const [key, item] of entries) {
      if (!isTable(item)) continue
      const inner = [...path, key]
      const body = yield* tomlTable(item, inner)
      const direct = entriesOf(item).some(([, part]) => !isTable(part) && !isTables(part))
      lines.push("", ...(direct ? [`[${yield* tomlName(inner)}]`] : []), ...body)
    }
    for (const [key, item] of entries) {
      if (!isTables(item)) continue
      const inner = [...path, key]
      for (const element of item) lines.push("", `[[${yield* tomlName(inner)}]]`, ...(yield* tomlTable(element, inner)))
    }
    return lines
  })

/**
 * TOML: a table's own keys first, then its tables as `[name]`, then its arrays of tables as `[[name]]`. Or why TOML
 * can't hold the value: it isn't an object, it holds a null, or a string in it has a lone surrogate.
 */
export const toml = (value: Value): Result.Result<string, string> => {
  if (!isRecord(value)) return Result.fail("TOML's top level is a table, so only an object can be written as TOML")
  return Result.map(tomlTable(value, []), (lines) => {
    // The blank line before the first section, where the table has no keys of its own.
    const first = lines.findIndex((line) => line !== "")
    return `${first === -1 ? "" : lines.slice(first).join("\n")}\n`
  })
}
