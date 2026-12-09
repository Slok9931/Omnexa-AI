import axios from "axios";
import { toApiError } from "./apiError";

export const API_URL = import.meta.env.VITE_SERVER_URL;

let onUnauthorized = () => {};

/** Lets the app react (sign the user out) when any request answers 401. */
export const setUnauthorizedHandler = (handler) => {
  onUnauthorized = handler;
};
export const notifyUnauthorized = () => onUnauthorized();

const api = axios.create({
  baseURL: API_URL,
  withCredentials: true,
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const apiError = toApiError(error);
    // The session probe (/me) is expected to 401 for signed-out visitors.
    if (apiError.status === 401 && !error.config?.url?.endsWith("/me")) onUnauthorized();
    return Promise.reject(apiError);
  },
);

export default api;
