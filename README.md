# Ekrain SMS service

A desktop app for sending SMS on macOS and Windows, using a single SMS API and the sender ID **Ekrain**. This is an outgoing-only service: it does not receive or manage recipient replies.

## Use the app

1. Open **Settings**, confirm the account email, and paste your API key from your account dashboard. The key is encrypted with macOS Keychain / Windows DPAPI; it is never included in source or downloaded backups.
2. Enter a name and a **Sri Lankan mobile number**, such as `0771234567` or `+94771234567`. Spaces are removed automatically when typing or pasting, including spaces copied from a contact. Valid `+94` numbers are converted to the standard 10-digit `07` format for saving and sending. Letters, other country codes, and unsupported punctuation are rejected; sending stays disabled until the number is valid. Click the soft lavender **Create contact** button on the right to save the name and number without a message or SMS account setup; names remain optional. You can also enter a message as before: a valid recipient is saved automatically with the message draft. Saved names and numbers are read-only until you click the light blue **Edit** button on the right. Click **Save** to apply changes or **Cancel** to restore the saved details. An invalid or duplicate number keeps the previous saved details intact. Save or cancel contact edits before sending or leaving the editor. Message drafts save automatically outside contact editing.
3. Type a message, click **Send message**, check the recipient and preview, and click **Send now**. Your SMS account must have credit and an approved `Ekrain` sender ID. An accepted request displays **Message was accepted.**
4. Search the sidebar by name or number to reopen contacts. Editing a contact does not change recipient information recorded in older messages. Message drafts are saved with contacts.
5. Open **All message history** to search message content or filter statuses. **Download encrypted CSV** saves contacts, drafts, and all message records with original timestamps in an encrypted `.csv` file, without account credentials. Enter and confirm a password of at least 4 characters (longer is safer). First complete admin setup in **Backup passwords**. New backup passwords are automatically saved in the local encrypted admin vault. Keep a separate safe copy for restoring on another computer. Keep the file somewhere safe outside your computer before resetting it.
6. On a new or reset computer, open **All message history → Restore backup** and enter the original backup password and select the encrypted CSV backup. Password confirmation is only required for downloading. Older password-free JSON backups can still be restored without a password. The app validates it and shows contact/message counts before asking to replace the current workspace. Cancel to keep current data. Restore preserves original IDs, recipients, text, statuses, and timestamps; it does not resend messages. Unfinished requests become **Unconfirmed**. Configure account credentials again on a new computer.
7. In the same history area, use **Names and contact numbers** to download contacts or a blank template in **CSV** or **Excel (.xlsx)**. These files contain only `name` and `phone` columns. Edit or add rows in Excel or a CSV editor, save, then choose **Upload CSV / Excel**. Keep both headers and use plain values, without formulas. Format phone cells as Text to retain the leading zero; imports also restore a zero dropped from a nine-digit mobile number. Names are optional; numbers must be unique, with 10 digits starting with 07. Uploads accept up to 10,000 contacts and 10 MB. Invalid rows reject the entire upload. After confirmation, matching phone numbers update names, and new numbers create contacts. Drafts and history are preserved. Changing a phone number in the file creates a new contact; omitting rows does not delete existing contacts.
8. Open **Bulk SMS**, select recipients from the first six contacts (three columns on wider windows), or search by name or number to find others. **Select visible** selects only the six or fewer displayed results. Selections stay selected across searches and appear below as wrapping chips; click a chip’s **×** to remove that recipient. Then enter a message, and review the recipients and estimated SMS parts before confirming. Requests run sequentially with an individual history record and result for every attempted recipient. **Stop after current SMS** leaves the remaining recipients unsent. There are no automatic retries or automatic restarts of a bulk send. Check history and your account dashboard before resending unconfirmed requests. Bulk message text is retained in the open screen but is not saved as a draft across app restarts.

English, Sinhala, Tamil, and emoji are supported. The composer estimates GSM-7/Unicode SMS segments; the SMS provider determines actual billing. Messages are limited to 2,000 UTF-16 units in this app.

