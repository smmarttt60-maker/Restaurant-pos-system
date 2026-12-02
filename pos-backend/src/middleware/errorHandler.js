// The ONE place where every error becomes a response. All errors look the same:
//   { "error": { "code": "...", "message": "...", "requestId": "..." } }
// Unexpected errors are logged in full (for you) but the customer only sees a generic
// message: no stack traces, no database details, in any environment.
import { AppError } from '../lib/AppError.js';

const GENERIC_500 = { status: 500, code: 'INTERNAL_ERROR', message: 'Something went wrong on our side.' };

// Errors thrown by the JSON body reader carry a `type` we can recognise.
const describe = (err) => {
  if (err instanceof AppError) return { status: err.status, code: err.code, message: err.message };

  switch (err?.type) {
    case 'entity.parse.failed':
      return { status: 400, code: 'INVALID_JSON', message: 'The request body is not valid JSON.' };
    case 'entity.too.large':
      return { status: 413, code: 'PAYLOAD_TOO_LARGE', message: 'The request body is too large.' };
    case 'encoding.unsupported':
    case 'charset.unsupported':
      return { status: 415, code: 'UNSUPPORTED_MEDIA_TYPE', message: 'This content encoding is not supported.' };
    case 'request.aborted':
    case 'request.size.invalid':
    case 'stream.encoding.set':
    case 'entity.verify.failed':
      return { status: 400, code: 'BAD_REQUEST', message: 'The request could not be read.' };
    default:
      return GENERIC_500;
  }
};

export const createErrorHandler = ({ logger }) =>
  // Express recognises an error handler by its 4 parameters, so `_next` must stay.
  (err, req, res, _next) => {
    if (res.headersSent) {
      // The response already started; the only safe thing is to end the connection.
      res.destroy();
      return;
    }

    const { status, code, message } = describe(err);
    const log = req.log ?? logger;
    if (status >= 500) {
      log.error({ err, code }, 'request failed');
    } else {
      log.warn({ code, status }, 'request rejected');
    }

    res.status(status).json({ error: { code, message, requestId: req.id } });
  };
