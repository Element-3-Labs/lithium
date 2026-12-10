## ADDED Requirements

### Requirement: Equalizer while converting
A playback request MAY carry an equalizer curve: ten gains in dB (31, 62, 125, 250, 500 Hz, 1, 2, 4, 8 and 16 kHz) and a preamp in dB, each between -12 and 12. The server SHALL reject a request whose curve has another number of gains, or a gain or preamp out of range or not a number. A curve with a gain or preamp other than zero SHALL force a conversion of the audio (no direct play, no copied audio), with the curve applied as the web's equalizer applies it: the preamp, a low shelf at 31 Hz and a high shelf at 16 kHz (slope 1), and peaking filters at Q 1.41 for the other bands. The decision's reasons SHALL say the audio is converted for the equalizer. A flat curve, or none, SHALL leave the decision unchanged.

#### Scenario: A song with the Rock preset
- **WHEN** a device that plays FLAC files asks for a FLAC song with the Rock curve
- **THEN** the song is converted, its audio goes through the preamp and the ten filters, and the reasons say it's converted for the equalizer

#### Scenario: A flat curve
- **WHEN** the same device asks for the song with a flat curve
- **THEN** the song plays as its original file

#### Scenario: A curve out of range
- **WHEN** a request carries a gain of 20 dB
- **THEN** the server answers 400 and starts no session
