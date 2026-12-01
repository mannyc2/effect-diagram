/**
 * Numbers written the way a chart's config asks for them: the parts of d3-format's specifier that Mermaid's
 * treemap uses, an optional `$`, `,` for thousands separators, a precision, and a type of `f`, `%`, `d`, `e` or
 * none. Fill, alignment and width are read and ignored. Anything else falls back to the default, `,`.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/treemap/format.ts), Copyright (c) 2026 kepano, MIT License;
 * the licence's text is in test/corpus/LICENSE-pele.
 */
const RE_SPEC = /^(?:.?[<>=^])?([-+( ])?(\$)?0?\d*(,)?(?:\.(\d+))?(~)?([a-zA-Z%])?$/

const group = (digits: string): string => {
  let out = ""
  for (let i = digits.length; i > 0; i -= 3) out = digits.slice(Math.max(0, i - 3), i) + (out === "" ? "" : "," + out)
  return out
}

/** The function that writes a number as the specifier says. */
export const formatter = (spec: string): ((value: number) => string) => {
  const m = RE_SPEC.exec(spec === "$0,0" ? "$," : spec) ?? RE_SPEC.exec(",") ?? []
  const plus = m[1] === "+"
  const comma = m[3] !== undefined
  const precision = m[4] === undefined ? undefined : Math.min(Number(m[4]), 20)
  const kind = m[6] ?? ""
  return (value) => {
    const abs = Math.abs(value)
    let body: string
    let suffix = ""
    if (kind === "f") body = abs.toFixed(precision ?? 6)
    else if (kind === "%") {
      body = (abs * 100).toFixed(precision ?? 6)
      suffix = "%"
    } else if (kind === "d") body = Math.round(abs).toFixed(0)
    else if (kind === "e") body = abs.toExponential(precision ?? 6)
    else body = String(Number(abs.toPrecision(Math.max(1, precision ?? 12))))
    if (m[5] !== undefined && m[5] !== "" && body.includes(".") && !body.includes("e")) body = body.replace(/\.?0+$/, "")
    if (comma && !body.includes("e")) {
      const dot = body.indexOf(".")
      body = dot === -1 ? group(body) : group(body.slice(0, dot)) + body.slice(dot)
    }
    return (value < 0 ? "-" : plus ? "+" : "") + (m[2] ?? "") + body + suffix
  }
}
