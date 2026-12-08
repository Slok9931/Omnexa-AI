/** Session constants shared by the auth service (writer) and the gateway (reader). */
export const SESSION_COOKIE = 'sessionId';
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
export const sessionKey = (sessionId) => `session-${sessionId}`;
