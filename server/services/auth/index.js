import express from 'express';
import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import connectDB from './config/db.js';
import router from './routes/auth.route.js';

dotenv.config();

const PORT = process.env.PORT || 8001;

const app = express();

app.use(express.json());
app.use(cookieParser());
app.use('/', router);

app.get('/', (req, res) => {
  res.send({message: 'Hello from the Auth service!'});
});

app.listen(PORT, () => {
  console.log(`Auth service is running on port ${PORT}`);
  connectDB();
});