import api from "../utils/axios";

export const logOut = async () => {
    try {
        const { data } = await api.get('/auth/logout');
        return data;
    } catch (error) {
        return null;
    }
}