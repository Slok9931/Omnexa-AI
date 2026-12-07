import axios from "axios";

export const getMessages = async (id) => {
    try {
        const {data} = await axios.get(`${process.env.CHAT_SERVICE_URL}/get-messages`, { conversationId: id });
        return data
    } catch (error) {
        return [];
    }
}