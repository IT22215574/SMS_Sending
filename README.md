# Ekrain SMS service

A desktop app for sending SMS on macOS and Windows, using a single SMS API and the sender ID **Ekrain**. This is an outgoing-only service: it does not receive or manage recipient replies.

## Use the app

1. Open **Settings**, confirm the account email, and paste your API key from your account dashboard. The key is encrypted with macOS Keychain / Windows DPAPI; it is never included in source or downloaded backups.
2. Enter a name and a **10-digit Sri Lankan mobile number starting with 07**, such as `0771234567`. The mobile field accepts digits only; letters, spaces, symbols, and international prefixes are not accepted. A warning appears for fewer or more than 10 digits, and sending is disabled until the number is valid. A valid number automatically creates the contact; names are optional. Edits save automatically after a short pause. An invalid or duplicate number keeps the previous saved details intact.
3. Type a message, click **Send message**, check the recipient and preview, and click **Send now**. Your SMS account must have credit and an approved `Ekrain` sender ID. An accepted request displays **Message was accepted.**
4. Search the sidebar by name or number to reopen contacts. Editing a contact does not change recipient information recorded in older messages. Message drafts are saved with contacts.
5. Open **All message history** to search message content or filter statuses. **Download encrypted backup** saves contacts, drafts, and all message records with their original timestamps in a password-protected `.csv` file, without account credentials. Enter and confirm a password of at least 12 characters. Save the file outside your computer before resetting it, and keep the password safe: it cannot be recovered.
6. On a new or reset computer, install the app, open **All message history → Restore backup**, enter the backup password, and select the CSV file. The app verifies it and shows contact/message counts before asking to replace the current workspace. Cancel to keep your current data. Restore preserves original IDs, recipients, text, statuses, and timestamps; it does not resend messages. Unfinished requests become **Unconfirmed**. Configure your account credentials again on a new computer. Restored data can be backed up again at any time.

English, Sinhala, Tamil, and emoji are supported. The composer estimates GSM-7/Unicode SMS segments; the SMS provider determines actual billing. Messages are limited to 2,000 UTF-16 units in this app.

Backups use AES-256-GCM authenticated encryption and a password-derived scrypt key with a fresh random salt and nonce. The CSV contains an encrypted payload, not readable spreadsheet rows. Editing encrypted content, using the wrong password, or restoring malformed records fails without changing your workspace. The current format accepts files up to 50 MB. Legacy plaintext JSON exports are not accepted by the restore UI. Password protection detects tampering without the password; it does not certify messages against edits by someone who knows the password or controls the computer. The local working database remains readable by the current OS user.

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

The desktop test opens Electron, uses an isolated temporary profile, and replaces the network transport. It never sends real SMS and closes the app automatically after testing. Use `npm start` for normal use. It verifies contact editing/search, encrypted credentials, Unicode, sending results, encrypted backup download/restore, preserved history, drafts, and restart persistence.

To smoke-test a built app without changing its contacts or sending SMS, use `npm run test:packaged -- "path/to/app/executable"`. On macOS the executable is inside `Ekrain SMS service.app/Contents/MacOS/Ekrain SMS service`. A live send is intentionally left to the operator because it contacts the recipient and incurs account charges.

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

The integration follows the supplied *SMS API Documentation V2.4*: HTTPS `POST https://quicksend.lk/Client/api.php?FUN=SEND_SINGLE`, Basic Auth with account email and API key, and JSON `{ "senderID": "Ekrain", "to": "0771234567", "msg": "..." }`. The provider hostname is required for the API connection; provider branding is not shown in the app.

The supplied PDF does **not** specify response schemas. The app recognizes explicit boolean success/status flags and status strings `success`, `accepted`, or `sent`. Explicit failure flags, failure status strings, and HTTP 4xx responses are recorded as failed. Other responses, HTTP 5xx errors, interrupted requests, and timeouts remain **Unconfirmed**. Sanitized response details are retained in stored records and encrypted backups but are not displayed in the app. Once a real response is available, add its documented schema and a fixture to [src/domain.js](src/domain.js) and [test/domain.test.js](test/domain.test.js).

**Accepted** means the gateway accepted the request, not that a handset received it. Delivery-log endpoints require a separately activated plugin and are not used. There are no automatic retries. An interrupted send remains in local history, marked unconfirmed on the next launch. Check your account dashboard before resending an uncertain request.

## Local data

Contacts and message history are stored as an atomic JSON file in Electron’s per-user app data folder:

- macOS: `~/Library/Application Support/ekrain-sms/`
- Windows: `%APPDATA%/ekrain-sms/`

The internal package name and app ID remain unchanged after the display-name update, preserving the existing data location. `workspace.json` holds contacts, drafts, and history; `credentials.json` holds the email and an OS-encrypted API key. Contacts/messages are readable by the current OS user and are not encrypted. They are not synced between computers. A corrupted workspace causes startup to stop without overwriting the file. Download encrypted backups regularly and use **Restore backup** to restore them. Restoring replaces contacts and history only; existing account settings remain unchanged. Credentials must be set up separately on each new computer.

The renderer runs with Node integration disabled, context isolation, sandboxing, and a restrictive content security policy. Only the main process can access credentials, local storage, or the fixed QuickSend endpoint. The app allows one instance at a time and records each send before making the API request.
