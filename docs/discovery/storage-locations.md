# Where the service keeps its data

Where the background service and the desktop app put their files on Linux: settings, memory notes, the event log, caches and the socket. It follows from [Runtime and background service](runtime-and-service.md) and touches [Memory and agent handoff](memory-and-agent-handoff.md).

> **Note, 2026-12-09:** the folder decision stands. Mentions below of "memory notes" as a data kind, and git-tracking memory, assume a maintained memory layer; see [Memory approach](memory-approach.md). If the leaning holds, the data that matters most is our own copy of conversations plus a search index (rebuildable), and perhaps a tiny hand-written instructions file. That also bears on the open question about the event log: it may double as the conversation log.

Researched 2026-12-09 from the sources listed at the end. Anything not checked against a source is marked **unverified**.

## What the owner decided

Decided 2026-12-09.

- One folder, `~/.workstation`, is the default home for everything Workstation and its agents own: config, memory, state, logs and similar. We do not split across the standard XDG places.
- Source code and project files live elsewhere and are a separate matter. Large media follows the same rule.
- The layout inside `~/.workstation` is still to be designed. It has to grow with requirements we do not know yet, memory being the first (to be discussed next).

Said earlier, before deciding: follow the operating system's conventions where they make sense, and look at how Claude Code and Codex do it. The research below is what that turned up, and the XDG split is kept as the alternative considered.

## The standard places (XDG Base Directory spec, version 0.8)

| Variable          | Default                          | Meant for                                                                                                                                                                                                        |
| ----------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `XDG_CONFIG_HOME` | `~/.config`                      | User-specific configuration                                                                                                                                                                                      |
| `XDG_DATA_HOME`   | `~/.local/share`                 | User-specific data                                                                                                                                                                                               |
| `XDG_STATE_HOME`  | `~/.local/state`                 | State that should survive restarts but is "not important or portable enough for the data directory". Its examples are action history such as logs, and restart state such as open files, layout and undo history |
| `XDG_CACHE_HOME`  | `~/.cache`                       | Non-essential data                                                                                                                                                                                               |
| `XDG_RUNTIME_DIR` | none, set by the system at login | Sockets, named pipes and other non-essential runtime files                                                                                                                                                       |

Other points from the spec:

- Each variable overrides its default. `XDG_DATA_DIRS` and `XDG_CONFIG_DIRS` are search paths for system-wide files (defaults `/usr/local/share:/usr/share` and `/etc/xdg`) and matter little for us.
- The runtime directory must be owned by the user with mode 0700. It is created at first login and removed at full logout, and nothing in it survives a reboot. It may be cleaned up periodically unless files are touched at least every 6 hours. It is local and supports Unix sockets and file locking. It may be memory-backed, so keep large files out.
- `~/.local/bin` is mentioned for user programs but has no variable.
- If `XDG_RUNTIME_DIR` is unset, the spec says to fall back to a similar directory and print a warning.

Applied to us:

| Place   | Would hold                                                                   |
| ------- | ---------------------------------------------------------------------------- |
| config  | Settings, studio configuration, instruction files you write                  |
| data    | Memory notes, installed studio extensions, anything you would be sad to lose |
| state   | Event log, run state, Pi Durable's storage, logs                             |
| cache   | Anything we can rebuild or re-download: thumbnails, downloaded metadata      |
| runtime | The service's socket, lock file and pid                                      |

## How other tools do it

