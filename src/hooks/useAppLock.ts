/**
 * Face ID / Touch ID lock for this device, through a WebAuthn platform credential.
 * The app hides its content until the OS confirms the owner.
 * No server checks the signature. So the lock guards the screen (someone picks up an unlocked phone), not the data.
 * Anyone with developer tools on this device can still read the expenses in this browser's storage.
 */

import { useState, useEffect, useCallback } from 'react';
import { APP_LOCK_KEY } from '../constants';

/** Locks again after the app has been in the background this long */
const RELOCK_AFTER_MS = 60 * 1000;

const toBase64Url = (buffer: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64Url = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const random = (size: number) => crypto.getRandomValues(new Uint8Array(size));

export const isAppLockSupported = async (): Promise<boolean> => {
  try {
    return !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
};

export const useAppLock = () => {
  const [credentialId, setCredentialId] = useState(() => localStorage.getItem(APP_LOCK_KEY));
  const [locked, setLocked] = useState(() => !!localStorage.getItem(APP_LOCK_KEY));

  useEffect(() => {
    if (!credentialId) return;
    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > RELOCK_AFTER_MS) setLocked(true);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [credentialId]);

  /** @throws Error when the device refuses or the user cancels */
  const enable = useCallback(async () => {
    const credential = await navigator.credentials.create({
      publicKey: {
        challenge: random(32),
        rp: { name: 'Money Track', id: location.hostname },
        user: { id: random(16), name: 'Money Track lock', displayName: 'Money Track lock' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
        timeout: 60000,
      },
    }) as PublicKeyCredential | null;
    if (!credential) throw new Error('No credential was created.');
    const id = toBase64Url(credential.rawId);
    localStorage.setItem(APP_LOCK_KEY, id);
    setCredentialId(id);
  }, []);

  const disable = useCallback(() => {
    localStorage.removeItem(APP_LOCK_KEY);
    setCredentialId(null);
    setLocked(false);
  }, []);

  /** @returns false when the user cancelled or verification failed */
  const unlock = useCallback(async (): Promise<boolean> => {
    if (!credentialId) return true;
    try {
      const assertion = await navigator.credentials.get({
        publicKey: {
          challenge: random(32),
          allowCredentials: [{ type: 'public-key', id: fromBase64Url(credentialId) }],
          userVerification: 'required',
          timeout: 60000,
        },
      });
      if (!assertion) return false;
      setLocked(false);
      return true;
    } catch {
      return false;
    }
  }, [credentialId]);

  return { enabled: !!credentialId, locked: locked && !!credentialId, enable, disable, unlock };
};
