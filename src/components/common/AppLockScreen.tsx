/**
 * Shown instead of the app while the Face ID lock is closed
 */

import React, { useState } from 'react';
import { Lock } from 'lucide-react';
import { showModal } from '../../utils';

interface AppLockScreenProps {
  onUnlock: () => Promise<boolean>;
  /** Removes the lock after the user confirms losing this device's local data */
  onReset: () => void;
}

export const AppLockScreen: React.FC<AppLockScreenProps> = ({ onUnlock, onReset }) => {
  const [failed, setFailed] = useState(false);

  const unlock = async () => setFailed(!(await onUnlock()));

  const reset = () => showModal(
    'Remove the Lock?',
    'This signs you out and deletes everything saved only on this device (unsynced expenses, offline-only data). Synced data comes back when you sign in again.',
    true,
    onReset
  );

  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-6 px-6 bg-white text-center">
      <Lock className="w-12 h-12 text-indigo-600" />
      <div>
        <h1 className="text-xl font-bold text-gray-800">Money Track is locked</h1>
        {failed && <p className="mt-2 text-sm text-red-600">Not unlocked. Try again.</p>}
      </div>
      {/* WebAuthn needs a tap on iOS, so no automatic prompt */}
      <button onClick={unlock} autoFocus className="w-full max-w-xs py-3 text-sm font-semibold text-white bg-indigo-600 rounded-lg shadow-md">
        Unlock
      </button>
      <button onClick={reset} className="text-xs text-gray-500 underline">Can't unlock?</button>
    </div>
  );
};