| Tool                  | Where                                                                                                                                       | Follows XDG?                                                                                | Source           |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------- |
| Claude Code           | `~/.claude/` and `~/.claude.json`; override with `CLAUDE_CONFIG_DIR`                                                                        | The docs do not mention XDG. One dotfolder holds everything                                 | Claude Code docs |
| Codex CLI             | `~/.codex`; override with `CODEX_HOME`. SQLite state goes to `CODEX_SQLITE_HOME`, default the same folder                                   | The docs do not mention XDG                                                                 | OpenAI docs      |
| Gemini CLI            | `~/.gemini/` (settings, `GEMINI.md`, `tmp/<project_hash>/`); `GEMINI_CLI_HOME` changes the parent, and it still creates `.gemini` inside it | The docs do not mention XDG                                                                 | Gemini CLI docs  |
| Pi coding agent       | `~/.pi/agent`; override with `PI_CODING_AGENT_DIR`                                                                                          | The docs do not mention XDG                                                                 | Pi docs          |
| gh                    | `$XDG_CONFIG_HOME/gh`, else `~/.config/gh`; `GH_CONFIG_DIR` overrides                                                                       | Yes for config. The page says nothing about state or data                                   | gh manual        |
| git                   | `$XDG_CONFIG_HOME/git/config` or `~/.gitconfig`; both are read if both exist                                                                | Yes, alongside the older dotfile                                                            | git docs         |
| VS Code               | User data `~/.config/Code`; extensions `~/.vscode/extensions`                                                                               | Partly: data under `~/.config`, extensions in a home dotfolder. `--user-data-dir` overrides | VS Code docs     |
| systemd user services | Units in `~/.config/systemd/user`; services can ask for directories                                                                         | Yes, built in (see below)                                                                   | systemd docs     |

What this shows:

- The AI agent CLIs all use one dotfolder in home, each with an environment variable to move it. Not one documents XDG. On this machine the home folder has `.codex`, `.gemini`, `.pi`, `.copilot`, `.agents`, `.hermes` and `.kimi-code` next to the standard `.config`, `.cache` and `.local`.
- Mature, older tools (git, gh, systemd) follow XDG, and git keeps the old path working as well.
- A single folder mixes things with very different lifetimes. Claude Code's `~/.claude` holds hand-written instructions and skills next to transcripts, caches, logs, credentials and a cleanup sweep that deletes files after 30 days by default. Its own docs have to list what is safe to delete and what to keep.
- Even Claude's override is partial: its docs say `child-logs/` stays in `~/.claude` when `CLAUDE_CONFIG_DIR` is set.

## How a systemd user service fits

- systemd can create and own the folders for us. In a user service `RuntimeDirectory=` is `$XDG_RUNTIME_DIR`, `StateDirectory=` is `$XDG_STATE_HOME`, `CacheDirectory=` is `$XDG_CACHE_HOME` and `ConfigurationDirectory=` is `$XDG_CONFIG_HOME`. It sets `$RUNTIME_DIRECTORY`, `$STATE_DIRECTORY` and so on in the service. There is no `DataDirectory=`.
- The runtime directory is removed when the service stops unless `RuntimeDirectoryPreserve=` is set. That suits a socket: a stale socket is removed with the service.
- The unit file itself goes in `~/.config/systemd/user`, so the app installs it there.
- The spec's lifetime rule for the runtime directory matches systemd's lingering. `loginctl enable-linger` keeps a user manager running after logout. Whether `XDG_RUNTIME_DIR` also survives logout while lingering is **unverified**. This is the open lingering question in [Runtime and background service](runtime-and-service.md).
- A Unix socket in `$XDG_RUNTIME_DIR/workstation/` is only reachable by you (mode 0700), which fits "accept only you". The window finds it by the same variable. A fallback is needed when the variable is unset, for example a window started outside a login session.

## XDG split or one `~/.workstation` (considered)

