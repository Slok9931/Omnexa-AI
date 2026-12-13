import { forbidden } from '../../../shared/errors.js';

/**
 * Developer access is a list of email addresses in DEVELOPER_EMAILS
 * (comma separated, case does not matter). The check uses the email from the
 * verified session, so a browser cannot claim it.
 */
export const createDeveloperGuard = (list = '') => {
  const allowed = new Set(
    String(list)
      .split(',')
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
  const isDeveloper = (user) =>
    Boolean(user?.email) && allowed.has(String(user.email).toLowerCase());
  const requireDeveloper = (req, _res, next) =>
    isDeveloper(req.user) ? next() : next(forbidden('Developer access only'));
  return { isDeveloper, requireDeveloper };
};
