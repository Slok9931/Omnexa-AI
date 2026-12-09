import api from "../utils/axios";

export const getPreferences = async () => (await api.get("/preferences")).data;
export const updatePreferences = async (changes) => (await api.put("/preferences", changes)).data;
