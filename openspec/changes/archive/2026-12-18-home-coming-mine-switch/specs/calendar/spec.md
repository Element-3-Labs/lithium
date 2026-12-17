## ADDED Requirements

### Requirement: Coming this week on Home
Home's "Coming this week" row SHALL list the next 7 days of releases with an "Only my libraries" toggle in its header, on by default and remembered on the device. On, the row SHALL list titles from the person's libraries (and albums by their artists); off, everything coming out, most popular first. A profile with an age limit SHALL keep its libraries and not see the toggle. The row SHALL show whenever the week has releases. Each tile SHALL mark the day it comes out on its artwork: "Today", "Tomorrow", else the short weekday.

#### Scenario: Everything coming out
- **WHEN** the person switches "Only my libraries" off in the row
- **THEN** the row lists the week's releases, including titles no server has, and stays so after a reload

#### Scenario: The day on each tile
- **WHEN** an episode airs tomorrow
- **THEN** its tile in the row is marked "Tomorrow"
