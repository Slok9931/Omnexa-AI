import proxy from 'express-http-proxy'

export const proxyHeader = (serviceURL) => {
    return proxy(serviceURL, {
        proxyReqOptDecorator: (proxyReqOpts, srcReq) => {
            if(srcReq.user && srcReq.user.userId) {
                proxyReqOpts.headers['X-User-Id'] = srcReq.user.userId;
            }
            return proxyReqOpts;
        }
    });
}