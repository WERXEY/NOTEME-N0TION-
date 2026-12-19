/**
 * Calcule l'énergie RMS d'un tampon audio PCM normalisé (-1..1).
 */
export function computeRmsEnergy(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    sumSq += v * v;
  }
  return Math.sqrt(sumSq / samples.length);
}

/**
 * Détection simple d'activité vocale (VAD) par seuil RMS.
 */
export function isSpeechDetected(samples: Float32Array, threshold = 0.015): boolean {
  return computeRmsEnergy(samples) >= threshold;
}

/**
 * Rééchantillonne un signal mono vers 16 kHz (format natif requis par Whisper).
 */
export function downsampleTo16k(samples: Float32Array, inputSampleRate: number): Float32Array {
  const targetRate = 16000;
  if (samples.length === 0 || inputSampleRate <= 0) return new Float32Array(0);
  if (inputSampleRate === targetRate) return samples.slice();

  const ratio = inputSampleRate / targetRate;
  const outputLen = Math.max(1, Math.round(samples.length / ratio));
  const result = new Float32Array(outputLen);

  for (let i = 0; i < outputLen; i++) {
    const pos = i * ratio;
    const left = Math.floor(pos);
    const right = Math.min(samples.length - 1, left + 1);
    const frac = pos - left;
    result[i] = samples[left] * (1 - frac) + samples[right] * frac;
  }
  return result;
}

/**
 * Encode un signal mono Float32 (-1..1) en fichier RIFF/WAVE 16 bits PCM complet.
 */
export function encodePcm16Wav(samples: Float32Array, sampleRate = 16000): ArrayBuffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // taille sous-bloc PCM
  view.setUint16(20, 1, true); // format PCM = 1
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return buffer;
}

/**
 * Fusionne plusieurs tableaux Float32Array en un seul tampon continu.
 */
export function concatFloat32Chunks(chunks: Float32Array[]): Float32Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Float32Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/**
 * Extrait un pourcentage de progression depuis les sorties de whisper.cpp.
 */
export function parseWhisperProgress(line: string): number | null {
  const match = String(line).match(/(?:progress\s*=\s*|\[\s*)(\d{1,3})\s*%/i);
  if (!match) return null;
  const pct = Number(match[1]);
  if (!Number.isFinite(pct)) return null;
  return Math.max(0, Math.min(100, pct));
}

export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Mo';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1000) return `${(mb / 1024).toFixed(2)} Go`;
  return `${Math.round(mb)} Mo`;
}

export function describeMicError(err: unknown): string {
  if (err instanceof DOMException) {
    if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
      return 'Accès au microphone refusé. Autorisez le micro dans les paramètres système ou du navigateur.';
    }
    if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
      return 'Aucun microphone détecté sur cet ordinateur.';
    }
    if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
      return 'Le microphone est déjà utilisé par une autre application.';
    }
  }
  return err instanceof Error ? err.message : 'Erreur lors de l’accès au microphone.';
}
