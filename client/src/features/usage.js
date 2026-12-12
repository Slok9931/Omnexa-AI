import api from "../utils/axios";

/** Usage summary for the signed-in user. */
export const getUsage = async () => (await api.get("/agent/usage")).data;
