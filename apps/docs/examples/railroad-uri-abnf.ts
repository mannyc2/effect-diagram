import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"

export default Example.make({
  id: "railroad-uri-abnf",
  title: "URI syntax in ABNF",
  types: ["railroad"],
  features: ["zoom"],
  level: 2,
  source: {
    from: "spec",
    cite: "RFC 3986 Appendix A (Collected ABNF for URI); ABNF RFC 5234",
    url: "https://www.rfc-editor.org/rfc/rfc3986"
  },
  story:
    "RFC 3986's collected URI grammar in ABNF, rule by rule: scheme, authority, host, counted IPv6 repetitions, IPv4, port, path, query and fragment. At 390 px long alternatives inside choices and optionals break into stacked rows, and a board with zoom lets a reader step into IPv6address without laying the grammar out again.",
  format: "mermaid",
  text: `railroad-abnf-beta
  title RFC 3986 URI syntax
  URI = scheme ":" hier-part [ "?" query ] [ "#" fragment ] ;
  hier-part = "//" authority path-abempty / path-absolute / path-rootless / path-empty ;
  scheme = ALPHA *( ALPHA / DIGIT / "+" / "-" / "." ) ;
  authority = [ userinfo "@" ] host [ ":" port ] ;
  host = IP-literal / IPv4address / reg-name ;
  IP-literal = "[" ( IPv6address / IPvFuture ) "]" ;
  IPv6address = 6( h16 ":" ) ls32 / "::" 5( h16 ":" ) ls32 / [ *4( h16 ":" ) h16 ] "::" ls32 / [ *5( h16 ":" ) h16 ] "::" h16 ;
  IPv4address = dec-octet "." dec-octet "." dec-octet "." dec-octet ;
  port = *DIGIT ;
  path-abempty = *( "/" segment ) ;
  query = *( pchar / "/" / "?" ) ;
  fragment = *( pchar / "/" / "?" ) ;`,
  code: code("railroad-uri-abnf.ts")
})
