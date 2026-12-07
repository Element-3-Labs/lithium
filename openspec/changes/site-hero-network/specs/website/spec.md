# Spec Delta

## ADDED Requirements

### Requirement: The hero links the app to the devices
The homepage hero SHALL show a wireframe drawing behind its text:
- a few of people's devices around the headline, as faint outlines;
- a link rising from behind the app screenshot below the text to each device, dashed for a friend's device away from home;
- short amber pulses that travel along each link from the app, with the device's outline lighting up when a pulse arrives.

The drawing SHALL be decorative only: hidden from assistive technology, never catching clicks, never covering or crossing the hero's text or making the page scroll sideways. It SHALL show no pulses or blinking when the visitor asks for reduced motion.

#### Scenario: A wide screen
- **WHEN** a visitor opens the homepage at 1440 pixels wide
- **THEN** four devices surround the headline, each linked to the app screenshot, and amber pulses run along the links

#### Scenario: A phone
- **WHEN** a visitor opens the homepage at 390 pixels wide
- **THEN** the devices are left out so the text and screenshot have the room, and the page does not scroll sideways

#### Scenario: Reduced motion
- **WHEN** a visitor who prefers reduced motion opens the homepage
- **THEN** the drawing shows no moving pulses
