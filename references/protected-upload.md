# Protected temporary upload

Use this contract for every `asset upload`. The CLI implements it; prefer the CLI over handwritten HTTP.

## Sequence

1. Read one local JPG, PNG or WEBP, validate its size and extension, and compute SHA-256 locally.
2. Call `POST /api/v1/assets/uploads/init` with bearer authentication:

```json
{
  "filename": "product.png",
  "content_type": "image/png",
  "size": 12345,
  "sha256": "64-lowercase-hex-characters",
  "role": "product",
  "client_request_id": "stable-request-id"
}
```

3. If init returns a completed upload with an asset, treat it as an idempotent replay and return the sanitized response.
4. Otherwise send the original bytes with `PUT` to the returned `upload_url`. Copy every returned `required_headers` entry exactly. Do not attach the Yuanjing bearer token, cookies or additional application headers. Reject redirects.
5. Call `POST /api/v1/assets/uploads/complete` with bearer authentication and `{ "upload_id": "aupl_..." }`.
6. Keep only the returned public `asset.id` and safe upload status.

The server verifies ownership, expiry, content type, byte length, metadata, SHA-256 and decoded image content before registration. Init, complete and abort require `assets:write`. None starts generation or charges credits.

## Failure and abort

After init returns a pending `upload_id`, any PUT or complete failure must trigger one best-effort `POST /api/v1/assets/uploads/abort` with that ID. Preserve the original error if abort also fails. Do not abort an idempotently completed upload.

Do not automatically switch to `POST /api/v1/assets/upload`. Retrying with another transport could create ambiguous duplicate state. Reuse the same client request ID only when retrying the same bytes and metadata.

## Secret handling

- Keep `upload_url` and `required_headers` in memory only for the PUT.
- Never print them in JSON, normal output, errors, logs or conversation state.
- Never expose or request the internal object key.
- Send `Authorization: Bearer ...` only to Yuanjing API endpoints, never to the signed storage URL.
- Accept HTTPS signed URLs. The bundled CLI permits HTTP only when both API and signed URL are loopback addresses for deterministic local tests.

## Explicit local development

`asset upload --file <path> --local-dev` uses the legacy multipart endpoint only when `YUANJING_API_BASE_URL` is loopback. It exists for local service development and must never be selected as a production fallback.

SQLite Asset and Job persistence is entirely server-side. Clients continue using public IDs, versions and idempotency keys; they must not inspect, upload or synchronize database files.
