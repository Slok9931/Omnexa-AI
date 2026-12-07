import api from "../utils/axios";

export const getMessages = async (id) => {
    try {
        const {data} = await api.post("/chat/get-messages", { conversationId: id });
        return data
    } catch (error) {
        return [];
    }
}