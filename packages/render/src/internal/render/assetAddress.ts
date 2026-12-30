/**
 * The addresses `Assets.layerHttp` never fetches, read as a socket would read them: an IPv4 address in any form
 * inet_aton and a URL read (`012.0.0.1` is 10.0.0.1, `0x7f.1` and `2130706433` are 127.0.0.1), an IPv6 address with
 * any IPv4 address it carries (mapped, translated, compatible, NAT64, 6to4), and the ranges of each that are not the
 * public internet. Each address that passes has one canonical form, the one a client that pins its connection is given.
 */
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"

/** An IP address read from its text: IPv4 as its 32-bit value, IPv6 as its eight 16-bit groups. */
export type Ip =
  | { readonly _tag: "V4"; readonly value: number }
  | { readonly _tag: "V6"; readonly groups: ReadonlyArray<number> }

const { $match: matchIp } = /*#__PURE__*/ Data.taggedEnum<Ip>()

// IPv4 ----------------------------------------------------------------------------------------------------------------

/** One part of an IPv4 address as inet_aton and a URL read it: `0x` then hex, a leading 0 then octal, else decimal. */
const v4Part = (p: string): Option.Option<number> =>
  /^0x[0-9a-f]*$/i.test(p)
    ? Option.some(p.length === 2 ? 0 : globalThis.Number.parseInt(String.slice(p, 2), 16))
    : /^0[0-7]*$/.test(p)
    ? Option.some(globalThis.Number.parseInt(p, 8))
    : /^[1-9]\d*$/.test(p)
    ? Option.some(globalThis.Number.parseInt(p, 10))
    : Option.none()

/**
 * An IPv4 address's value from any form inet_aton and a URL read: one to four parts (a URL drops one dot at the end),
 * each but the last a byte, the last filling the bytes left. None for anything else.
 */
const readV4 = (text: string): number | undefined => {
  const texts = String.split(String.replace(text, /\.$/, ""), ".")
  const parts = Array.getSomes(Array.map(texts, v4Part))
  if (texts.length > 4 || parts.length !== texts.length) return undefined
  const last = parts[parts.length - 1] ?? 0
  const bytes = Array.take(parts, parts.length - 1)
  if (Array.some(bytes, (b) => b > 255) || last >= 256 ** (5 - parts.length)) return undefined
  return Array.reduce(bytes, 0, (acc, b) => acc * 256 + b) * 256 ** (5 - parts.length) + last
}

/** A strict dotted-decimal IPv4 address, the only form an IPv6 address may end in: its four bytes. */
const dotted = (text: string): ReadonlyArray<number> | undefined => {
  const parts = String.split(text, ".")
  return parts.length === 4 && Array.every(parts, (p) => /^(0|[1-9]\d{0,2})$/.test(p) && +p <= 255)
    ? Array.map(parts, (p) => +p)
    : undefined
}

/** The IPv4 ranges never fetched, as [first address, prefix length]. */
const BLOCKED_V4: ReadonlyArray<readonly [string, number]> = [
  ["0.0.0.0", 8], // this network
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // shared (carrier-grade NAT)
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, where clouds keep their metadata
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // protocol assignments
  ["192.0.2.0", 24], // documentation
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4] // reserved, broadcast among them
]

const publicV4 = (value: number): boolean =>
  !Array.some(BLOCKED_V4, ([first, bits]) => {
    const span = 2 ** (32 - bits)
    return Math.floor(value / span) === Math.floor((readV4(first) ?? 0) / span)
  })

// IPv6 ----------------------------------------------------------------------------------------------------------------

const ZEROS: ReadonlyArray<string> = ["0", "0", "0", "0", "0", "0", "0", "0"]

/** An IPv6 address's eight groups (brackets and a zone dropped, a dotted IPv4 tail read); none for anything else. */
const readV6 = (text: string): ReadonlyArray<number> | undefined => {
  let h = String.replace(String.replace(text, /^\[|\]$/g, ""), /%.*$/, "")
  if (!String.includes(":")(h)) return undefined
  const tail = /:(\d+(?:\.\d+)+)$/.exec(h)?.[1]
  if (tail !== undefined) {
    const q = dotted(tail)
    if (q === undefined) return undefined
    const a = q[0] ?? 0
    const b = q[1] ?? 0
    const c = q[2] ?? 0
    const d = q[3] ?? 0
    h = `${String.slice(h, 0, h.length - tail.length)}${(a * 256 + b).toString(16)}:${(c * 256 + d).toString(16)}`
  }
  const halves = String.split(h, "::")
  if (halves.length > 2) return undefined
  const read = (s: string | undefined) => (s === undefined || s === "" ? [] : String.split(s, ":"))
  const left = read(halves[0])
  const right = read(halves[1])
  const fill = halves.length === 2 ? 8 - left.length - right.length : 0
  if (fill < 0 || (halves.length === 2 && fill === 0)) return undefined
  const all = [...left, ...Array.take(ZEROS, fill), ...right]
  if (all.length !== 8 || !Array.every(all, (g) => /^[0-9a-f]{1,4}$/i.test(g))) return undefined
  return Array.map(all, (g) => globalThis.Number.parseInt(g, 16))
}

