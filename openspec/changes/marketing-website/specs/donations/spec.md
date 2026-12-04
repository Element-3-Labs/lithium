# Spec Delta

## Purpose
Lets visitors donate any amount to the Lithium project and, if they choose, appear on a public donor board ranked by the total they have given.

## ADDED Requirements

### Requirement: Donation form
`/donate` SHALL let a visitor pick a preset amount (5, 10, 25, 50) or type a custom one, choose a currency (CHF, EUR, USD), enter an optional display name (up to 40 characters) and message (up to 140 characters), and choose whether to appear on the donor board. Appearing on the board SHALL be off by default. Submitting SHALL send the visitor to a Stripe Checkout page for that amount; a successful payment SHALL return them to a thank-you page, a cancelled one to `/donate`.

#### Scenario: Public donation
- **WHEN** a visitor donates 25 EUR as "Mia" with "Show me on the donor board" checked and pays
- **THEN** they land on the thank-you page and "Mia" appears on the board

#### Scenario: Default is anonymous
- **WHEN** a visitor donates without touching the board checkbox
- **THEN** their name and message never appear on the board

### Requirement: Checkout validation
The checkout endpoint SHALL accept only an amount that is a whole number of cents between 1.00 and 10,000.00, a currency from the allowlist, a name and message within their limits with control characters removed, and a boolean board choice. Any other input SHALL get `400` with a message the form shows, and no Stripe session SHALL be created.

#### Scenario: Amount too small
- **WHEN** the form sends 0.50
- **THEN** the endpoint responds `400` and the form says the minimum is 1.00

#### Scenario: Unknown currency
- **WHEN** a request sends currency `XYZ`
- **THEN** the endpoint responds `400`

### Requirement: No database
The site SHALL store no donation itself: Stripe's completed Checkout sessions SHALL be the only record. Only sessions created by this site (marked in their metadata) and actually paid SHALL count, with the amount Stripe charged. Visitor-provided names and messages SHALL be checked again (length, control characters) before they are shown. No email or card data SHALL reach the site.

#### Scenario: Another payment on the account
- **WHEN** the Stripe account also has a payment that didn't come from the donate form
- **THEN** it does not appear on the board

#### Scenario: Unpaid session
- **WHEN** a Checkout session is completed but not paid
- **THEN** it does not count

### Requirement: Donor board
The board SHALL list donors who opted in, grouped by display name, ranked by total given (converted to one display currency), highest first, showing at most 50 entries, with the top three visually distinguished. It SHALL also show how many donations were made anonymously, without amounts per person. A donation a maintainer lists as hidden (by its Stripe session id, in the site's settings) SHALL not count on the board. The board SHALL be cached for at most 5 minutes. If the board cannot load, the page SHALL say so and the donation form SHALL still work.

#### Scenario: Ranking
- **WHEN** "Mia" gave 10 and 30 EUR and "Leo" gave 35 EUR
- **THEN** Mia (40) is ranked above Leo (35)

#### Scenario: Hidden entry
- **WHEN** a maintainer hides a donation whose message is abusive
- **THEN** it disappears from the board and its amount no longer counts

#### Scenario: Board unavailable
- **WHEN** the board endpoint fails
- **THEN** `/donate` shows that the board could not load and the form still submits
