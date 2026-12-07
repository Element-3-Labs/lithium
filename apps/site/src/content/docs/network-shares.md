---
title: Libraries on network shares
description: "Use folders on a NAS or another computer as a library, without setting anything up on the server's computer."
group: Looking after the library
order: 3
builtOn: [smb2]
---

Your media doesn't have to be on the computer that runs Lithium. It can sit on a NAS (a small storage box on your network) or in a shared folder on another computer. Lithium signs in to that shared folder itself, with the open-source [smb2](https://github.com/vdavid/smb2) library, so there is nothing to connect or "mount" on the server's computer first.

This works with the usual file sharing of Windows, macOS and most NAS boxes, known as SMB.

## Adding a share

In your server's **Settings**, open **Network shares** and choose **Add a network share**.

1. **Address**: where the shared folder is, such as `smb://nas.local/media`. If you only know the device's name, enter just that (`smb://nas.local`): Lithium lists the folders it shares.
2. **Username** and **Password**: the account you use to open that folder from another computer.
3. Choose **Test connection**. It says "Connected" with what it found, or why it can't connect.
4. Choose **Add share**.

With **Advanced** on, you can also give the share a **Name** and a **Domain**, if your network uses one.

The password is stored encrypted on the server and never shown again.

## Making it a library

Open **Libraries** and choose **Add library**. In the folder picker, switch from "This server's folders" to your share, marked "(network share)". Open the folder you want, choose it, and finish adding the library as usual.

Lithium then scans it like any other folder. Changes made from other computers show up within seconds. Every share is also checked every five minutes, which catches changes made on the NAS itself.

## When the share can't be reached

NAS boxes go to sleep, computers get turned off, Wi-Fi drops. When a share stops answering:

- its library says "Offline: can't reach…" on the Libraries page;
- its titles stay in the library, with their watch history;
- the rest of Lithium keeps working.

Lithium keeps trying on its own. In **Network shares**, each share shows its state: "Connected", or "Can't connect" with the reason and since when. **Check now** tries again at once.

Common reasons, and what to do:

- **"the sign-in failed"**: check the username and password, then **Edit** the share.
- **"the server can't be found"**: the device is off or its name changed.
- **"the server refused the connection"**: file sharing is turned off on that device.
- **"access was denied"**: the account can't open that folder.

## Permission to write

To browse and play, the account only needs to read the folder. Some things also write to it:

- importing downloads into that library;
- organizing, which renames and moves files into tidy folders;
- saving artwork or info files next to your media, if you chose that for the library.

For those, give the account permission to write on the NAS. Lithium writes each file under a temporary name first and only renames it once it is complete, so a failed write never leaves a half-copied file. See [Downloads](/docs/downloads/) for imports.

## Common questions

**Can I remove a share?**
Only when no library uses it. Remove the share's folders from those libraries first.

**My library is already on a share I opened on the server's computer. Should I switch?**
You can. Edit the library and replace its folder with the same folder on the network share. Its titles, watch history and artwork stay.

**Does it work with any NAS?**
It should work with any device that shares folders over SMB. It's tested with Samba, the file sharing most NAS boxes use.

**Where can I read the technical details?**
See the network shares part of [Networking](/docs/networking/).
