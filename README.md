# Ekrain SMS service

A desktop app for sending SMS on macOS and Windows, using QuickSend’s single SMS API and the sender ID **Ekrain**. This is an outgoing-only service: it does not receive or manage recipient replies.

## Use the app

1. Open **Settings**, confirm the QuickSend account email, and paste your API key from the QuickSend dashboard. The key is encrypted with macOS Keychain / Windows DPAPI; it is never included in source or exported backups.
2. Enter a name and a **10-digit Sri Lankan mobile number starting with 07**, such as `0771234567`. The mobile field accepts digits only; letters, spaces, symbols, and international prefixes are not accepted. A warning appears for fewer or more than 10 digits, and sending is disabled until the number is valid. A valid number automatically creates the contact; names are optional. Edits save automatically after a short pause. An invalid or duplicate number keeps the previous saved details intact.
3. Type a message, click **Send message**, check the recipient and preview, and click **Send now**. Your QuickSend account must have credit and an approved `Ekrain` sender ID.
4. Search the sidebar by name or number to reopen contacts. Editing a contact does not change recipient information recorded in older messages. Message drafts are saved with contacts.
5. Open **All message history** to search message content or filter statuses. **Export backup** saves contacts, drafts, and message records as JSON, without account credentials.

English, Sinhala, Tamil, and emoji are supported. The composer estimates GSM-7/Unicode SMS segments; QuickSend determines actual billing. Messages are limited to 2,000 UTF-16 units in this app.

## Run and test

Install Node.js 24, then:

```sh
npm ci
npm start
```

```sh
npm test
npm run test:desktop
```

The desktop test opens Electron, uses an isolated temporary profile, and replaces the network transport. It never sends real SMS. It verifies contact editing/search, encrypted credentials, Unicode, sending results, preserved history, drafts, and restart persistence.

To smoke-test a built app without changing its contacts or sending SMS, use `npm run test:packaged -- "path/to/app/executable"`. On macOS the executable is inside `Ekrain SMS service.app/Contents/MacOS/Ekrain SMS service`. A live QuickSend send is intentionally left to the operator because it contacts the recipient and incurs account charges.

## Build installers

```sh
# On macOS: separate Intel and Apple Silicon DMG/ZIP files
npm run build:mac

# On Windows: combined installer plus separate x64 and ia32 installers
npm run build:win
```

Output is in [release/](release/). Windows builds produce a combined installer that selects the correct architecture plus separate `win-x64` and `win-ia32` installers. The [GitHub Actions workflow](.github/workflows/build.yml) builds both platforms when manually run or on a version tag, and uploads the installers as workflow artifacts. Building Windows installers on Windows is recommended. Cross-building is supported by electron-builder where its required tooling is available.

| Platform | Architecture | Target |
| --- | --- | --- |
| macOS 12 or later | Apple Silicon / ARM64 | DMG and ZIP |
| macOS 12 or later | Intel / x64 | DMG and ZIP |
| Windows 10 | 32-bit / ia32 | NSIS installer |
| Windows 10 or 11 | 64-bit / x64 | NSIS installer |

Windows 11 has no 32-bit edition. Electron is pinned to **43.8.13** because Electron 44 and newer removed Windows ia32 builds. Monitor Electron 43’s support lifecycle; retaining 32-bit compatibility will eventually require a separate legacy release or another runtime. macOS builds use an ad-hoc signature and are not notarized; Windows installers are unsigned. Public distribution should use Apple Developer signing/notarization (override `build.mac.identity`) and Windows code signing; these credentials are not included in this project.

## API and history semantics

The integration follows the supplied *QuickSend API Documentation V2.4*: HTTPS `POST https://quicksend.lk/Client/api.php?FUN=SEND_SINGLE`, Basic Auth with account email and API key, and JSON `{ "senderID": "Ekrain", "to": "0771234567", "msg": "..." }`.

The supplied PDF does **not** specify response schemas. The app recognizes explicit boolean success/status flags and status strings `success`, `accepted`, or `sent`. Explicit failure flags, failure status strings, and HTTP 4xx responses are recorded as failed. Other responses, HTTP 5xx errors, interrupted requests, and timeouts remain **Unconfirmed**. The sanitized gateway response is available in each history entry. Once a real response is available, add its documented schema and a fixture to [src/domain.js](src/domain.js) and [test/domain.test.js](test/domain.test.js).

**Accepted** means the gateway accepted the request, not that a handset received it. QuickSend delivery-log endpoints require a separately activated plugin and are not used. There are no automatic retries. An interrupted send remains in local history, marked unconfirmed on the next launch. Check QuickSend before resending an uncertain request.

## Local data

Contacts and message history are stored as an atomic JSON file in Electron’s per-user app data folder:

- macOS: `~/Library/Application Support/ekrain-sms/`
- Windows: `%APPDATA%/ekrain-sms/`

The internal package name and app ID remain unchanged after the display-name update, preserving the existing data location. `workspace.json` holds contacts, drafts, and history; `credentials.json` holds the email and an OS-encrypted API key. Contacts/messages are readable by the current OS user and are not encrypted. They are not synced between computers. A corrupted workspace causes startup to stop without overwriting the file. Back up or export this folder regularly. To restore a JSON export, close the app and replace `workspace.json` with that export. Credentials must be set up separately on each computer.

The renderer runs with Node integration disabled, context isolation, sandboxing, and a restrictive content security policy. Only the main process can access credentials, local storage, or the fixed QuickSend endpoint. The app allows one instance at a time and records each send before making the API request.
