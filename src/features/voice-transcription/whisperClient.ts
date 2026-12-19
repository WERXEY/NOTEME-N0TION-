import type { WhisperDesktopBridge } from './types';

export function getWhisperBridge(): WhisperDesktopBridge | null {
  if (typeof window === 'undefined') return null;
  return window.atelierDesktop?.whisper ?? null;
}

export function isDesktopWhisperAvailable(): boolean {
  return Boolean(getWhisperBridge());
}
