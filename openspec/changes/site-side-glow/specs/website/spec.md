# Spec Delta

## ADDED Requirements

### Requirement: Warm light along the homepage sides
Below the hero, the homepage SHALL show soft round pools of the hero screenshot's amber glow straddling both edges of the content column, drifting with a subtle parallax as the page scrolls and slowly turning and breathing, each out of step with the others. The pools and the hero glow SHALL carry a fine film grain that fades out with them. They SHALL be decorative only: hidden from assistive technology, never catching clicks, never making the page scroll sideways; hidden on narrow screens, and still for visitors who prefer reduced motion.

#### Scenario: Scrolling the homepage
- **WHEN** a visitor scrolls the homepage at 1440 pixels wide
- **THEN** faint, grainy amber light sits along the content's edges and drifts slower than the page, and no poster images are shown there

### Requirement: A glow under the header
Every page of the website SHALL show a faint pool of the same amber glow just under the floating header, fixed with it and behind the page content, so it never tints what is read. It SHALL be decorative only, and still for visitors who prefer reduced motion.

#### Scenario: Scrolling a page
- **WHEN** a visitor scrolls any page
- **THEN** a faint warm light stays under the header, and the content scrolls over it