/** The IPv4 address an IPv6 address carries (mapped, translated, compatible, NAT64 or 6to4); none when it carries none. */
const carried = (g: ReadonlyArray<number>): number | undefined => {
  const at = (i: number) => g[i] ?? 0
  const zeros = (from: number, to: number) => Array.every(Array.range(from, to), (i) => at(i) === 0)
  const tail = at(6) * 65536 + at(7)
  if (zeros(0, 4) && at(5) === 0xffff) return tail // ::ffff:a.b.c.d, mapped
  if (zeros(0, 3) && at(4) === 0xffff && at(5) === 0) return tail // ::ffff:0:a.b.c.d, translated
  if (zeros(0, 5) && tail > 1) return tail // ::a.b.c.d, compatible (but :: and ::1)
  if (at(0) === 0x64 && at(1) === 0xff9b && zeros(2, 5)) return tail // 64:ff9b::/96, well-known NAT64
  if (at(0) === 0x2002) return at(1) * 65536 + at(2) // 2002::/16, 6to4
  return undefined
}

/** The IPv6 ranges never fetched, besides those that carry an IPv4 address, as [first address, prefix length]. */
const BLOCKED_V6: ReadonlyArray<readonly [string, number]> = [
  ["::", 128], // unspecified
  ["::1", 128], // loopback
  ["64:ff9b:1::", 48], // local-use NAT64, never routed publicly
  ["100::", 64], // discard-only
  ["100:0:0:1::", 64], // the dummy prefix, which no packet goes to
  ["2001::", 32], // Teredo, a tunnel to an IPv4 address
  ["2001:2::", 48], // benchmarking
  ["2001:10::", 28], // ORCHID
  ["2001:20::", 28], // ORCHIDv2
  ["2001:db8::", 32], // documentation
  ["3fff::", 20], // documentation
  ["5f00::", 16], // segment routing (SRv6), within one network
  ["fc00::", 7], // unique-local
  ["fe00::", 9], // reserved
  ["fe80::", 10], // link-local
  ["fec0::", 10], // site-local
  ["ff00::", 8] // multicast
]

/** Whether `g` lies in the range of `bits` bits from `first`. */
const within = (g: ReadonlyArray<number>, first: ReadonlyArray<number>, bits: number): boolean =>
  Array.every(Array.range(0, 7), (i) => {
    const kept = Number.clamp(bits - i * 16, { minimum: 0, maximum: 16 })
    const mask = kept === 0 ? 0 : (0xffff << (16 - kept)) & 0xffff
    return ((g[i] ?? 0) & mask) === ((first[i] ?? 0) & mask)
  })

const publicV6 = (g: ReadonlyArray<number>): boolean => {
  const inner = carried(g)
  if (inner !== undefined) return publicV4(inner)
  return !Array.some(BLOCKED_V6, ([first, bits]) => within(g, readV6(first) ?? [], bits))
}

// Reading -------------------------------------------------------------------------------------------------------------

/** An address written as an IP, in any form a socket reads; none for a name. */
export const readIp = (text: string): Option.Option<Ip> => {
  const value = readV4(text)
  if (value !== undefined) return Option.some({ _tag: "V4", value })
  const groups = readV6(text)
  return groups === undefined ? Option.none() : Option.some({ _tag: "V6", groups })
}

/** Whether an address is on the public internet, the IPv4 address an IPv6 one carries checked as itself. */
export const isPublicIp: (ip: Ip) => boolean = /*#__PURE__*/ matchIp({
  V4: (ip) => publicV4(ip.value),
  V6: (ip) => publicV6(ip.groups)
})

/** An address's one canonical form: IPv4 in dotted decimal, IPv6 as its eight groups in lower-case hex. */
export const canonicalIp: (ip: Ip) => string = /*#__PURE__*/ matchIp({
  V4: (ip) => Array.join(Array.map([24, 16, 8, 0], (shift) => `${Math.floor(ip.value / 2 ** shift) % 256}`), "."),
  V6: (ip) => Array.join(Array.map(ip.groups, (g) => g.toString(16)), ":")
})

/**
 * Whether an address written as an IP may be fetched: not loopback, link-local, private, unique-local, shared,
 * multicast or reserved, nor an IPv6 address carrying such an IPv4 address, in any form a socket reads (octal, hex
 * and short IPv4 among them). A name is not an address: none.
 */
export const isPublicAddress = (address: string): Option.Option<boolean> => Option.map(readIp(address), isPublicIp)

/** A name that always means this machine. */
export const isLocalName = (host: string): boolean => {
  const name = String.toLowerCase(String.replace(host, /\.$/, ""))
  return name === "" || name === "localhost" || String.endsWith(".localhost")(name)
}
