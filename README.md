# PssstPad (Whisper/Broadcast)

[![npm](https://img.shields.io/badge/npm-CB3837?logo=npm&logoColor=fff)](#)
[![Electron](https://img.shields.io/badge/Electron-2B2E3A?logo=electron&logoColor=fff)](#)
[![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=fff)](#)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow)](https://opensource.org/licenses/MIT)

> An always-on-top desktop sticky note and workspace utility built with Electron, featuring an interactive drawing/note canvas and an integrated terminal. Available in both **Global (Cloud-synced)** and **LAN (Local)** versions.

---

## Features

- **Always-on-Top Overlay:** Frameless, transparent sticky note interface designed to stay accessible over your workflow.
- **Interactive Canvas:** Powered by Fabric.js for sketching, and freeform note-taking.
- **Integrated Terminal:** Embedded pseudo-terminal powered by `xterm.js`.
- **Dual Modes:**
  - **Global Version:** Syncs notes and workspace state to the cloud via PostgreSQL (Supabase).
  - **LAN Version:** Lightweight local/network mode with zero external cloud database dependencies.

---

## Tech Stack

| Layer               | Technology                                 |
| ------------------- | ------------------------------------------ |
| **Frontend**        | HTML, CSS, JavaScript, xterm.js, Fabric.js |
| **Backend / App**   | Electron, Node.js, node-pty                |
| **Database**        | PostgreSQL (Supabase)\*                    |
| **Build & Tooling** | electron-vite, Vite, electron-builder      |

_\*Only on Global Version_

---

## Prerequisites

- [Node.js](https://nodejs.org) (v18+ recommended)
- npm
- Windows OS (for `.exe` packaging via `electron-builder`)

---

## Installation & Setup

1. **Clone the repository:**

   ```bash
   git clone https://github.com/Liam-Reid1/StickyNoteDS.git
   cd StickyNoteDS
   ```

2. **Install dependencies:**

   ```bash
   npm install
   ```

3. **Configure Environment Variables (Global Version only):**
   Create a `.env` file in the root directory and add your Supabase credentials:
   ```env
   VITE_SUPABASE_URL=your_supabase_project_url
   VITE_SUPABASE_ANON_KEY=your_supabase_anon_key
   ```

---

## Running in Development

- **Run Global Version (with Supabase):**

  ```bash
  npm run dev
  ```

- **Run LAN Version (Local):**

  ```bash
  npm run lan
  ```

- **Run Tests:**
  ```bash
  npm test
  npm run terminal
  ```

---

## Building the Windows `.exe`

Packaged installers and portable executables are generated inside the `dist/` directory.

- **Build Global Version `.exe`:**

  ```bash
  npm run dist:global
  ```

- **Build LAN Version `.exe`:**
  ```bash
  npm run dist:lan
  ```

---

## Project Structure

```text
StickyNoteDS
├── README      # That's where we are now :)
├── data
│   └── data.json     # relevent note data
├── electron.vite.config.js
├── package-lock.json
├── package.json
├── resources
│   ├── sticky_note_global.ico
│   └── sticky_note_lan.ico
├── src
│   ├── main
│   │   ├── main-global     # Electron main (global) process
│   │   │   ├── config.js
│   │   │   ├── index.js
│   │   │   ├── ipc     # Communication
│   │   │   │   ├── commandIpc.js
│   │   │   │   ├── noteIpc.js
│   │   │   │   └── terminalIpc.js
│   │   │   ├── store.js
│   │   │   ├── supabase.js
│   │   │   └── windows     # Electron windows
│   │   │       ├── animations.js
│   │   │       ├── noteWindow.js
│   │   │       └── terminalWindow.js
│   │   └── main-lan      # Electron main (lan) process
│   │       ├── config.js
│   │       ├── index.js
│   │       ├── ipc     # Communication
│   │       │   ├── commandIpc.js
│   │       │   ├── noteIpc.js
│   │       │   └── terminalIpc.js
│   │       ├── lanSync.js
│   │       ├── pairing.js
│   │       ├── state.js
│   │       ├── store.js
│   │       ├── udp.js
│   │       └── windows     # Electron windows
│   │           ├── animations.js
│   │           ├── noteWindow.js
│   │           └── terminalWindow.js
│   ├── preload     # Context-isolated preload scripts
│   │   ├── notePreload.js
│   │   └── terminalPreload.js
│   └── renderer      # Frontend UI
│       ├── note      # Note Frontend
│       │   ├── colourlogic.js
│       │   ├── drawinglogic.js
│       │   ├── imagelogic.js
│       │   ├── note.html
│       │   ├── notelogic.js
│       │   └── notestyle.css
│       └── terminal      # Terminal Frontend
│           ├── config.js
│           ├── index.html
│           ├── pairing.js
│           ├── renderer.js
│           ├── terminalFactory.js
│           └── terminalstyle.css
└── tests     # Testing note/terminal
    ├── terminaltest.js
    └── test.js
```

---

## License

This project is licensed under the **MIT License**.
