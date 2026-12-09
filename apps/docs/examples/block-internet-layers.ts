import * as Array from "effect/Array"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"

// RFC 1122 §1.1.3, a row per layer: its name, then the protocols it names there, the user protocols before the
// support ones in the application layer. The link layer names none in §1.1.3; its two are chapter 2's (§2.3.2, §2.3.3).
const layers = [
  ["application", "Application", ["Telnet", "FTP", "SMTP", "SNMP", "BOOTP", "RARP", "DNS"]],
  ["transport", "Transport", ["TCP", "UDP"]],
  ["internet", "Internet", ["IP", "ICMP", "IGMP"]],
  ["link", "Link", ["ARP", "Ethernet and IEEE 802"]]
] as const
const id = (name: string): string => String.replace(String.toLowerCase(name), /\W+/g, "-")

export default Example.make({
  id: "block-internet-layers",
  title: "The Internet's four protocol layers, each a row of its protocols",
  types: ["block"],
  features: ["yaml"],
  level: 1,
  source: {
    from: "spec",
    cite: "RFC 1122, Requirements for Internet Hosts: Communication Layers, §1.1.3 Internet Protocol Suite and §2.3",
    url: "https://www.rfc-editor.org/rfc/rfc1122#section-1.1.3",
    at: "2026-12-03"
  },
  story:
    "Application, transport, internet and link, top to bottom, each layer a group holding its name and the protocols RFC 1122 puts in it. Where a row is too wide, its grid takes half its columns, then one.",
  format: "yaml",
  text: Array.join([
    "title: The Internet protocol suite",
    "columns: 1",
    "edges: []",
    "blocks:",
    ...Array.flatMap(layers, ([key, name, protocols]) => [
      `  - { id: ${key}, kind: group, columns: ${protocols.length + 1} }`,
      `  - { id: ${key}-layer, label: ${name}, parent: ${key}, shape: stadium }`,
      ...Array.map(protocols, (p) => `  - { id: ${id(p)}, label: ${p}, parent: ${key} }`)
    ])
  ], "\n")
})
