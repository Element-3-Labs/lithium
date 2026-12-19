# Design

## Payload (fixed: the PostHog dashboards read it)

```
{ version, os: macos|linux|windows|other, install: desktop|server-app|docker|self|manual,
  first_this_week, first_this_month,
  apps_tv, apps_desktop, apps_phone, apps_tablet, apps_browser, apps_other, apps_total,
  // only when first_this_month: devices of the last 30 days
  apps_month_tv, …, apps_month_total }
```

- `install` is `server_update::how()`.
- Devices are the device sessions (`sessions.kind = 'device'`) whose `last_used_at` is within the window. The server has no platform column, so the bucket comes from the session's name, which the apps set (`deviceName()` in the web UI: "Android TV", "iPhone", "iPad", "Desktop app", "Web browser"…; Apple TV: "Apple TV") or which the User-Agent gives ("Chrome on macOS"). A name a person changed by hand falls back to what it still says, else `other`. shortcut: profiles on one device are separate sessions and count twice; a device id per session would fix it.
- `first_this_week` / `first_this_month`: only the day of the last successful send is kept (`settings.usage_last_sent`); sends only move forward in time, so a different ISO week or month than today's means this send is the first of it.

## Schedule

A task started with the server: waits 10 minutes, then checks every hour. It sends when the setting is on, `LITHIUM_USAGE` isn't `off`, and nothing was sent successfully today (UTC). A failure is logged at debug level and retried the next hour. `LITHIUM_USAGE_URL` changes the endpoint; `LITHIUM_USAGE_DELAY` (seconds) shortens the first wait and the interval, for the e2e script.

## Relay

`functions/api/usage.ts` accepts only the keys above (integers 0..100000, the version pattern, the enums), limits 20 counts an hour per IP (the existing `limit.ts`, generalized with a name and a limit), and forwards to `https://eu.i.posthog.com/i/v0/e/` with `event: server_active`, `distinct_id: crypto.randomUUID()`, the fields, `country` and `$geoip_country_code` from `request.cf.country`, `$process_person_profile: false`, `$geoip_disable: true`, `$ip: null`. Without `POSTHOG_USAGE_KEY` it answers 204 and forwards nothing.

## Setup

First-run setup has steps for the account, libraries, information keys, profiles and Plex; none is about the server's own settings, and adding a switch to one would mix concerns. The setting lives in **Server** settings only.
