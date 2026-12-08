import express from 'express';
import dotenv from 'dotenv';
import proxy from 'express-http-proxy';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import protect from './middleware/auth.middleware.js';
import { getCurrentUser } from './controllers/user.controller.js';
import { proxyHeader } from './utils/proxyHeader.js';
import morgan from 'morgan';

dotenv.config();

const PORT = process.env.PORT || 8000;

const app = express();

app.use(cors({
  origin: process.env.CLIENT_URL,
  credentials: true
}));

app.use(morgan('dev'));

app.use(cookieParser());

app.use('/auth', proxy(process.env.AUTH_SERVICE_URL));
app.use('/chat', protect, proxyHeader(process.env.CHAT_SERVICE_URL));
app.use('/agent', protect, proxy(process.env.AGENT_SERVICE_URL));
app.get('/me', protect, getCurrentUser);

app.get('/', (req, res) => {
  res.send({message: 'Hello from the Gateway!'});
});

app.listen(PORT, () => {
  console.log(`Gateway is running on port ${PORT}`);
});