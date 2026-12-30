import { createAuthClient } from 'better-auth/react';

/**
 * Frontend Better Auth client configured for same-origin `/api/auth` routes.
 * Sends credentials automatically so HttpOnly session cookies work cleanly on
 * Vercel, custom domains (`paguei.ao`), and local Express development.
 */
export const authClient = createAuthClient({
  basePath: '/api/auth',
  fetchOptions: {
    credentials: 'include',
  },
});

export const { signIn, signUp, signOut, useSession } = authClient;
