## ADDED Requirements

### Requirement: Opening the palette
The web UI SHALL open the command palette on **Cmd+P** (macOS) or **Ctrl+P** (other systems) from any page, including while a text field has focus, instead of the browser's print dialog. The same shortcut SHALL close it, and Esc SHALL close it and give focus back to where it was. The navigation SHALL offer an entry "Search or jump to…", showing the shortcut, that opens it. The palette SHALL NOT open in TV mode or over the full-screen player.

#### Scenario: From a text field
- **WHEN** someone types in a filter field and presses Cmd+P
- **THEN** the palette opens with its input focused, and no print dialog shows

#### Scenario: Closed
- **WHEN** they press Esc
- **THEN** the palette closes and the filter field has focus again

### Requirement: What the palette lists
With nothing typed, the palette SHALL list:
- **Recent:** up to 5 titles opened most recently on this device, newest first, each once.
- **Go to:**
  - Home, Search, Discover, Calendar, and Requests (when the person may ask);
  - each library they see, their playlists, Settings, and Profiles (when there are profiles to switch to);
  - for admins, each administered server's Overview, Libraries, Users and Server settings pages.
- **Actions:**
  - "Play" or "Pause" the music (when something is queued);
  - "Turn advanced settings on" or "off";
  - "Switch profile" (when profiles exist), and "Sign out";
  - for admins, "Scan all libraries".

While typing, it SHALL list:
- **Titles** found on every signed-in server, with poster, kind and year, copies of one title merged;
- the places and actions whose names match the text (letters in order, word starts ranked first), at most 5 per group;
- a last row "Search for "<text>"", which opens the Search page with that text.

Titles SHALL update after typing pauses, and only the latest text's results SHALL show. A server that doesn't answer SHALL be left out, and the palette still works.

#### Scenario: A movie by name
- **WHEN** someone types "hea" and Heat is in a library
- **THEN** Heat is listed under Titles with its poster and year, and Enter opens its page

#### Scenario: A place by a few letters
- **WHEN** an admin types "dl set"
- **THEN** "Download settings" is listed under Go to

#### Scenario: Not for everyone
- **WHEN** a person who isn't an admin opens the palette
- **THEN** no server administration pages and no "Scan all libraries" are listed

### Requirement: Keyboard and accessibility
In the palette:
- The arrow keys SHALL move the selection through all rows, wrapping at the ends.
- Enter SHALL open the selected row, and a click SHALL do the same.
- The selected row SHALL be clearly visible and scrolled into view.
- The palette SHALL be a dialog whose input is a combobox controlling a listbox of grouped, labelled options, with the selected option announced. The number of results SHALL be announced as it changes.

#### Scenario: Wrapping
- **WHEN** the last row is selected and the person presses Down
- **THEN** the first row is selected
