import api from "../utils/axios";

/** Resolves the signed-in user, or null for a signed-out visitor. */
const getCurrentUser = async () => {
  try {
    const { data } = await api.get("/me");
    return data;
  } catch {
    return null;
  }
};

export default getCurrentUser;
