# Kadam Cloud — Windows Desktop Application

Kadam Cloud Desktop packages the existing **Kadam Cloud Web** React + Vite application into a native Windows x64 Electron application (`.exe` installer) while sharing the exact same Supabase PostgreSQL database, `kadam-cloud-files` Storage bucket, Row-Level Security (RLS) policies, authentication, and Express API (`https://kadam-cloud.onrender.com`) with Web and Android.

---

## Architecture Overview

- **Renderer (`src/`)**: Reuses the existing React 19 + Vite + Tailwind CSS dark-mode application with a lightweight desktop bridge (`src/lib/desktopBridge.ts`), frameless Windows titlebar (`src/components/DesktopTitleBar.tsx`), unified upload/download Transfers drawer (`src/components/TransfersPanel.tsx`), and a Windows Desktop settings section (`src/components/DesktopSettingsPanel.tsx`).
- **Main Process (`electron/main.ts`)**: Single-instance desktop shell, Windows System Tray integration, native open/save file dialogs, taskbar upload/download progress, native Windows notifications, keyboard shortcuts (`Ctrl+Alt+K` global toggle + in-app shortcuts), allowlisted `/api/*` backend proxy (`kadam:api-request`), sync & offline storage foundation (`electron/syncFoundation.ts`), and `electron-updater` auto-updates (`electron/updater.ts`).
- **Preload (`electron/preload.ts`)**: Strictly exposes `window.kadamDesktop` via `contextBridge` with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and `webSecurity: true`.
- **Security Validation (`electron/security.ts`)**: Validates external URLs, backend origins, `/api/*` paths, download hosts, renderer IPC sender origins, filenames, and local sync folders (blocking system/OS directories). Service-role secrets are **never** bundled into the desktop client.

---

## Development Setup

### Prerequisites
- Node.js 22+ and npm 10+
- Existing Kadam Cloud `.env` configuration for local full-stack runs (or connect directly to `https://kadam-cloud.onrender.com` via `KADAM_CLOUD_API_URL`)

### Install Dependencies
```bash
npm install
```

### Run Web App (Unchanged)
```bash
npm run dev
```

### Run Windows Desktop App in Development Mode
Starts the Express + Vite development server on port 3000 and opens Kadam Cloud in Electron:
```bash
npm run electron:dev
```

---

## Production Build & Windows `.exe` Installer

### 1. Build Desktop Renderer + Main/Preload Bundles
```bash
npm run build:desktop
```
Outputs:
- `dist/` (renderer bundle built with relative `./` asset base for `file://`)
- `dist-electron/main.cjs` & `dist-electron/preload.cjs`

### 2. Preview Packaged Desktop Locally
```bash
npm run electron:start
```

### 3. Build Windows x64 `.exe` Installer (NSIS)
Run on Windows (or via the `.github/workflows/desktop-windows.yml` workflow on `windows-latest`; cross-building NSIS installers on Linux requires `wine`):
```bash
npm run dist:win
```
Installer output:
- `release/Kadam-Cloud-Setup-<version>-x64.exe`

Unpacked Windows x64 directory build (fast smoke-check, works cross-platform):
```bash
npm run pack:win
```

---

## Testing & Verification

```bash
npm run lint    # TypeScript typecheck
npm test        # Backend, security, and Electron desktop tests
npm run build   # Production Web build (Render deployment unchanged)
```

---

## Keyboard Shortcuts (Windows Desktop)

| Shortcut | Action |
|---|---|
| `Ctrl + Alt + K` | Show / minimize Kadam Cloud from anywhere |
| `Ctrl + U` | Open native Windows file picker to upload |
| `Ctrl + Shift + N` | Create new folder |
| `Ctrl + F` / `Ctrl + K` | Focus search |
| `Ctrl + Shift + T` | Toggle Transfers drawer |
| `Ctrl + 1..5` | Switch between Home, Cloud drive, Photos, Shared, Rubbish bin |
| `Ctrl + ,` | Open Settings |
| `F5` / `Ctrl + R` | Refresh cloud library |

---

## Auto-Updates Architecture

`electron/updater.ts` integrates `electron-updater` targeting GitHub Releases (`ajaykadam510510-web/Kadam-Cloud-Web`). Users can toggle automatic update checks, check manually, download updates in the background, and restart to install inside **Settings → Desktop & sync**.
