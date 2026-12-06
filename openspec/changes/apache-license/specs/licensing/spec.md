## ADDED Requirements

### Requirement: Apache-2.0 license
The project SHALL be licensed under the Apache License 2.0: `LICENSE` SHALL hold its text, every package and crate SHALL declare `Apache-2.0`, and the README and website SHALL describe Lithium as open source under it. Contributions SHALL come under the same license (its section 5). The name and logo SHALL stay outside the license, under the trademark policy.

#### Scenario: Manifests
- **WHEN** any `package.json` or `Cargo.toml` of the project is read
- **THEN** its license is `Apache-2.0`

#### Scenario: Website
- **WHEN** a visitor reads the home page, the footer or the terms
- **THEN** they say the code is open source under the Apache License 2.0, and no page says FSL or AGPL
