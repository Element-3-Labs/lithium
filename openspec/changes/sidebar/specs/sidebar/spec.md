# Spec Delta

## Purpose
The app's sidebar: what it shows, in which order, and how each person arranges it.

## ADDED Requirements

### Requirement: Arrangement per person
`GET /api/v1/me/sidebar` SHALL return the signed-in person's arrangement (`order`, `hidden` entry ids, `playlists_open`), the default (empty lists, open) until set. `PUT` SHALL replace it; more than 500 entries or an id of 0 or more than 120 characters SHALL respond `400`. Each account SHALL keep its own.

#### Scenario: On another device
- **WHEN** a person hides a library and moves another to the top, then opens Lithium on another device
- **THEN** the sidebar there is arranged the same way

### Requirement: Sidebar layout
The sidebar SHALL show the logo, a row of icon buttons (Search, Discover, Calendar, and Requests for people who may request), then Home, the libraries and Playlists in the person's order without the hidden ones, entries never placed following in the default order. Playlists SHALL fold, its state kept with the arrangement, and show at most three pinned playlists then "All playlists". The person's menu SHALL hold Switch profile, Settings, Customize the sidebar, Offline (when something is kept offline) and the servers they manage. With keys, Up from the first entry SHALL reach the icon row.

#### Scenario: Fits
- **WHEN** a person has 8 libraries and 8 pinned playlists on a 1280×800 window
- **THEN** the sidebar shows them without scrolling
