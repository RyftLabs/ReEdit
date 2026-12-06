# How ReEdit uses the `.ryf` project format

This document explains exactly what a ReEdit project file is, how it is made,
how it is opened, and what it does and does not protect. It describes the
RYF v1 container and the ReEdit project bundle that travels inside it.

Everything happens in the browser tab with the Web Crypto API. There is no
server, no upload endpoint, no account and no passphrase escrow. The `.ryf`
file is the only output, and the passphrase is the only way back in.

For implementation, see:

- `src/lib/ryf.ts` — the RYF header, PBKDF2 key derivation, AES-GCM seal/open,
  error codes and filename sanitising.
- `src/editor/projectArchive.ts` — the ZIP project bundle, project validation
  and asset restoration.
- `src/editor/ProjectFileDialog.tsx` — the export/open UI.
- `src/editor/store.ts` — replacing the live editor with a decrypted archive and
  persisting it to the local session.

---

## 1. The short version

A ReEdit project `.ryf` contains:

1. A **40-byte RYF header**.
2. One **AES-256-GCM ciphertext**. The plaintext is a metadata length, UTF-8
   RYF metadata (`v`, `name`, `type`, `size`), then the encrypted payload.
3. The payload is a **ZIP bundle** containing `project.json` and every imported
   source file under `media/`.

The encryption key is derived from the passphrase with **PBKDF2-HMAC-SHA-256**
and **310,000 rounds**, using a fresh **16-byte salt** for every archive. AES-GCM
uses a fresh **12-byte nonce** and a **128-bit authentication tag**.

The entire 40-byte header is passed to AES-GCM as **additional authenticated
data** (AAD), so changing the magic, version, algorithm ids, round count, salt
or nonce makes decryption fail.

A wrong passphrase and a modified file produce the same error. The GCM tag is
the verifier; there is no separate password check to leak information.

---

## 2. How you use it in ReEdit

### Exporting a project

1. Open the editor and clear the clip selection so the **Project** panel is
   visible.
2. In **Project file**, choose **Save .ryf**.
3. Read the source-media size shown in the dialog. The archive includes every
   imported source file, not just clips currently on the timeline.
4. Enter a passphrase of at least **12 characters** twice.
5. Choose **Export .ryf**. The browser downloads `<project-name>.ryf`.

The timeline, tracks, clip trims, transitions, looks, adjustments, transforms,
crops, titles, shapes and media library are all preserved. The cut continues to
autosave locally as before; the `.ryf` is a portable copy you can move to
another device or keep as a backup.

### Opening a project

1. Open the editor's **Project** panel.
2. In **Project file**, choose **Open .ryf** and select the archive.
3. Enter its passphrase and choose **Open archive**.
4. If the current cut has clips, ReEdit asks before replacing it.

Opening an archive replaces the current timeline and local media with the
archive's contents, then rewrites the local IndexedDB session so a reload keeps
the restored project. Export the current cut first if you need to keep it.

The downloaded filename is a convenience. Renaming a `.ryf` to something else
is safe: ReEdit detects the format from the `RYF1` bytes, not the extension. The
Open picker intentionally shows all files so a renamed archive can be chosen;
non-RYF files are rejected before decryption.

---

## 3. Why a ZIP inside an encrypted container

RYF v1 carries one original file. A ReEdit project contains many files, so the
project archive builds one ZIP first:

```
project.json
media/<asset-id>.<ext>
media/<asset-id>.<ext>
...
```

The ZIP uses the **store** method: no compression, no data descriptors and no
encryption of its own. Storing rather than compressing is deliberate — it keeps
the format simple, avoids compression side channels, and makes the ZIP readable
by any standard tool after RYF decryption.

`project.json` is the project manifest. Its shape is:

```json
{
  "format": "reedit-project",
  "version": 1,
  "app": "ReEdit",
  "createdAt": "2026-12-05T12:00:00.000Z",
  "project": {
    "version": 1,
    "name": "My cut",
    "aspect": "16:9",
    "fps": 30,
    "bg": { "kind": "color", "color": "#0b0b10" },
    "tracks": [],
    "clips": [],
    "updatedAt": 1796464000000
  },
  "assets": [
    {
      "id": "asset-id",
      "name": "interview.mp4",
      "kind": "video",
      "type": "video/mp4",
      "entry": "media/assetid.mp4",
      "bytes": 48213,
      "duration": 12.4,
      "width": 1920,
      "height": 1080,
      "thumbs": ["data:image/jpeg;base64,..."]
    }
  ]
}
```

Every clip that uses media keeps its `assetId`. On import, the manifest is
validated against the ZIP entries before anything reaches the editor. A missing
entry, duplicate asset id, wrong byte length, invalid clip timing, an asset on an
incompatible track, or a clip pointing at missing media is rejected as a
damaged archive.

The browser then creates fresh object URLs from the extracted `File` objects
and calls `installProjectArchive()`, which clears the old project, imports the
new assets and replaces the local IndexedDB session.

