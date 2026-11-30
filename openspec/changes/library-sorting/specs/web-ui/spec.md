## ADDED Requirements

### Requirement: Library view controls
A library page SHALL let the person choose the order (Title, Date added, Release year, Rating, Recently watched), flip it, show only unwatched titles, and pick one genre. The choice SHALL be kept in the page address, so Back and shared links keep it, and SHALL be remembered per library on the device. Every control SHALL work with a D-pad. The title count SHALL say when filters apply, and an empty result SHALL offer to clear them.

#### Scenario: Newest first
- **WHEN** a person sorts Movies by Release year
- **THEN** the newest film is first, and flipping the order puts it last

#### Scenario: Coming back
- **WHEN** a person filters to Drama, opens a film and goes back
- **THEN** the library still shows only dramas in the same order
