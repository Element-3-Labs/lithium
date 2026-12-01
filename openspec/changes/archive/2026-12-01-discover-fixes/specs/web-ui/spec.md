## ADDED Requirements

### Requirement: Pictures of people
A round picture of a person (cast and crew, people pages, user avatars) SHALL show the person's initial whenever their photo is missing, can't be fetched, or fails to load, never an empty or broken image.

#### Scenario: Photo that fails
- **WHEN** a cast member's photo URL answers with an error
- **THEN** their circle shows the first letter of their name
