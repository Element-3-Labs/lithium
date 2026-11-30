## MODIFIED Requirements

### Requirement: Library view controls
A library page SHALL let the person choose the order (Title, Date added, Release year, Rating, Recently watched), flip it, show only unwatched titles, and pick one genre. The choice SHALL be kept in the page address, so Back and shared links keep it, and SHALL be remembered per library on the device. Every control SHALL work with a D-pad. The title count SHALL say when filters apply, and an empty result SHALL offer to clear them. The grid SHALL take the full length of the list from the start, with placeholders for titles not loaded yet, and SHALL load each page of titles as it comes into view (by scrolling, or by moving focus there with a D-pad), keeping the order, filters and search. A jump bar on the right SHALL list the groups of the current order: for titles, `#` and `A`–`Z`, with letters that have no titles dimmed. Choosing a group SHALL bring its first title into view and focus it, and the bar SHALL show which group is in view. It SHALL work with a D-pad and be hidden on phones.

#### Scenario: Newest first
- **WHEN** a person sorts Movies by Release year
- **THEN** the newest film is first, and flipping the order puts it last

#### Scenario: Coming back
- **WHEN** a person filters to Drama, opens a film and goes back
- **THEN** the library still shows only dramas in the same order

#### Scenario: Scrolling a big library
- **WHEN** a person scrolls past the first 120 titles of a library sorted by rating
- **THEN** the next titles in that order appear without pressing anything

#### Scenario: Jump to a letter
- **WHEN** a person sorted by title chooses "S" in the jump bar
- **THEN** the first title starting with S comes into view and takes focus, loading its page if needed
