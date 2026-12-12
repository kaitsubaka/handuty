import { useCallback, useEffect, useMemo, useState } from 'react';
import { currentUserId, signOut as authSignOut } from '../lib/auth';
import { getPrivateProfile, getProfile } from '../lib/data';
import { SessionContext } from './Session';

async function loadSession() {
  let userId;
  try {
    userId = await currentUserId();
  } catch (error) {
    console.warn('[session] could not read the session', error);
    return { status: 'signedOut' };
  }
  if (!userId) {
    return { status: 'signedOut' };
  }
  try {
    const profile = await getProfile(userId);
    if (!profile) {
      return { status: 'needsProfile', userId };
    }
    const privateProfile = await getPrivateProfile(userId);
    return { status: 'ready', userId, profile, privateProfile };
  } catch (error) {
    console.error('[session] could not load the profile', error);
    return { status: 'error', userId, error };
  }
}

/**
 * `status` is `loading`, `signedOut`, `needsProfile` (signed in, profile not created yet) or
 * `ready` (with `profile` and `privateProfile`).
 */
export function SessionProvider({ children }) {
  const [session, setSession] = useState({ status: 'loading' });

  const refresh = useCallback(async () => {
    setSession(await loadSession());
  }, []);

  useEffect(() => {
    let active = true;
    loadSession().then((loaded) => active && setSession(loaded));
    return () => {
      active = false;
    };
  }, []);

  const signOut = useCallback(async () => {
    await authSignOut();
    setSession({ status: 'signedOut' });
  }, []);

  const value = useMemo(() => ({ ...session, refresh, signOut }), [session, refresh, signOut]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
