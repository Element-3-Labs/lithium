## ADDED Requirements

### Requirement: Ask in words, answered with titles and buttons
`POST /api/v1/assistant` SHALL take the conversation, what the person is looking at and their language, run their model with tools acting through the API with the caller's token, and answer with words, rows of titles and buttons. Rows SHALL hold only titles the person may see; admin actions SHALL be kept only for admins. The server SHALL NOT change anything on the model's behalf: buttons are run by the app when the person presses them. A question SHALL take at most 8 tool steps and 2 minutes.

#### Scenario: A horror movie for tonight
- **WHEN** a person asks for a horror movie and their model searches, then answers with a movie's id and a Play button
- **THEN** the answer holds that movie as a tile and the Play button, and nothing played yet

#### Scenario: A model that never stops calling tools
- **WHEN** the model calls tools at every step
- **THEN** after 8 steps it is offered only the answer tool, and the person gets an answer

### Requirement: Models for the assistant
Admins SHALL turn the assistant on or off and choose its default model, and mark models everyone may choose. Each person SHALL choose their model among those and their own, and MAY add their own models, used only for them. A model's test SHALL say whether it can call tools. A non-admin's model SHALL NOT point at the server's network. Admins SHALL decide, per person, whether they may use the server's models (by default: local accounts yes, friends from other servers no); a person without them SHALL be answered only by a model of their own, and told to add one. Admins always may.

#### Scenario: Someone else's model
- **WHEN** a person chooses a model another person added
- **THEN** the server refuses it

#### Scenario: The server's models closed to a person
- **WHEN** an admin turns off "Can use this server's AI models" for a person
- **THEN** that person's assistant lists, chooses and uses none of the server's models, their settings ask them to add their own, and a model of their own still answers them

#### Scenario: Turned off
- **WHEN** an admin turns the assistant off
- **THEN** questions are refused and the apps hide the button

### Requirement: Previously on
`POST /api/v1/assistant/recap` SHALL recap a show up to the person's next episode, from the episodes before it only, and keep it per person, episode and language. The apps SHALL offer it on a show's page once it hasn't been played for 14 days, and in the episode player.

#### Scenario: No spoilers
- **WHEN** a person who watched episode 2 asks for a recap
- **THEN** the model is given episodes 1 and 2, and nothing of episode 3 or later

### Requirement: The assistant in the apps
Every app SHALL show a floating assistant button at the bottom right, above the music bar while it shows, with a ring that turns while an answer is prepared (a pulse with reduced motion), unless the person turned the button off (synced across their servers) or no model answers them. Devices with a keyboard SHALL offer typing and ⌘I / Ctrl+I; others SHALL take the question by voice. A voice command without a clear match SHALL go to the assistant when one is available.

#### Scenario: Above the music bar
- **WHEN** music starts playing
- **THEN** the button moves up above the music bar

#### Scenario: A voice command it doesn't understand
- **WHEN** the person says something with no clear match and the assistant is available
- **THEN** the assistant answers it in its panel