New backups use AES-256-GCM authenticated encryption with a fresh random salt and nonce, and a 256-bit key derived from the password using scrypt. The CSV contains encryption metadata and an encrypted payload, not readable contact or message rows. Wrong passwords and modified ciphertext are rejected before the workspace changes. Older encrypted CSV backups can be restored here with their original password. Password fields clear after each backup attempt. New backup passwords are saved in the local encrypted admin vault; successfully restored encrypted backups are also recorded when an admin is configured. Existing files cannot have their unknown passwords recovered automatically. The maximum input backup size is 50 MB; new backups allow up to 35 MB of plaintext before encryption and Base64 encoding. Contact CSV/Excel downloads remain readable files for editing names and phone numbers; use encrypted backups to protect the complete workspace. Previously downloaded JSON files remain unencrypted. Restore an old JSON file and download a new encrypted CSV to create a protected copy.

## Admin backup passwords

Open **Backup passwords** in the sidebar. The first person to complete setup becomes this computer’s admin. Enter an admin mobile number, a password of at least **4 characters**, and confirmation, then click **Send OTP**. The configured SMS account sends a six-digit code to that number; account credit and SMS charges apply. Enter the code within 5 minutes to finish setup. OTPs are not saved in contacts, message history, or backups. Resends require a 60-second wait, with at most five requests per hour and five verification attempts per code.

After setup, sign in with the admin password. The sign-in popup closes and opens a full **Backup passwords** page with one row per backup showing the filename, saved date, identifier, and password. Passwords are masked until **Show password** is clicked. Use **Change password** at the top right of that page to enter the current password and matching new passwords (minimum 4 characters). No OTP is required for password changes; OTP is used only during initial admin setup. This changes admin access only; existing backup files keep their original passwords. Five incorrect sign-in or current-password attempts block authentication for five minutes, including across app restarts. Admin access locks after five minutes, when leaving the passwords page, when clicking **Lock**, on reload, or when the app loses focus.

The vault is encrypted using operating-system secure storage (macOS Keychain / Windows DPAPI); admin passwords are stored as salted scrypt hashes inside it. The vault is local to this computer and excluded from workspace backups and contact exports. Restoring a workspace does not replace its admin. Admin-only access is enforced in the main process, not just hidden in the UI. It is an application access control, not a security boundary against someone controlling the same operating-system account or modifying the app. Four-character passwords offer limited resistance to guessing; use longer passwords when possible. There is no forgotten-admin-password reset in this version. Keep the admin and backup passwords safely outside this computer for recovery after loss or reset.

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

The desktop test opens Electron, uses an isolated temporary profile, and replaces the network transport. It never sends real SMS and closes the app automatically after testing. Use `npm start` for normal use. It verifies contact editing/search, encrypted credentials, Unicode, single and bulk sending, encrypted CSV backup download/restore, wrong-password rejection, legacy JSON restore, admin OTP setup, vault access and password changes, contact import/Excel export, preserved history, drafts, and restart persistence.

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

The supplied PDF does **not** specify response schemas. The app recognizes explicit boolean success/status flags and status strings `success`, `accepted`, or `sent`. Explicit failure flags, failure status strings, and HTTP 4xx responses are recorded as failed. Other responses, HTTP 5xx errors, interrupted requests, and timeouts remain **Unconfirmed**. Sanitized response details are retained in stored records and backups but are not displayed in the app. Once a real response is available, add its documented schema and a fixture to [src/domain.js](src/domain.js) and [test/domain.test.js](test/domain.test.js).

**Accepted** means the gateway accepted the request, not that a handset received it. Delivery-log endpoints require a separately activated plugin and are not used. There are no automatic retries. An interrupted send remains in local history, marked unconfirmed on the next launch. Check your account dashboard before resending an uncertain request.

## Local data

Contacts and message history are stored as an atomic JSON file in Electron’s per-user app data folder:

- macOS: `~/Library/Application Support/ekrain-sms/`
- Windows: `%APPDATA%/ekrain-sms/`

The internal package name and app ID remain unchanged after the display-name update, preserving the existing data location. `workspace.json` holds contacts, drafts, and history; `credentials.json` holds the email and an OS-encrypted API key. Contacts/messages are readable by the current OS user and are not encrypted. They are not synced between computers. A corrupted workspace causes startup to stop without overwriting the file. Download backups regularly and use **Restore backup** to restore them. Restoring replaces contacts and history only; existing account settings remain unchanged. Credentials must be set up separately on each new computer.

The renderer runs with Node integration disabled, context isolation, sandboxing, and a restrictive content security policy. Only the main process can access credentials, local storage, or the fixed QuickSend endpoint. The app allows one instance at a time and records each send before making the API request.