---

## 4. Byte layout

All integers are big-endian (network byte order).

| Offset | Bytes    | Field      | Meaning                                  |
| ------ | -------- | ---------- | ---------------------------------------- |
| 0      | 4        | magic      | ASCII `RYF1` (`52 59 46 31`)             |
| 4      | 1        | version    | `0x01`                                   |
| 5      | 1        | kdf        | `0x01` = PBKDF2-HMAC-SHA-256             |
| 6      | 1        | cipher     | `0x01` = AES-256-GCM, 128-bit tag        |
| 7      | 1        | flags      | `0x00` (reserved; must be zero)          |
| 8      | 4        | rounds     | PBKDF2 iteration count, uint32 BE        |
| 12     | 16       | salt       | random per archive                       |
| 28     | 12       | nonce      | random per archive (GCM IV)              |
| 40     | n + 16   | ciphertext | payload plus the 128-bit GCM tag          |

The smallest possible file is 56 bytes. ReEdit always writes
`rounds = 310000`; a reader accepts `10,000` through `2,000,000`, rejecting
corrupt or hostile headers. Version 1 requires flags to be zero and only
understands KDF id 1 and cipher id 1.

The plaintext inside the ciphertext is:

```
[ 4 bytes: metadata length ][ UTF-8 JSON metadata ][ ZIP bundle bytes ]
```

The metadata is:

```json
{ "v": 1, "name": "My cut.reedit.zip", "type": "application/zip", "size": 78422 }
```

`name` and `type` are sanitised. `name` is stripped of path segments, control
characters and surrounding whitespace, capped at 255 characters, and falls back
to `file` when unusable. `size` is the exact byte length of the ZIP bundle. The
metadata length must be between 2 bytes and 64 KiB.

---

## 5. Sealing an archive, step by step

`createProjectArchive()` in `src/editor/projectArchive.ts`:

1. Takes the current project and every asset in the media pool.
2. Reads each source `File` into memory.
3. Rejects the archive before encryption if the combined source media is too
   close to the 256 MB RYF limit.
4. Writes each source under `media/<safe-id>.<ext>`, with its original filename,
   MIME type, duration, dimensions and thumbnails in `project.json`.
5. Writes `project.json` first and builds a store-only ZIP.
6. Calls `sealRyf(zip, passphrase, "<project>.reedit.zip", "application/zip")`.

`sealRyf()` in `src/lib/ryf.ts` then:

1. Requires a passphrase of at least 12 characters.
2. Requires a file of at most 256 MB.
3. Reads the whole ZIP into memory.
4. Sanitises the stored name, builds the JSON metadata and checks its length.
5. Builds `[uint32be(metadata length)][metadata][ZIP bytes]`.
6. Draws a fresh 16-byte salt and 12-byte nonce from
   `crypto.getRandomValues`.
7. Derives a non-extractable AES-256-GCM key with PBKDF2-HMAC-SHA-256, the salt
   and 310,000 rounds.
8. Encrypts with `additionalData` set to the 40-byte header and
   `tagLength: 128`.
9. Returns `header || ciphertext || tag` as `application/x-ryf`.

The download itself is named `<project-name>.ryf`. The name inside the RYF
metadata is the name of the decrypted ZIP, not the download name.

---

## 6. Opening an archive, step by step

`openProjectArchive()` decrypts first, then validates the bundle:

1. `openRyf()` checks the RYF size gate (at least 56 bytes, at most 256 MB plus
   1 MB), reads and validates the 40-byte header, and derives the key using the
   header's salt and round count.
2. It decrypts everything after byte 40 with the header nonce and the exact
   40-byte header as AAD. A GCM tag failure becomes
   `Wrong passphrase, or this file was changed after export.`
3. It parses the metadata length, JSON metadata and checks that the remaining
   payload length equals `size`.
4. The returned ZIP is read by the store-only ZIP reader in `src/lib/zip.ts`.
5. `project.json` must be present and must declare
   `format: "reedit-project"` and `version: 1`.
6. Every asset entry is checked for a unique id, a `media/` entry and an exact
   byte length match. Every media clip must point at one of those assets.
7. The project is normalised: tracks, clip timing, transforms, adjustment values,
   transitions, text defaults and shape defaults are validated or filled from
   ReEdit's defaults. Invalid or impossible structures are rejected rather than
   handed to the renderer.
8. The passphrase is discarded. Fresh object URLs are created for the extracted
   media and `installProjectArchive()` replaces the editor state and local
   session.

Nothing is written to disk, uploaded, or sent to another tab. The decrypted
bytes and passphrase exist in memory only for the duration of the operation.

---

## 7. What is protected, and what is visible

**Protected by the ciphertext and GCM tag:**

- the project timeline and all clip metadata;
- every source file;
- original filenames and MIME types;
- the ZIP's internal structure;
- every byte of the 40-byte header, because the header is AAD.

