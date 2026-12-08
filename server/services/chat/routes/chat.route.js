import express from 'express';
import { createConversation, getConversations, saveMessage, getMessages, updateConversation } from '../controllers/chat.controller.js';

const router = express.Router();

router.get('/create-conversation', createConversation);
router.get('/get-conversations', getConversations);
router.post('/update-conversation', updateConversation);
router.post('/save-message', saveMessage);
router.post('/get-messages', getMessages);

export default router;