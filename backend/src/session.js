import { config } from './config/env.js';

export const SESSION_COOKIE_NAME = 'autospa.sid';

export const clearSessionCookie = {
  httpOnly: true,
  sameSite: 'lax',
  secure: config.isProduction && process.env.SESSION_ALLOW_LOCAL_HTTP !== 'true',
  path: '/',
};
