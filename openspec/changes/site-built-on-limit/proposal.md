## Why
With fuller project lists, the open source block on feature, media and device pages grew long. Those pages should name the main few and leave the rest to the documentation.

## What Changes
- The block shows the first five projects of a page's list; docs pages show their whole list, and the Credits page every project.
- Page lists are ordered most important first.

## Impact
- `BuiltOn.astro` (an `all` prop), `DocsLayout.astro`, the order of some `builtOn` lists.
