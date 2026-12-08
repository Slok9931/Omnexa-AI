import { getAuth } from 'firebase-admin/auth';
import { getFirebaseApp } from '../config/firebase.js';
import User from '../models/user.model.js';
import crypto from 'crypto';
import redis from '../../../shared/redis/redis.js';

export const login = async (req, res) => {
  try {
    const { token } = req.body;
    if (!token) {
      return res.status(400).json({ message: 'A Firebase ID token is required' });
    }
    const auth = getAuth(getFirebaseApp());
    const decodedToken = await auth.verifyIdToken(token);
    let user = await User.findOne({ firebaseUid: decodedToken.uid });
    if (!user) {
      user = await User.create({ firebaseUid: decodedToken.uid, email: decodedToken.email, name: decodedToken.name, avatar: decodedToken.picture });
    }
    const sessionId = crypto.randomUUID();
    await redis.set(`session-${sessionId}`, JSON.stringify({ userId: user._id , name: user.name , email: user.email , avatar: user.avatar }), 'EX', 60 * 60 * 24 * 7);
    res.cookie('sessionId', sessionId, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', maxAge: 24 * 60 * 60 * 1000 * 7 });
    return res.status(200).json({ user });
  } catch (error) {
    res.status(500).json({ message: `Login error: ${error.message}` });
  }
};

export const logout = async (req, res) => {
  try {
    const sessionId = req.cookies?.sessionId;
    await redis.del(`session-${sessionId}`);
    res.clearCookie('sessionId');
    return res.status(200).json({ message: 'Logged out successfully' });
  } catch (error) {
    res.status(500).json({ message: `Logout error: ${error.message}` });
  }
};