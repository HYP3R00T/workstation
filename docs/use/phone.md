---
title: On your phone
description: Open Workstation on your phone or another computer, at home over your own Wi-Fi and everywhere else over Tailscale.
order: 9
---

Your computer does the work. The phone shows it, and lets you answer.

## Connect your phone

1. Put the app on your phone. The file ending in `.apk` is among each release's [files on GitHub](https://github.com/HYP3R00T/workstation/releases). It needs Android.

2. On the computer, open **Preferences, Connect a device**, or search for it with Ctrl+K. Turn on one way in, or both:

    - **Home network** is for the Wi-Fi your computer is on. Nothing has to be installed, and everything sent is encrypted. Everyone on that Wi-Fi can then reach the sign-in page, and nobody gets in without a code from you.
    - **Tailscale** works at home and away. Install [Tailscale](https://tailscale.com) on the computer and the phone, and sign in to the same account on both. The page tells you what is still missing.

3. Press **Show the code**. In the app, press **Scan the code** and allow the camera. The app reads the code on your phone and keeps no picture.

Your phone's camera app reads the code too, and opens the app once it is installed. No code at hand, but Tailscale on both? Choose **Type the address instead** in the app and compare the six digits.

In a terminal, `workstation phone` does the same and shows the code there. Because a program could run it too, the phone then waits until you press **Allow** in Workstation on the computer.

A code works once, for five minutes. Whoever scans it can do what you can, answers on cards included, so show it only to your own phone.

With both on, the phone takes the home network when your computer is there and Tailscale everywhere else, so at home Tailscale can be off. You never choose, and you never sign in again as long as you open the app once in 30 days.

## Connect another computer

Choose **Another computer** on the same page and open the address it shows. The browser version has to be on for this: `workstation web on`. Press **Ask to sign in** there. It shows six digits, and the same digits appear on your computer. Press Allow if they match.

At the home address the browser warns once that it does not know the certificate. Your computer made it itself, so no authority has signed it.

## When it does not connect

- **The first time over Tailscale** can take a minute, while it gets its certificate.
- **At home, nothing answers.** A firewall on the computer may be in the way. The page shows the command that lets your home network through. Some routers also keep devices on a guest Wi-Fi apart.
- **Another VPN is on.** Some VPNs block the home network. Look for a setting such as "allow local network" in it.
- **There is no page Connect a device.** Your Workstation is older than the app. [Update it](../start/install.md) first.
- **The app may not use the camera.** Allow it in the app's permissions in Android's settings, or point your phone's own camera app at the code.
- **The computer sleeps.** It has to be awake to answer.

> **Not for the internet.** Never use a tunnel that is open to everyone.

## Lost your phone

Open **Preferences, Connect a device** and sign it out under Connected devices. The others stay signed in. If it had Tailscale, remove it from your Tailscale network too.

To let nobody in any more, turn both ways off.
