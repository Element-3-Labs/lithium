---
title: Raycast
description: "Lithium's command palette in Raycast: the player and the queue, titles to play or queue, and, on servers you run, downloads, requests, jobs and live stats."
group: Build on it
order: 5
---

The Lithium extension for [Raycast](https://www.raycast.com) offers what the app's command palette offers, with the same names, from anywhere on your Mac. It controls any Lithium app you have open, whether that's the desktop app, a browser tab or the TV, at home or away. It goes through your servers, the same way [agents](/docs/mcp/) do.

## Install it

The extension isn't in the Raycast Store yet. To install it from the repository:

1. In a terminal, open `apps/raycast` and run `npm install`, then `npm run dev`. Raycast adds the extension. You can stop the command afterwards, and the extension stays.
2. In Lithium, open **Settings → Agents & API** and make a token named "Raycast". Choose its level:
   - **Everyday use** to control your apps and find titles;
   - **Run the server**, on a server you run, to also manage its downloads, requests and jobs.
3. In Raycast, run **Manage Lithium Servers** and add the server. You need:
   - **Address**: your server, such as `http://192.168.1.10:8730`, or its [public name](/docs/away-from-home/) to use it away from home;
   - **API Token**: the token you just made.

   Add each of your servers, each with its own token. The first one in the list finds your open apps; **Find Apps Through This One** changes it.

## Commands

| Command | What it does |
|---|---|
| **Control Lithium** | Everything the palette offers. **Playback** controls what plays, along with **Queue** and **Move playback**. **Library** has Continue watching and Recently added. Each server you run has its own group. Your app's own pages and actions are there too. Type to filter, or to find a title. |
| **Search Lithium** | Titles on all your servers. Each one can **Play**, **Shuffle**, **Play next**, **Add to queue**, **Resume** or **Open in Lithium**. An artist opens its **Albums**, and an album its **Tracks**, each with the same actions. When nothing matches, it offers titles to request, or to add to the wanted list on servers you run. Before you type, it shows what you were watching. |
| **Lithium Downloads** | Downloads on each server you run, live. Each one can be paused, resumed, moved to the top, or removed, with or without its files. **Pause all**, **Resume all** and **Remove finished** act on all of them. |
| **Lithium Requests** | Requests waiting for you. **Accept**, **Refuse**, or **Refuse with a reason…**. |
| **Lithium Jobs** | What each server is working on, live: what's left, how long it will take, and what it waits for. **Pause**, **Resume** or **Cancel**, when the job allows it. |
| **Lithium Server Stats** | Live gauges: CPU, memory, network, downloads, streams and transcodes, disks, and what's waiting. |
| **Lithium Now Playing** | A menu bar item showing what plays. It has the player's controls, the queue, and **Move playback** to another device. |
| **Lithium Activity** | A menu bar item showing download speed (↓), requests waiting (✉) and jobs running (⚙). Its items open the lists above. |
| **Play or Pause**, **Next Track**, **Previous Track** | No window: give them a hotkey in Raycast's settings. |
| **Ask Lithium** | Words, like a voice command: "play Daft Punk", "pause", "joue Muse". |

In the lists, **Enter** runs the selected row, or opens it when it leads to more. **⌘K** shows every action, and **⌘R** refreshes.

Removing files and replacing a library's info ask before they act.

**Move playback** works like this:
- Music continues on the other device from the same song and second.
- A video opens there and resumes where you were.
- The first device then stops.

## Which app it controls

Raycast controls one of your open apps, in this order:

1. the one you chose with **Control Another App** (⌘⇧A in Control Lithium), while it's open;
2. else the one that's playing;
3. else the desktop app on this Mac;
4. else another desktop app, then the first one.

## When nothing happens

Raycast says why:

| Message | What to do |
|---|---|
| **No Lithium app is open** | Open one, signed in to your first server. |
| **Agents may not control this app** | On that device, turn on **Settings → Devices → Agents**. |
| **The API token can't do that** | Use a token with a higher level: **Everyday use** to control apps, **Run the server** for downloads, requests and jobs. |
| **The API token isn't valid** | It was revoked or expired. Make a new one, then use **Change Token or Address** in Manage Lithium Servers. |
| **The app didn't answer** | It's open but asleep, or its connection dropped. |

The server lists show only servers where you're an admin.
