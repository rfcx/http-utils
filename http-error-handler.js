const httpError = require('./http-error')
const { ValidationError, ForbiddenError, EmptyResultError, UnauthorizedError } = require('./errors')
const { safeError } = require('./safe-error')

function httpErrorHandler (req, res, fallbackMessage) {
  return (err) => {
    if (err instanceof ValidationError) {
      return httpError(req, res, 400, null, err.message)
    }
    if (err instanceof UnauthorizedError) {
      return httpError(req, res, 401, null, err.message)
    }
    if (err instanceof ForbiddenError) {
      return httpError(req, res, 403, null, err.message)
    }
    if (err instanceof EmptyResultError) {
      return httpError(req, res, 404, null, err.message)
    }
    // Never log `err` raw: an AxiosError carries the caller's Authorization
    // header (config.headers + request._header). See safe-error.js.
    console.log(safeError(err))
    return httpError(req, res, 500, err, fallbackMessage)
  }
}

module.exports = httpErrorHandler