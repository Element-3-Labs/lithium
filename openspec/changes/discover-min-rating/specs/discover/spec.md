## ADDED Requirements

### Requirement: Minimum rating
Movies and shows SHALL offer a minimum rating as pills: Any rating, 6+, 7+ and 8+. Choosing one SHALL limit every row and every row's page to titles rated at least that much out of 10. TMDB rows SHALL ask TMDB for them (rated at least that much with at least 100 votes); rows TMDB can't filter SHALL keep only the titles whose rating is at least the minimum, and leave out those without one. The choice SHALL be kept on the device and used again the next time Discover opens. Music SHALL offer no minimum.

#### Scenario: Choosing 8+
- **WHEN** a person chooses 8+ on Discover → Movies
- **THEN** every title in the rows is rated 8 or more, and Trending this week gives way to Popular, Best rated, New releases and Coming soon

#### Scenario: The choice stays
- **WHEN** a person chose 7+ and opens Discover again later on the same device
- **THEN** 7+ is still chosen, and a row's Show all page lists only titles rated 7 or more

#### Scenario: Nothing rated enough
- **WHEN** no row has a title rated at least the minimum
- **THEN** Discover says nothing is rated that much here, and to try a lower minimum