|                                  | XDG split                                                                                                                                                                | One `~/.workstation`                                                              |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| Convention                       | What git, gh and systemd do. Linux users know where to look                                                                                                              | What the agent CLIs do. Easy to explain                                           |
| Backup                           | Back up config and data, skip cache. State is a choice. Tools know which folders are disposable                                                                          | One folder to copy, but cache and logs come along unless excluded                 |
| Git-tracking memory and settings | Put memory in data, instructions and settings in config, and each can be its own repo. The disposable parts are already elsewhere                                        | Needs a `.gitignore` for the machine-written parts, and the repo mixes both kinds |
| Plain files vs SQLite            | Hand-edited files in config and data, SQLite in state. The split matches the idea                                                                                        | The same split by subfolder, but nothing enforces it                              |
| Systemd                          | Fits systemd's directory options directly                                                                                                                                | Works, but we create and manage the folders ourselves                             |
| Socket                           | `$XDG_RUNTIME_DIR` regardless, because a socket should not live in a folder you back up                                                                                  | Same: the socket still goes in the runtime dir                                    |
| Finding things                   | Five locations, so "where is it?" needs a command or a doc                                                                                                               | One place, easy to open and to hand to another agent                              |
| Moving or resetting              | Harder to relocate or delete everything                                                                                                                                  | Delete one folder to reset. One variable to move it all                           |
| Other platforms                  | Windows and macOS have their own conventions, so a library has to map the five places (**unverified**: Rust crates such as `directories`, and Tauri's path API, do this) | Same path everywhere                                                              |

## Suggested

Not agreed. The folder is decided; these are suggestions for working within it.

- Offer one override, `WORKSTATION_HOME`, that moves the whole folder. It helps tests and running a second copy. The default stays `~/.workstation`.
- Keep different lifetimes in different subfolders, because the lesson from `~/.claude` is that mixing them makes cleanup and backup hard. For example: things you edit by hand (settings, instructions), memory notes as plain files that could go in git, machine-written state (the SQLite event log, run state, Pi Durable's storage, logs), and disposable cache. Names and nesting are for the layout design.
- Pi Durable allows one writer per storage, so its storage folder belongs to the service only.
- A subfolder for things that can be rebuilt makes it clear what a backup can skip and what a reset can delete.
- Large media from the video studio stays where you point us, as in [Video studio data and cleanup](project-data-and-cleanup.md).
- Never read or write other tools' folders such as `~/.claude` or `~/.codex`, in line with decision 0005.
- The socket: see the first open question below.

## Open questions

- Where does the socket live? The spec puts sockets in `$XDG_RUNTIME_DIR` (0700, local, cleaned at logout), and systemd's `RuntimeDirectory=` can create it there. A socket inside `~/.workstation` would keep everything in one place but is not cleaned up at logout, may be on a filesystem without socket support (**unverified**), and has a path length limit (**unverified**). Not decided.
- Should the event log, which handoff may rely on, be treated like memory for backup, or as disposable history? The layout design decides.
- Where do our own secrets go, if we ever hold any? Options include the desktop's secret service. **Unverified** and not researched.
- Does `$XDG_RUNTIME_DIR` still exist for a lingering user service with no login? Check on the target machine before relying on it.
- Windows and macOS later: `~/.workstation` is the same path everywhere, but whether that is acceptable there is not looked at.
- What should the app do when `XDG_RUNTIME_DIR` is unset, if the socket goes there?
- What do per-project folders look like, such as a `.workstation/` inside a repository, as `.claude/` and `.gemini/` do? That is a separate question from the user-level folders here.

## Sources

- [XDG Base Directory Specification 0.8](https://specifications.freedesktop.org/basedir/latest/)
- [systemd.exec](https://www.freedesktop.org/software/systemd/man/latest/systemd.exec.html), [systemd.unit](https://www.freedesktop.org/software/systemd/man/latest/systemd.unit.html), [loginctl](https://www.freedesktop.org/software/systemd/man/latest/loginctl.html)
- [Claude Code: the .claude directory](https://code.claude.com/docs/en/claude-directory.md)
- [Codex environment variables](https://learn.chatgpt.com/docs/config-file/environment-variables)
- [Gemini CLI configuration](https://raw.githubusercontent.com/google-gemini/gemini-cli/main/docs/reference/configuration.md)
- [Pi configuration](https://docs.pi.dev/latest/configuration)
- [gh environment help](https://cli.github.com/manual/gh_help_environment)
- [git config](https://git-scm.com/docs/git-config)
- [VS Code portable mode](https://code.visualstudio.com/docs/editor/portable)
