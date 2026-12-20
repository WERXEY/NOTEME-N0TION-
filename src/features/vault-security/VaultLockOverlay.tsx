import React, { useState } from 'react';
import { Lock, Unlock } from 'lucide-react';

interface VaultLockOverlayProps {
  onUnlock: (passphrase: string) => Promise<void>;
  onResetVault?: () => void;
}

export const VaultLockOverlay: React.FC<VaultLockOverlayProps> = ({ onUnlock, onResetVault }) => {
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passphrase.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onUnlock(passphrase);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Mot de passe incorrect.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/95 p-4 backdrop-blur-sm">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-2xl border border-neutral-800 bg-neutral-900 p-6 text-neutral-100 shadow-2xl"
      >
        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-blue-500/15 text-blue-400">
          <Lock className="h-5 w-5" />
        </div>
        <h2 className="text-lg font-semibold tracking-tight">Coffre local chiffré</h2>
        <p className="mt-1 text-xs text-neutral-400">
          Entrez votre mot de passe local (AES-GCM-256) pour déchiffrer vos notes en mémoire.
        </p>
        <input
          type="password"
          autoFocus
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
          placeholder="Mot de passe du coffre"
          aria-label="Mot de passe du coffre"
          className="mt-4 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm outline-none focus:border-blue-500"
        />
        {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
        <button
          type="submit"
          disabled={busy || !passphrase.trim()}
          className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-500 disabled:opacity-50"
        >
          <Unlock className="h-4 w-4" />
          {busy ? 'Déchiffrement…' : 'Déverrouiller'}
        </button>
        {onResetVault && (
          <button
            type="button"
            onClick={onResetVault}
            className="mt-3 w-full text-center text-[11px] text-neutral-500 hover:text-neutral-300"
          >
            Changer de dossier de coffre
          </button>
        )}
      </form>
    </div>
  );
};
