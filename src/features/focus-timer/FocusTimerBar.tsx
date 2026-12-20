import { useEffect, useState } from 'react';
import { Minimize2, Pause, Play, RotateCcw, Timer } from 'lucide-react';

interface FocusTimerBarProps {
  focusMode: boolean;
  onExitFocusMode: () => void;
  onNotify: (msg: string) => void;
}

const PRESETS = [
  { id: 'focus', label: '25 min', seconds: 25 * 60 },
  { id: 'short', label: '5 min', seconds: 5 * 60 },
  { id: 'long', label: '15 min', seconds: 15 * 60 },
] as const;

function playGentleChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.65);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.7);
    window.setTimeout(() => void ctx.close(), 900);
  } catch {
    // ignore audio restrictions
  }
}

export function FocusTimerBar({ focusMode, onExitFocusMode, onNotify }: FocusTimerBarProps) {
  const [presetId, setPresetId] = useState<'focus' | 'short' | 'long'>('focus');
  const [remaining, setRemaining] = useState<number>(25 * 60);
  const [running, setRunning] = useState(false);
  const [cycles, setCycles] = useState(0);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          setRunning(false);
          playGentleChime();
          if (presetId === 'focus') {
            setCycles((c) => c + 1);
            onNotify('Session focus terminée ! Accordez-vous une pause.');
          } else {
            onNotify('Pause terminée ! Prêt pour reprendre ?');
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running, presetId, onNotify]);

  useEffect(() => {
    if (!focusMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        onExitFocusMode();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focusMode, onExitFocusMode]);

  if (!focusMode) return null;

  const mins = Math.floor(remaining / 60);
  const secs = remaining % 60;
  const display = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  const selectPreset = (id: 'focus' | 'short' | 'long', seconds: number) => {
    setRunning(false);
    setPresetId(id);
    setRemaining(seconds);
  };

  return (
    <div
      role="region"
      aria-label="Mode focus et minuterie Pomodoro"
      className="fixed bottom-5 right-5 z-40 flex items-center gap-2 px-3 py-2 rounded-xl bg-white/95 dark:bg-[#222222]/95 border border-[#37352F]/14 dark:border-white/14 shadow-[0_12px_32px_rgba(0,0,0,0.18)] backdrop-blur-sm text-xs"
    >
      <Timer className="w-3.5 h-3.5 text-[#2383E2] dark:text-[#58A6F5] shrink-0" />
      <span className="font-mono font-semibold tabular-nums text-[13px] text-[#37352F] dark:text-white min-w-[44px]">
        {display}
      </span>

      <div className="hidden sm:flex items-center gap-0.5 border-l border-[#37352F]/10 dark:border-white/10 pl-2">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => selectPreset(p.id, p.seconds)}
            className={`px-1.5 py-0.5 rounded text-[11px] transition-colors ${
              presetId === p.id
                ? 'bg-[#2383E2]/12 text-[#2383E2] dark:bg-[#3D98F0]/20 dark:text-[#58A6F5] font-medium'
                : 'text-[#37352F]/60 dark:text-white/55 hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08]'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      <button
        type="button"
        onClick={() => {
          if (remaining === 0) {
            const p = PRESETS.find((x) => x.id === presetId) ?? PRESETS[0];
            setRemaining(p.seconds);
          }
          setRunning((r) => !r);
        }}
        aria-label={running ? 'Mettre en pause' : 'Démarrer le minuteur'}
        className="p-1.5 rounded-md bg-[#2383E2] text-white hover:bg-[#1A6FC4]"
      >
        {running ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
      </button>

      <button
        type="button"
        onClick={() => {
          setRunning(false);
          const p = PRESETS.find((x) => x.id === presetId) ?? PRESETS[0];
          setRemaining(p.seconds);
        }}
        aria-label="Réinitialiser le minuteur"
        className="p-1.5 rounded-md hover:bg-[#37352F]/[0.07] dark:hover:bg-white/[0.1] text-[#37352F]/65 dark:text-white/65"
      >
        <RotateCcw className="w-3 h-3" />
      </button>

      {cycles > 0 && (
        <span className="text-[11px] tabular-nums text-[#37352F]/55 dark:text-white/50">
          {cycles} cycle{cycles > 1 ? 's' : ''}
        </span>
      )}

      <button
        type="button"
        onClick={onExitFocusMode}
        aria-label="Quitter le mode focus"
        title="Quitter le mode focus"
        className="ml-1 pl-2 border-l border-[#37352F]/10 dark:border-white/10 inline-flex items-center gap-1 text-[#37352F]/65 dark:text-white/65 hover:text-[#37352F] dark:hover:text-white"
      >
        <Minimize2 className="w-3.5 h-3.5" />
        <span className="hidden md:inline">Quitter</span>
      </button>
    </div>
  );
}
