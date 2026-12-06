import express from 'express';
import dotenv from 'dotenv';
import connectDB from './config/db.js';

dotenv.config();

const PORT = process.env.PORT || 8002;

const app = express();

app.use(express.json());

app.get('/', (req, res) => {
  res.send({message: 'Hello from the Chat service!'});
});

app.listen(PORT, () => {
  console.log(`Chat service is running on port ${PORT}`);
  connectDB();
});