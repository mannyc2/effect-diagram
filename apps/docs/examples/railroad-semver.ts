import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"

export default Example.make({
  id: "railroad-semver",
  title: "A valid SemVer version",
  types: ["railroad"],
  features: ["check"],
  level: 2,
  source: {
    from: "spec",
    cite: "Semantic Versioning 2.0.0, Backus–Naur Form Grammar for Valid SemVer Versions",
    url: "https://semver.org/"
  },
  story:
    "Major.minor.patch with optional pre-release and build metadata from the SemVer 2.0.0 BNF. Every branch stays within 390 px, and checking the grammar catches a repeated rule id (with its rename fix) or a syntax error at its exact line and column.",
  format: "mermaid",
  text: `railroad-ebnf-beta
  title SemVer 2.0.0 grammar
  valid-semver = version-core | version-core "-" pre-release | version-core "+" build | version-core "-" pre-release "+" build ;
  version-core = major "." minor "." patch ;
  pre-release = dot-separated-pre-release-identifiers ;
  dot-separated-pre-release-identifiers = pre-release-identifier | pre-release-identifier "." dot-separated-pre-release-identifiers ;
  build = dot-separated-build-identifiers ;
  pre-release-identifier = alphanumeric-identifier | numeric-identifier ;
  build-identifier = alphanumeric-identifier | digits ;
  numeric-identifier = "0" | positive-digit | positive-digit digits ;
  alphanumeric-identifier = non-digit | non-digit identifier-characters | identifier-characters non-digit | identifier-characters non-digit identifier-characters ;
  identifier-character = digit | non-digit ;`,
  code: code("railroad-semver.ts")
})
