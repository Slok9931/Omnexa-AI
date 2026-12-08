import { createProxyMiddleware } from 'http-proxy-middleware';
import { INTERNAL_KEY_HEADER, USER_ID_HEADER } from '../../shared/http/internalAuth.js';

/**
 * Reverse proxy to one downstream service.
 *
 * Security: identity headers are stripped from the incoming request first, so
 * a browser can never spoof `X-User-Id`; they are then set from the verified
 * session. Responses are streamed (needed for Server-Sent Events).
 */
export const createServiceProxy = ({ target, mountPath, targetPath = '', internalKey, logger }) =>
  createProxyMiddleware({
    target,
    changeOrigin: true,
    pathRewrite: { [`^${mountPath}`]: targetPath },
    proxyTimeout: 5 * 60 * 1000,
    on: {
      proxyReq: (proxyReq, req) => {
        proxyReq.removeHeader(USER_ID_HEADER);
        proxyReq.removeHeader(INTERNAL_KEY_HEADER);
        if (req.user?.userId) proxyReq.setHeader(USER_ID_HEADER, String(req.user.userId));
        if (internalKey) proxyReq.setHeader(INTERNAL_KEY_HEADER, internalKey);
        if (req.id) proxyReq.setHeader('x-request-id', req.id);
      },
      error: (error, req, res) => {
        logger.error({ err: error, requestId: req.id, target }, 'proxy error');
        if (res.headersSent || typeof res.status !== 'function') return res.end?.();
        return res
          .status(502)
          .json({ message: 'Upstream service unavailable', code: 'UPSTREAM_UNAVAILABLE' });
      },
    },
  });
