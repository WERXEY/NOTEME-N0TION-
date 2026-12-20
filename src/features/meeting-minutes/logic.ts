import type { Block } from '../../types';
import { createId } from '../../utils/workspaceLogic';

export interface SpeakerSegment {
  speaker: string;
  text: string;
}

export interface MeetingMinutesResult {
  title: string;
  summary: string[];
  decisions: string[];
  actions: string[];
  openQuestions: string[];
  speakers?: string[];
}

const SPEAKER_LINE_REGEX = /^(?:\[([^\]]{2,32})\]|([A-ZÀ-Ÿ][a-zA-ZÀ-ÿ0-9 _.-]{1,28}))\s*:\s+(.+)$/;

/**
 * Détecte les prises de parole de type « Alice : ... », « Locuteur 1: ... » ou « [Bob] ... ».
 */
export function extractSpeakerSegments(rawText: string): SpeakerSegment[] {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const segments: SpeakerSegment[] = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const match = trimmed.match(SPEAKER_LINE_REGEX);
    if (match) {
      const name = (match[1] || match[2] || '').trim();
      const text = match[3].trim();
      if (name && text && !/^https?$/i.test(name)) {
        segments.push({ speaker: name, text });
      }
    }
  }
  return segments;
}

export function detectSpeakers(rawText: string): string[] {
  const seen = new Set<string>();
  const speakers: string[] = [];
  for (const seg of extractSpeakerSegments(rawText)) {
    const key = seg.speaker.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      speakers.push(seg.speaker);
    }
  }
  return speakers;
}

export function applySpeakerRenames(
  rawText: string,
  renameMap: Record<string, string>
): string {
  return rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      const match = trimmed.match(SPEAKER_LINE_REGEX);
      if (!match) return line;
      const original = (match[1] || match[2] || '').trim();
      const renamed = (renameMap[original] || '').trim();
      if (!renamed || renamed === original) return line;
      return `${renamed} : ${match[3].trim()}`;
    })
    .join('\n');
}

/**
 * Extraction locale heuristique (fonctionne sans serveur IA) d'un compte rendu
 * à partir d'une transcription brute ou de notes de réunion.
 */
export function extractMeetingMinutesLocally(
  rawText: string,
  fallbackTitle = 'Compte rendu de réunion',
  speakerRenames?: Record<string, string>
): MeetingMinutesResult {
  const normalized = speakerRenames ? applySpeakerRenames(rawText, speakerRenames) : rawText;
  const speakers = detectSpeakers(normalized);

  const units: string[] = [];
  for (const line of normalized.replace(/\r\n/g, '\n').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const spk = trimmed.match(SPEAKER_LINE_REGEX);
    if (spk) {
      const name = (spk[1] || spk[2] || '').trim();
      const body = spk[3].trim();
      if (name && body && !/^https?$/i.test(name)) {
        const sub = body
          .split(/(?<=[.!?])\s+/)
          .map((s) => s.trim())
          .filter((s) => s.length >= 6);
        for (const s of sub) units.push(`${name} : ${s}`);
        continue;
      }
    }
    const sub = trimmed
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.replace(/^[-*•\d.)]+\s*/, '').trim())
      .filter((s) => s.length >= 6);
    units.push(...sub);
  }

  const decisions: string[] = [];
  const actions: string[] = [];
  const openQuestions: string[] = [];
  const summary: string[] = [];

  for (const s of units) {
    const low = s.toLowerCase();
    if (/\?$/.test(s) || /(question|à vérifier|à clarifier|reste à savoir|savoir si)/i.test(low)) {
      openQuestions.push(s);
    } else if (
      /(décidé|décision|validé|convenu|acté|retenu|on part sur|approuvé)/i.test(low)
    ) {
      decisions.push(s);
    } else if (
      /(il faut|doit|devra|action|tâche|todo|préparer|envoyer|finaliser|planifier|livrer|tester|mettre à jour|contacter)/i.test(
        low
      )
    ) {
      actions.push(s);
    } else if (summary.length < 4) {
      summary.push(s);
    }
  }

  if (summary.length === 0 && units.length > 0) {
    summary.push(units[0]);
  }

  return {
    title: fallbackTitle,
    summary,
    decisions,
    actions,
    openQuestions,
    speakers,
  };
}

export function meetingMinutesToBlocks(
  minutes: MeetingMinutesResult,
  meta?: { date?: string; participants?: string }
): Block[] {
  const autoParticipants =
    meta?.participants?.trim() ||
    (minutes.speakers && minutes.speakers.length > 0 ? minutes.speakers.join(', ') : '');

  const blocks: Block[] = [
    {
      id: createId('blk'),
      type: 'callout',
      calloutIcon: '📋',
      calloutTone: 'blue',
      content: `Date : ${meta?.date || new Date().toLocaleDateString('fr-FR')}${
        autoParticipants ? ` · Participants : ${autoParticipants}` : ''
      }`,
    },
    { id: createId('blk'), type: 'h2', content: 'Résumé' },
  ];

  if (minutes.summary.length > 0) {
    for (const s of minutes.summary) {
      blocks.push({ id: createId('blk'), type: 'paragraph', content: s });
    }
  } else {
    blocks.push({ id: createId('blk'), type: 'paragraph', content: '—' });
  }

  blocks.push({ id: createId('blk'), type: 'h2', content: 'Décisions prises' });
  if (minutes.decisions.length > 0) {
    for (const d of minutes.decisions) {
      blocks.push({ id: createId('blk'), type: 'bullet', content: d });
    }
  } else {
    blocks.push({ id: createId('blk'), type: 'bullet', content: 'Aucune décision explicite détectée.' });
  }

  blocks.push({ id: createId('blk'), type: 'h2', content: 'Actions & tâches' });
  if (minutes.actions.length > 0) {
    for (const a of minutes.actions) {
      blocks.push({ id: createId('blk'), type: 'todo', checked: false, content: a });
    }
  } else {
    blocks.push({ id: createId('blk'), type: 'todo', checked: false, content: 'Ajouter les prochaines actions…' });
  }

  if (minutes.openQuestions.length > 0) {
    blocks.push({ id: createId('blk'), type: 'h2', content: 'Questions ouvertes' });
    for (const q of minutes.openQuestions) {
      blocks.push({ id: createId('blk'), type: 'bullet', content: q });
    }
  }

  return blocks;
}
