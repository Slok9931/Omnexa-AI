import axios from 'axios';
import { AppError } from '../../../shared/errors.js';
import { INTERNAL_KEY_HEADER, USER_ID_HEADER } from '../../../shared/http/internalAuth.js';

/**
 * Small HTTP client for talking to a sibling service as a given user.
 * Upstream 4xx answers keep their status (404 stays 404); anything else
 * becomes a 502 so callers never see raw axios errors.
 */
export const createServiceClient = ({ baseURL, internalKey, name, timeout = 15_000 }) => {
  const http = axios.create({ baseURL, timeout });

  return async ({ userId, method = 'post', url, data, params }) => {
    try {
      const response = await http.request({
        method,
        url,
        data,
        params,
        headers: {
          ...(internalKey && { [INTERNAL_KEY_HEADER]: internalKey }),
          ...(userId && { [USER_ID_HEADER]: String(userId) }),
        },
      });
      return response.data;
    } catch (error) {
      const status = error.response?.status;
      if (status && status >= 400 && status < 500) {
        throw new AppError(status, error.response.data?.message ?? `${name} rejected the request`, {
          code: error.response.data?.code,
          cause: error,
        });
      }
      throw new AppError(502, `The ${name} service is unavailable`, {
        code: 'UPSTREAM_UNAVAILABLE',
        cause: error,
      });
    }
  };
};
