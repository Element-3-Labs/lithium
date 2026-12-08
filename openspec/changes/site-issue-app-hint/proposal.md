## Why
Issues declared from the website arrive without context. The apps' own "Declare an issue" knows the page and what was playing and can attach a diagnostic report, so people who use Lithium should be pointed there.

## What Changes
- The website's "Declare an issue" dialog opens with a note: declare it from the app (profile menu → Declare an issue), which can attach the diagnostic report.

## Impact
- `apps/site/src/components/FeedbackDialog.astro`.

Also: the form fields had a transparent background, the same as the dialog, so they were hard to see. `.input` now has the page's darker background (recessed into the dialog), a stronger border, and a hover and focus border.
