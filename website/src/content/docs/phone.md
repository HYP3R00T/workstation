---
title: On your phone
description: Open Workstation on your phone, over a private network that only your own devices reach.
group: Use
order: 9
---

Your computer does the work. The phone shows it, and lets you answer.

## Set it up with Tailscale

Workstation answers only this computer until you say otherwise. A private network such as Tailscale can hand on what your phone asks.

1. Install [Tailscale](https://tailscale.com) on the computer and the phone, and switch on HTTPS certificates in its settings.

2. On the computer, run:

    ```sh
    workstation web on
    tailscale serve --bg 7431
    ```

3. It prints an address. Give that to Workstation:

    ```sh
    workstation phone https://your-computer.your-network.ts.net
    ```

4. Open the address on the phone and press **Ask to sign in**. It shows six digits.

5. The same digits appear on the computer. Press Allow if they match.

> **Not for the internet.** Whoever is signed in on the phone can do what you can, answers on cards included. Never use a tunnel that is open to everyone.

## The Android app

There is a small app for Android, for the things you need away from the computer: your projects, what needs you, conversations and studios. It signs in the same way. When a release has it, the file ending in `.apk` is among the release's [files on GitHub](https://github.com/HYP3R00T/workstation/releases).

## Lost your phone

Open **Preferences, System, Signed-in browsers** and sign it out. Then remove it from your private network.

To close the address for good, run `workstation phone off`.
