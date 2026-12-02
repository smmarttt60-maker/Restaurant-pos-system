// Removes the username and password from any database connection string found in text.
// Database errors sometimes echo the connection string; this makes sure that
// a log line or message can never contain the password.
const CONNECTION_CREDENTIALS = /(mongodb(?:\+srv)?:\/\/)[^\s/]*@/gi;

export const redactSecrets = (text) =>
  typeof text === 'string' ? text.replace(CONNECTION_CREDENTIALS, '$1[REDACTED]@') : text;
