## ADDED Requirements

### Requirement: Permission before an AI model is sent anything
Before the first question or recap goes to an AI model, the app SHALL ask the person, naming the model and what is sent, with a link to the privacy policy. Refused, nothing SHALL be sent. Allowed, it SHALL be remembered on that device for that person and model, and Settings → AI assistant SHALL offer to withdraw it. A model the server runs itself SHALL NOT be asked about.

#### Scenario: Refused
- **WHEN** a person asks their first question and presses Don't send
- **THEN** the model receives nothing

#### Scenario: Another model
- **WHEN** they choose another model
- **THEN** the next question asks again
