import express from 'express';
import connectDB from './config/db.js';
import 'dotenv/config';
import router from './routes/agent.route.js';

const PORT = process.env.PORT || 8003;

const app = express();

app.use(express.json());
app.use("/", router);

app.get('/', (req, res) => {
  res.send({message: 'Hello from the Agent service!'});
});

app.listen(PORT, () => {
  console.log(`Agent service is running on port ${PORT}`);
  connectDB();
});