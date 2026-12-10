# Proposal

## Why

Titles, albums and songs give the app their colours: a focused tile tints the page, and a playing song themes the whole app. Stations and radios didn't. Their pictures (a station's logo, a radio's mosaic) were kept without colours until the server next started, their tiles never tinted the page, and "Made for you" radios had no colours at all.

## What Changes

- The server reads a station's or radio's colours when it saves its picture, and makes its usual sizes again. Without a picture, it has none.
- Ready-made radios (`GET /radio/suggested`) carry `colors`, from the first of their albums that has some.
- Web: station, radio and Made for you tiles tint the page when focused or hovered, as poster tiles do. A playing station themes the app as a song does.
- Apple TV: Made for you tiles tint the page when focused. Station and radio tiles already did, from the item's colours.
