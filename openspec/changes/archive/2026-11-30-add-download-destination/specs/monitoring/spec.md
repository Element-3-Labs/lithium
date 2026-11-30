## ADDED Requirements

### Requirement: Moving a wanted title to another library
`PATCH /api/v1/wanted/{id}` SHALL accept `library_id`, for a library of the matching kind. Later imports SHALL go to that library, and files already imported SHALL stay where they are.

#### Scenario: Change the library
- **WHEN** an admin moves a wanted show to another shows library
- **THEN** the next imported episode goes to the new library, and earlier episodes are not moved
