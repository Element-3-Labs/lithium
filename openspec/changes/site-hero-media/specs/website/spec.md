# Spec Delta

## ADDED Requirements

### Requirement: A colour wash behind the hero
Behind the homepage hero's text and network drawing, the site SHALL show a few large, very blurry posters that blend into one soft colour gradient, fading out before the hero ends. The wash SHALL be decorative only: hidden from assistive technology, never catching clicks, never making the page scroll sideways, and dim enough that the hero text stays easy to read. It SHALL drift slowly, and stay still for visitors who prefer reduced motion.

#### Scenario: A phone
- **WHEN** a visitor opens the homepage at 390 pixels wide
- **THEN** the hero shows the colour wash behind its text, and the page does not scroll sideways

#### Scenario: Reduced motion
- **WHEN** a visitor who prefers reduced motion opens the homepage
- **THEN** the colour wash does not move
