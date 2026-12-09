# Spec Delta

## Purpose
Lets people send a feature request or an issue report to the Lithium team from the website or the app, and, if they agree, publish it as a GitHub issue they and others can follow.

## ADDED Requirements

### Requirement: Choice to post on GitHub
The website's and the app's feedback forms SHALL show a "Post it on GitHub" box, ticked when the form opens, with a line saying that the title and text become public on GitHub and that the email address and diagnostic report never do. The box SHALL be reachable and toggled with a keyboard or a D-pad alone. Unticked, the message SHALL only be emailed to the team.

#### Scenario: Ticked by default
- **WHEN** a person opens "Request a feature" on the website or in the app
- **THEN** the "Post it on GitHub" box is ticked and the form says what becomes public

#### Scenario: Kept private
- **WHEN** a person unticks the box and sends a feature request
- **THEN** the team receives the email, no GitHub issue is opened, and the form says the message reached the team without an issue link

### Requirement: GitHub issue from feedback
When a message is accepted and its sender asked to post it, lithium.stream SHALL open one issue on Element-3-Labs/lithium. A feature request's issue SHALL take its title and description. An issue report's SHALL take the first line of what happened as its title (cut to the title limit) and hold what happened, the steps when given, the platform and the version. Every issue SHALL be labelled `feature request` or `bug`, and `from website` or `from app`. It SHALL NOT contain the sender's email address, the diagnostic report, an IP address or anything the sender did not write, apart from the platform, the version and a line saying it was sent through the website or the app. An `@name` in the sender's text SHALL NOT notify that GitHub account. A message that does not ask to be posted, including one from an app version that predates the box, SHALL NOT be posted.

#### Scenario: Issue report from the app
- **WHEN** the app sends an issue report "Subtitles don't show" from "LG TV" at version 0.5.2, asking to post it, with a diagnostic report and the email alex@example.com
- **THEN** an issue titled "Subtitles don't show" is opened with the labels `bug` and `from app`, its text holds "LG TV" and "0.5.2", and it holds neither alex@example.com nor any part of the diagnostic report

#### Scenario: Mention in the text
- **WHEN** a feature request's description says "like @octocat suggested"
- **THEN** the issue shows that text and GitHub does not notify the account octocat

#### Scenario: Older app version
- **WHEN** an installed app that doesn't know the box sends a valid message
- **THEN** it is only emailed, as before

### Requirement: Issue link after sending
When an issue was opened, the endpoint SHALL return its number and address, and the form's thank-you state SHALL show "Follow it on GitHub" with the issue number, linking to the issue (opened outside the app), and the address written out for devices without a browser. The team's email SHALL link to the issue, or say the sender kept the message private.

#### Scenario: Link shown
- **WHEN** a person sends a feature request with the box ticked and issue #42 is opened
- **THEN** the thank-you state shows "Follow it on GitHub" with #42, linking to that issue, and the team's email links to #42

### Requirement: Email when GitHub fails
If GitHub refuses or doesn't answer within 10 seconds, or the website has no GitHub token set, the message SHALL still be emailed and the form SHALL say it reached the team, without an issue link; the team's email SHALL say the issue could not be opened. If the email can't be sent but the issue was opened, the endpoint SHALL answer success with the issue link. Only when neither works SHALL the form show the error that the message couldn't be sent.

#### Scenario: GitHub down
- **WHEN** a person sends with the box ticked and GitHub answers 503
- **THEN** the team receives the email saying no issue could be opened, and the form says the message reached the team

#### Scenario: Mail down, issue opened
- **WHEN** the mailer fails but issue #43 is opened
- **THEN** the form shows the thank-you state with #43
