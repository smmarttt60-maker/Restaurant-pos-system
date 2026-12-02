// Structured (JSON) logging with secrets removed.
// Logs are meant for you and for tools, not for customers. Never log passwords,
// cookies or tokens: the redaction list below is a safety net in case one slips in.
import pino from 'pino';
import { redactSecrets } from './redact.js';

export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  'password',
  'newPassword',
  'currentPassword',
  'temporaryPassword',
  'token',
  'sessionId',
  'recoveryCode',
  'recoveryCodes',
  'mongodbUri',
  'uri',
  '*.password',
  '*.newPassword',
  '*.currentPassword',
  '*.temporaryPassword',
  '*.token',
  '*.sessionId',
  '*.recoveryCode',
  '*.recoveryCodes',
  '*.mongodbUri',
  '*.uri',
  '*.*.password',
  '*.*.token',
  // PINs and device secrets (offline sign-in and device enrollment). These do not exist yet,
  // but must never reach a log once they do, so the names are covered in advance.
  'pin',
  'newPin',
  'currentPin',
  'managerPin',
  'pinVerifier',
  'deviceCredential',
  'deviceSecret',
  'privateKey',
  '*.pin',
  '*.newPin',
  '*.currentPin',
  '*.managerPin',
  '*.pinVerifier',
  '*.deviceCredential',
  '*.deviceSecret',
  '*.privateKey',
  '*.*.pin',
  '*.*.deviceCredential',
  '*.*.deviceSecret',
];

const serializeError = (err) => {
  const base = pino.stdSerializers.err(err);
  return { ...base, message: redactSecrets(base.message), stack: redactSecrets(base.stack) };
};

// `destination` is optional; tests pass a stream to capture what was logged.
export const createLogger = ({ level = 'info' } = {}, destination) =>
  pino(
    {
      level,
      base: { service: 'pos-backend' },
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: { level: (label) => ({ level: label }) },
      redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
      serializers: { err: serializeError },
    },
    destination
  );
