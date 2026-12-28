## ADDED Requirements

### Requirement: Blurred picture while artwork loads
Every app SHALL draw a picture's ThumbHash in its place, at its size, until the picture has loaded, then show the picture alone. Without a hash, or when the picture fails, what is behind it SHALL show as before. Changing from one backdrop to the next SHALL keep the one shown until the next has loaded.

#### Scenario: A slow connection
- **WHEN** a library opens and its posters haven't arrived
- **THEN** each tile shows a blurred version of its poster, replaced by the poster once loaded

#### Scenario: A picture that fails
- **WHEN** a poster can't be loaded
- **THEN** the blur goes and the tile's own background shows

### Requirement: Blurs don't slow the page
Making the blurs SHALL hold no frame for more than a few milliseconds, whatever the number of pictures. None SHALL be made for a picture far from the screen, or one that has loaded first.

#### Scenario: A large grid on a slow TV
- **WHEN** a page with dozens of posters opens
- **THEN** their blurs are made a few per frame, in the page's order, and the page keeps answering keys
