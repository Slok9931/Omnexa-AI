import axios from "axios";

export const getMessages = async (id) => {
    try {
        const {data} = await axios.post(`${process.env.CHAT_SERVICE_URL}/get-messages`, { conversationId: id });
        return Array.isArray(data) ? data : [];
    } catch (error) {
        return [];
    }
}