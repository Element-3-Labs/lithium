## ADDED Requirements

### Requirement: Play and its menu of ways to play
A playable title's (or a show's next episode's) Play SHALL play at once, from the best reachable copy: the person's own before a linked server's, then the higher resolution, then HDR. A ▾ beside it (for a pointer: keys and remotes stop on Play alone), a long press, holding OK or Enter, a right-click or the Menu key on Play SHALL open a menu offering, each when it applies: From the start; for a show or season, From the first episode and A random episode; each copy (when there is more than one, or one is on a linked server), the default marked and an unreachable one disabled; Play with… (audio track, subtitles and quality chosen before it starts); Play from the server instead of this device's copy; Play on…; Watch trailer. The menu SHALL be usable with a keyboard or a remote alone.

#### Scenario: From the start
- **WHEN** the person opens Play's menu on a movie they stopped at 0:05 and chooses From the start
- **THEN** it plays from the beginning

#### Scenario: Play with…
- **WHEN** the person chooses Play with…, English subtitles and 4 Mb/s, then Play
- **THEN** the player starts with those subtitles shown and that quality chosen

#### Scenario: A title on two servers
- **WHEN** an episode is on two of the person's servers and they press Play
- **THEN** the best copy plays at once, and Play's menu lists both copies with the default marked

#### Scenario: A remote
- **WHEN** in TV mode the person holds OK on Play
- **THEN** the menu opens, and → from Play doesn't stop on the ▾