**Visible without the passphrase:**

- that this is an RYF v1 file;
- the KDF, cipher and round count;
- the salt and nonce;
- the approximate ciphertext size (and therefore roughly how large the project's
  source media is). RYF does not pad or attempt to hide file size.

The downloaded `.ryf` filename, its creation time and where you store it are not
protected by the format.

**What RYF does not protect against:**

- a weak passphrase — an attacker with the file can guess offline; 310,000
  PBKDF2 rounds make each guess cost time but do not make a short or common
  phrase safe;
- a compromised device, keylogger, malicious extension or modified copy of
  ReEdit reading memory while the archive is open;
- losing the passphrase. There is no reset, recovery key or back door;
- metadata outside the archive, such as a filename you choose for the `.ryf`;
- platform side channels in the browser's Web Crypto implementation.

The honest summary: RYF gives you a strong, standard, self-contained encrypted
container. Its security is the security of your passphrase and your device.

---

## 8. Limits in this version

| Limit                    | Value              | Reason                                      |
| ------------------------ | ------------------ | ------------------------------------------- |
| Archive file size        | 256 MB             | Web Crypto needs the whole buffer in memory |
| Passphrase minimum       | 12 characters      | Basic resistance to guessing                |
| Filename length          | 255 characters     | Common filesystem limit                     |
| RYF metadata JSON        | 64 KiB             | Sanity bound                                |
| PBKDF2 rounds (accepted) | 10,000 – 2,000,000 | Reject corrupt or hostile headers           |
| Format version           | 1                  | Unknown versions are refused                |
| ZIP entries              | 4,096              | Bound on the project bundle reader          |
| Imported source files    | 2,048              | Bound on the project bundle reader          |

There is no streaming or chunked mode. A project whose source media would push
the archive over 256 MB must have unused media removed first. The dialog shows
the total source-media size before export.

An archive includes every asset currently in the project's media pool, including
media that is imported but not on the timeline. This is intentional: reopening
the project restores the media panel as well as the cut.

---

## 9. Errors you can see

| Code                    | When it appears                                              |
| ----------------------- | ------------------------------------------------------------ |
| `NOT_RYF`               | Too short, or the first four bytes are not `RYF1`             |
| `UNSUPPORTED_VERSION`   | A future RYF format version                                  |
| `UNSUPPORTED_FORMAT`    | Unknown KDF/cipher id, or non-zero flags                     |
| `CORRUPT`               | Invalid round count, metadata, length or project structure    |
| `BAD_PASSWORD`          | GCM tag failure — wrong passphrase or altered file            |
| `PASSWORD_TOO_SHORT`    | Fewer than 12 characters when saving                         |
| `PASSWORD_REQUIRED`     | Empty passphrase when opening                                |
| `FILE_TOO_LARGE`        | Over 256 MB, or source media too close to the limit          |
| `UNSUPPORTED_BROWSER`   | No `crypto.subtle` on an insecure origin or very old browser  |

Browsers expose Web Crypto only on secure origins (`https://` or `localhost`).
Use ReEdit over HTTPS or on localhost.

A damaged ZIP or a manifest that references missing media is reported as an
unreadable project bundle. The current editor is not touched until validation
has succeeded.

---

## 10. Interoperability

Any implementation with PBKDF2-HMAC-SHA-256 and AES-256-GCM can read a ReEdit
`.ryf`:

1. Check `RYF1`, version 1, KDF id 1, cipher id 1, flags 0 and rounds in range.
2. Derive the 32-byte key from the passphrase, header salt and header rounds.
3. Decrypt the remainder with the header nonce and the exact header as AAD.
4. Read `uint32be` metadata length, parse the JSON metadata, and take the
   remaining bytes as the original file. Verify their length equals `size`.
5. Use any ZIP reader to unpack `project.json` and `media/*`.

The decrypted ZIP is a normal store-only ZIP. `project.json` is the contract
between the archive and ReEdit; the RYF layer itself knows nothing about video
editing.

To write an archive that ReEdit can open, produce that ZIP and seal it with the
same RYF v1 procedure. ReEdit's exporter always uses 310,000 rounds; readers
accept a wider range for future versions.

Two details matter for interoperability: all header integers and the metadata
length are big-endian, and the AAD is the exact 40 bytes as written — never a
re-serialised header.

---

## 11. Design principles

1. **No server.** If there is no upload endpoint, there is nothing to breach,
   log or forget to delete.
2. **Standard primitives.** PBKDF2 and AES-GCM are available in every serious
   crypto library; RYF only defines the container around them.
3. **Authenticate everything.** The header is AAD, the payload has a GCM tag,
   and project metadata travels inside the ciphertext.
4. **Fail closed.** A damaged archive is rejected before it can replace the live
   project. It never produces a half-imported timeline.
5. **Keep it readable.** A 40-byte header, one metadata object and a store-only
   ZIP are easy to inspect and reimplement.
