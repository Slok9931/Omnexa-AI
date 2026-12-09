import api from "../utils/axios";

/** Best effort: the UI signs the user out locally whether or not this succeeds. */
export const logOut = async () => {
  try {
    await api.get("/auth/logout");
  } catch {
    /* the session cookie expires on its own */
  }
};

export const loginWithToken = async (token) => (await api.post("/auth/login", { token })).data.user;
