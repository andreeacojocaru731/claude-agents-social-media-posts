# Security rules
- Encryption at rest is done in the backend before the INSERT: AES-256-GCM, random 12-byte IV per record, auth tag stored, key from `ENCRYPTION_KEY` (32 bytes, base64).
- Encrypt image bytes AND sensitive metadata (title/description). Store `iv` and `tag` with the row.
- Never commit `.env*` (except `.env.example`). Never log keys, plaintext, or image bytes.
- The DB must never receive plaintext image data; the browser never talks to the DB.
- Verify uploaded file type by magic bytes, not only by the client-sent MIME type.
- Return generic error messages to the client; details only in server logs.
- Key rotation: store a `key_version` column so keys can be rotated later.
