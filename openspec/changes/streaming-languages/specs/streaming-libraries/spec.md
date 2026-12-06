## ADDED Requirements

### Requirement: Languages offered
An admin MAY choose the audio languages a streaming library offers. When some are chosen, they SHALL replace the library profile's languages. Each check SHALL record which of them the title has an accepted release in; a MULTi release counts for all of them. Changing them SHALL check the library's titles again.

#### Scenario: Available in French only
- **WHEN** a library offers French and English and a title's only accepted release is French
- **THEN** the title is available in French

### Requirement: Each person's languages
Each person SHALL see, in a streaming library that offers languages, the ones they chose among them. Without a choice of their own, they SHALL see the ones they speak (their audio and spoken languages), else all of them. Lists, search and Home SHALL show a title only when it is available in one of their languages, or while its languages aren't known yet. Play SHALL use only releases in their languages, their own language first.

#### Scenario: English turned off
- **WHEN** a person turns English off in a library offering French and English
- **THEN** titles available only in English leave their lists

#### Scenario: By default
- **WHEN** a person whose audio language is English never chose
- **THEN** they see the library's English titles

#### Scenario: Only what is offered
- **WHEN** a person chooses Italian in a library offering French and English
- **THEN** the choice is refused
