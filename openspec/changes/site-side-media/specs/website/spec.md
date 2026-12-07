# Spec Delta

## ADDED Requirements

### Requirement: Floating media along the homepage sides
Below the hero, the homepage SHALL show large, very blurry posters straddling both edges of the content column (not the window's edges, so wide screens keep them next to the content), giving the page soft background colour and drifting with a subtle parallax as the page scrolls. They SHALL be decorative only:
- hidden from assistive technology;
- never catching clicks;
- never making the page scroll sideways.

They SHALL be hidden on narrow screens, and SHALL stay still when the visitor asks for reduced motion.

#### Scenario: Reduced motion
- **WHEN** a visitor who prefers reduced motion scrolls the homepage
- **THEN** the side posters do not move

#### Scenario: A wide screen
- **WHEN** a visitor opens the homepage in a 2560-pixel-wide window
- **THEN** the posters' colour sits along the content column's edges, and the page does not scroll sideways
