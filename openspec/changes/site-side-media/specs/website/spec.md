# Spec Delta

## ADDED Requirements

### Requirement: Floating media along the homepage sides
Below the hero, the homepage SHALL show very blurry posters along both sides, drifting with a subtle parallax as the page scrolls. They SHALL be decorative only:
- hidden from assistive technology;
- never catching clicks;
- never making the page scroll sideways.

They SHALL be hidden on narrow screens, and SHALL stay still when the visitor asks for reduced motion.

#### Scenario: Reduced motion
- **WHEN** a visitor who prefers reduced motion scrolls the homepage
- **THEN** the side posters do not move
