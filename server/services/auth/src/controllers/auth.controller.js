import crypto from 'node:crypto';
import { SESSION_COOKIE, SESSION_TTL_SECONDS, sessionKey } from '../../../../shared/session.js';
import { unauthorized } from '../../../../shared/errors.js';

const toPublicUser = (user) => ({
  _id: user._id,
  name: user.name,
  email: user.email,
  avatar: user.avatar,
  preferences: user.preferences,
});

/**
 * @param {object} deps
 * @param {object} deps.User              mongoose model
 * @param {object} deps.redis             ioredis-compatible client
 * @param {() => {verifyIdToken: Function}} deps.getFirebaseAuth
 * @param {object} deps.config
 */
export const createAuthController = ({ User, redis, getFirebaseAuth, config }) => ({
  login: async (req, res) => {
    const { token } = req.valid.body;

    let decoded;
    try {
      decoded = await getFirebaseAuth().verifyIdToken(token);
    } catch (error) {
      throw unauthorized('Invalid or expired Google sign-in token', { cause: error });
    }

    const profile = { name: decoded.name, avatar: decoded.picture, lastLoginAt: new Date() };
    // Upsert avoids the find-then-create race when two tabs sign in at once.
    const user = await User.findOneAndUpdate(
      { firebaseUid: decoded.uid },
      { $set: profile, $setOnInsert: { email: decoded.email } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );

    const sessionId = crypto.randomUUID();
    await redis.set(
      sessionKey(sessionId),
      JSON.stringify({ userId: user._id, name: user.name, email: user.email, avatar: user.avatar }),
      'EX',
      SESSION_TTL_SECONDS,
    );
    res.cookie(SESSION_COOKIE, sessionId, {
      httpOnly: true,
      secure: config.NODE_ENV === 'production',
      sameSite: config.COOKIE_SAMESITE,
      maxAge: SESSION_TTL_SECONDS * 1000,
    });
    return res.json({ user: toPublicUser(user) });
  },

  logout: async (req, res) => {
    const sessionId = req.cookies?.[SESSION_COOKIE];
    if (sessionId) await redis.del(sessionKey(sessionId));
    res.clearCookie(SESSION_COOKIE);
    return res.json({ message: 'Logged out successfully' });
  },
});
