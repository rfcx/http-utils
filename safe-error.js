// safeError(err) — a log-safe summary of an error (2026-12-10).
//
// WHY: httpErrorHandler used to `console.log(err)`. For an AxiosError, Node's
// util.inspect prints err.config.headers.Authorization and the raw
// err.request._header string, i.e. the CALLER'S BEARER TOKEN, into pod logs
// (which are shipped to and retained by the log store). Seen in production
// 2026-12-09: 4 live user tokens logged by ingest-service during an upstream 500.
// Request-logging middleware redaction never sees this path.
//
// WHAT IS KEPT: name, message, stack (what an operator needs to debug a 500),
// the HTTP status / method / path (query string dropped) of a failed outbound
// request, and the error's own PRIMITIVE fields (e.g. pg's code/severity/routine)
// except any whose key names credential-bearing material. Nested objects
// (config, request, response, headers) are never walked. Any JWT-shaped or
// `Bearer <x>` substring left in a kept string is masked as a last line.

const DENY_KEY = /auth|token|secret|passw|cookie|header|config|request|response|session|credential|apikey|api_key/i
const JWT = /ey[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}(\.[A-Za-z0-9_-]*)?/g
const SCHEME = /\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{8,}/gi
const MAX = 2000

function mask (s) {
  if (typeof s !== 'string') { return s }
  const out = s.replace(JWT, '[REDACTED-JWT]').replace(SCHEME, '$1 [REDACTED]')
  return out.length > MAX ? out.slice(0, MAX) + '…' : out
}

function pathOnly (url) {
  if (typeof url !== 'string') { return undefined }
  const q = url.indexOf('?')
  return q === -1 ? url : url.slice(0, q)
}

function safeError (err) {
  if (err === null || err === undefined) { return err }
  if (typeof err !== 'object') { return mask(String(err)) }
  const out = {}
  out.name = mask(err.name || (err.constructor && err.constructor.name) || 'Error')
  if (err.message !== undefined) { out.message = mask(String(err.message)) }
  for (const key of Object.keys(err)) {
    if (DENY_KEY.test(key) || key === 'message' || key === 'stack' || key === 'name') { continue }
    const v = err[key]
    if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) {
      out[key] = mask(v)
    }
  }
  if (err.isAxiosError || (err.config && typeof err.config === 'object')) {
    const c = err.config || {}
    out.request = {
      method: c.method ? String(c.method).toUpperCase() : undefined,
      baseURL: pathOnly(c.baseURL),
      url: pathOnly(c.url)
    }
    if (err.response && typeof err.response === 'object') { out.status = err.response.status }
  }
  if (err.cause && typeof err.cause === 'object') {
    out.cause = { name: mask(err.cause.name), message: mask(String(err.cause.message)) }
  }
  if (err.stack) { out.stack = mask(String(err.stack)) }
  return out
}

module.exports = { safeError }