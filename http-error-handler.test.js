const util = require('util')
const httpErrorHandler = require('./http-error-handler')
const { safeError } = require('./safe-error')
const { ValidationError } = require('./errors')

// FAKE token, JWT-shaped (header.payload.signature) — never a real credential.
const FAKE = 'eyJGQUtFIjoiaGVhZGVyIn0.eyJGQUtFIjoicGF5bG9hZCJ9.RkFLRXNpZ25hdHVyZQ'

// The shape of an AxiosError as util.inspect sees it in production (2026-12-09).
function fakeAxiosError () {
  const err = new Error('Request failed with status code 500')
  err.name = 'AxiosError'
  err.isAxiosError = true
  err.code = 'ERR_BAD_RESPONSE'
  err.config = {
    method: 'get',
    baseURL: 'http://core-api.apps-prod.svc',
    url: '/internal/streams/abc?access_token=' + FAKE,
    headers: { Accept: 'application/json', Authorization: 'Bearer ' + FAKE }
  }
  err.request = { _header: 'GET /internal/streams/abc HTTP/1.1\r\nAuthorization: Bearer ' + FAKE + '\r\n\r\n' }
  err.response = { status: 500, headers: { 'set-cookie': 'sid=' + FAKE }, data: { message: 'boom' } }
  return err
}

function fakeRes () {
  const res = { code: null, body: null }
  res.status = (c) => { res.code = c; return res }
  res.json = (b) => { res.body = b; return res }
  return res
}

function captureLogs (fn) {
  const lines = []
  const spies = ['log', 'error', 'warn'].map(m => jest.spyOn(console, m).mockImplementation((...a) => {
    lines.push(a.map(x => typeof x === 'string' ? x : util.inspect(x, { depth: 10 })).join(' '))
  }))
  try { fn() } finally { spies.forEach(s => s.mockRestore()) }
  return lines.join('\n')
}

describe('httpErrorHandler logging', () => {
  test('a 500 from an AxiosError never logs the bearer token (2026-12-09 regression)', () => {
    const res = fakeRes()
    const out = captureLogs(() => httpErrorHandler({}, res, 'Failed creating an upload.')(fakeAxiosError()))
    expect(res.code).toBe(500)
    expect(out).not.toContain(FAKE)
    expect(out).not.toMatch(/ey[A-Za-z0-9_-]{8,}/)
    expect(out).not.toMatch(/_header/)
  })

  test('the 500 log still carries what an operator needs', () => {
    const out = captureLogs(() => httpErrorHandler({}, fakeRes(), 'x')(fakeAxiosError()))
    expect(out).toContain('Request failed with status code 500')
    expect(out).toContain('ERR_BAD_RESPONSE')
    expect(out).toContain('/internal/streams/abc')
    expect(out).toContain('GET')
    expect(out).toContain('500')
    expect(out).toMatch(/at .*http-error-handler\.test\.js/) // stack kept
  })

  test('pg-style errors keep their primitive diagnostic fields', () => {
    const err = new Error('the database system is shutting down')
    Object.assign(err, { code: '57P03', severity: 'FATAL', routine: 'BackendInitialize' })
    const out = captureLogs(() => httpErrorHandler({}, fakeRes(), 'x')(err))
    expect(out).toContain('57P03')
    expect(out).toContain('FATAL')
    expect(out).toContain('BackendInitialize')
  })

  test('mapped errors are unchanged and not logged', () => {
    const res = fakeRes()
    const out = captureLogs(() => httpErrorHandler({}, res, 'x')(new ValidationError('bad input')))
    expect(res.code).toBe(400)
    expect(res.body.message).toBe('bad input')
    expect(out).toBe('')
  })
})

describe('safeError', () => {
  test('masks a token that reached the message or a primitive field', () => {
    const err = new Error('upstream said Bearer ' + FAKE)
    err.detail = 'token=' + FAKE
    const s = util.inspect(safeError(err))
    expect(s).not.toContain(FAKE)
    expect(s).toContain('[REDACTED')
  })
  test('drops credential-named keys even when primitive', () => {
    const err = new Error('x'); err.authorization = 'Bearer abcdefghijkl'; err.accessToken = 'abcdefghijkl'
    const s = util.inspect(safeError(err))
    expect(s).not.toContain('abcdefghijkl')
  })
  test('non-objects pass through', () => {
    expect(safeError(undefined)).toBeUndefined()
    expect(safeError('plain')).toBe('plain')
  })
})