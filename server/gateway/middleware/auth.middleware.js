import redis from '../../shared/redis/redis.js';

const protect = async(req, res, next) => {
    try {
        const sessionId = req.cookies?.sessionId;
        if (!sessionId) {
            return res.status(400).json({ message: 'Unauthorized: No session ID found' });
        }
        const sessionData = await redis.get(`session-${sessionId}`);
        if (!sessionData) {
            return res.status(400).json({ message: 'Unauthorized: Invalid session ID' });
        }
        req.user = JSON.parse(sessionData);
        next();
    } catch (error) {
        res.status(500).json({ message: `Authentication error: ${error.message}` });
    }
};

export default protect;