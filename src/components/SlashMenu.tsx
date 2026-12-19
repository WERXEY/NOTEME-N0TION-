import { useEffect, useMemo, useRef } from 'react';
import {
  CheckSquare,
  ChevronRight,
  Code,
  Columns3,
  Cpu,
  Heading1,
  Heading2,
  Heading3,
  Lightbulb,
  List,
  ListOrdered,
  Minus,
  Quote,
  Table,
  Type,
  Wand2,
} from 'lucide-react';
import type { SlashCommandItem } from '../types';
import { filterSlashCommands } from '../utils/workspaceLogic';

export const SLASH_COMMANDS: SlashCommandItem[] = [
  {
    id: 'ai_continue',
    group: 'ai',
    label: 'Rédiger la suite (GPT OSS)',
    description: 'Poursuivre le document avec votre modèle local',
    keywords: ['ia', 'ai', 'gpt', 'oss', 'continuer', 'suite', 'ecrire'],
    aiAction: 'continue_writing',
  },
  {
    id: 'ai_summarize',
    group: 'ai',
    label: 'Résumer la page (GPT OSS)',
    description: 'Extraire les points clés en quelques lignes',
    keywords: ['ia', 'ai', 'gpt', 'resumer', 'synthese'],
    aiAction: 'summarize',
  },
  {
    id: 'ai_todos',
    group: 'ai',
    label: 'Extraire les tâches (GPT OSS)',
    description: 'Transformer la page en cases à cocher',
    keywords: ['ia', 'ai', 'gpt', 'taches', 'todo', 'actions'],
    aiAction: 'extract_todos',
  },
  {
    id: 'ai_outline',
    group: 'ai',
    label: 'Créer un plan (GPT OSS)',
    description: 'Générer une structure avec titres et sous-parties',
    keywords: ['ia', 'ai', 'gpt', 'plan', 'structure'],
    aiAction: 'outline',
  },
  {
    id: 'ai_brainstorm',
    group: 'ai',
    label: 'Trouver des idées (GPT OSS)',
    description: 'Proposer 6 pistes concrètes sur le sujet',
    keywords: ['ia', 'ai', 'gpt', 'idees', 'brainstorm'],
    aiAction: 'brainstorm',
  },
  {
    id: 'blk_paragraph',
    group: 'basic',
    label: 'Texte',
    description: 'Paragraphe simple',
    keywords: ['texte', 'paragraph', 'p'],
    blockType: 'paragraph',
  },
  {
    id: 'blk_h1',
    group: 'basic',
    label: 'Titre 1',
    description: 'Grand titre de section',
    keywords: ['h1', 'titre', 'heading', '1'],
    blockType: 'h1',
    shortcut: '#',
  },
  {
    id: 'blk_h2',
    group: 'basic',
    label: 'Titre 2',
    description: 'Titre intermédiaire',
    keywords: ['h2', 'titre', 'heading', '2'],
    blockType: 'h2',
    shortcut: '##',
  },
  {
    id: 'blk_h3',
    group: 'basic',
    label: 'Titre 3',
    description: 'Petit titre de sous-section',
    keywords: ['h3', 'titre', 'heading', '3'],
    blockType: 'h3',
    shortcut: '###',
  },
  {
    id: 'blk_todo',
    group: 'basic',
    label: 'Liste de tâches',
    description: 'Suivre des actions avec cases à cocher',
    keywords: ['todo', 'tache', 'checkbox', 'liste'],
    blockType: 'todo',
    shortcut: '[]',
  },
  {
    id: 'blk_bullet',
    group: 'basic',
    label: 'Liste à puces',
    description: 'Créer une liste simple',
    keywords: ['puce', 'bullet', 'ul', 'liste'],
    blockType: 'bullet',
    shortcut: '-',
  },
  {
    id: 'blk_numbered',
    group: 'basic',
    label: 'Liste numérotée',
    description: 'Créer une liste ordonnée',
    keywords: ['numero', 'ordered', 'ol', 'liste'],
    blockType: 'numbered',
    shortcut: '1.',
  },
  {
    id: 'blk_toggle',
    group: 'basic',
    label: 'Liste dépliable',
    description: 'Afficher ou masquer du contenu à la demande',
    keywords: ['toggle', 'depliable', 'accordion', 'masquer'],
    blockType: 'toggle',
  },
  {
    id: 'blk_quote',
    group: 'basic',
    label: 'Citation',
    description: 'Mettre en avant un extrait ou une idée',
    keywords: ['quote', 'citation', 'extrait'],
    blockType: 'quote',
    shortcut: '>',
  },
  {
    id: 'blk_callout',
    group: 'advanced',
    label: 'Encadré',
    description: 'Souligner une information importante',
    keywords: ['callout', 'encadre', 'note', 'info'],
    blockType: 'callout',
  },
  {
    id: 'blk_code',
    group: 'advanced',
    label: 'Bloc de code',
    description: 'Extraits de code ou commandes terminal',
    keywords: ['code', 'bash', 'terminal', 'snippet'],
    blockType: 'code',
    shortcut: '```',
  },
  {
    id: 'blk_divider',
    group: 'advanced',
    label: 'Séparateur',
    description: 'Ligne horizontale fine pour structurer la page',
    keywords: ['divider', 'separateur', 'hr', 'ligne'],
    blockType: 'divider',
    shortcut: '---',
  },
  {
    id: 'blk_table',
    group: 'advanced',
    label: 'Tableau simple',
    description: 'Grille de lignes et colonnes éditables',
    keywords: ['table', 'tableau', 'grille'],
    blockType: 'table',
  },
  {
    id: 'blk_database',
    group: 'advanced',
    label: 'Base de données',
    description: 'Vues Tableau, Kanban et Galerie intégrées',
    keywords: ['database', 'base', 'kanban', 'galerie', 'projet'],
    blockType: 'database',
  },
];

function renderIcon(cmd: SlashCommandItem) {
  if (cmd.group === 'ai') {
    return cmd.aiAction === 'continue_writing' ? (
      <Cpu className="w-4 h-4 text-[#2383E2] dark:text-[#3D98F0]" />
    ) : (
      <Wand2 className="w-4 h-4 text-[#2383E2] dark:text-[#3D98F0]" />
    );
  }
  switch (cmd.blockType) {
    case 'h1':
      return <Heading1 className="w-4 h-4" />;
    case 'h2':
      return <Heading2 className="w-4 h-4" />;
    case 'h3':
      return <Heading3 className="w-4 h-4" />;
    case 'todo':
      return <CheckSquare className="w-4 h-4" />;
    case 'bullet':
      return <List className="w-4 h-4" />;
    case 'numbered':
      return <ListOrdered className="w-4 h-4" />;
    case 'toggle':
      return <ChevronRight className="w-4 h-4" />;
    case 'quote':
      return <Quote className="w-4 h-4" />;
    case 'callout':
      return <Lightbulb className="w-4 h-4" />;
    case 'code':
      return <Code className="w-4 h-4" />;
    case 'divider':
      return <Minus className="w-4 h-4" />;
    case 'table':
      return <Table className="w-4 h-4" />;
    case 'database':
      return <Columns3 className="w-4 h-4" />;
    default:
      return <Type className="w-4 h-4" />;
  }
}

interface SlashMenuProps {
  query: string;
  activeIndex: number;
  position: { top: number; left: number };
  onSelect: (item: SlashCommandItem) => void;
  onHover: (index: number) => void;
  onClose: () => void;
}

export function SlashMenu({
  query,
  activeIndex,
  position,
  onSelect,
  onHover,
  onClose,
}: SlashMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const items = useMemo(() => filterSlashCommands(SLASH_COMMANDS, query), [query]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [onClose]);

  useEffect(() => {
    const el = menuRef.current?.querySelector(`[data-slash-index="${activeIndex}"]`);
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex]);

  const groups: Array<{ key: SlashCommandItem['group']; label: string }> = [
    { key: 'ai', label: 'GPT OSS 20B (IA locale)' },
    { key: 'basic', label: 'Blocs de base' },
    { key: 'advanced', label: 'Blocs avancés' },
  ];

  // Empêcher le menu de déborder de la fenêtre
  const safeTop = Math.min(position.top, typeof window !== 'undefined' ? window.innerHeight - 360 : position.top);
  const safeLeft = Math.min(position.left, typeof window !== 'undefined' ? Math.max(12, window.innerWidth - 332) : position.left);

  return (
    <div
      ref={menuRef}
      role="listbox"
      aria-label="Menu des commandes slash"
      style={{ top: Math.max(12, safeTop), left: Math.max(12, safeLeft) }}
      className="fixed z-50 w-[316px] max-h-[340px] overflow-y-auto notion-scroll rounded-lg bg-white dark:bg-[#252525] border border-[#37352F]/12 dark:border-white/12 shadow-[0_12px_36px_rgba(15,15,15,0.16)] py-2"
    >
      {items.length === 0 ? (
        <div className="px-3 py-6 text-center text-sm text-[#37352F]/55 dark:text-white/50">
          Aucun bloc trouvé pour « {query} »
        </div>
      ) : (
        groups.map((group) => {
          const groupItems = items.filter((item) => item.group === group.key);
          if (groupItems.length === 0) return null;
          return (
            <div key={group.key} className="mb-1 last:mb-0">
              <div className="px-3 py-1.5 text-[11px] font-medium text-[#37352F]/50 dark:text-white/45">
                {group.label}
              </div>
              {groupItems.map((item) => {
                const idx = items.indexOf(item);
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    data-slash-index={idx}
                    onMouseEnter={() => onHover(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onSelect(item);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-1.5 text-left transition-colors ${
                      isActive
                        ? 'bg-[#37352F]/[0.07] dark:bg-white/[0.08]'
                        : 'hover:bg-[#37352F]/[0.04] dark:hover:bg-white/[0.05]'
                    }`}
                  >
                    <span
                      className={`w-8 h-8 rounded-md flex items-center justify-center shrink-0 border ${
                        item.group === 'ai'
                          ? 'bg-[#2383E2]/[0.08] border-[#2383E2]/20 dark:bg-[#3D98F0]/12 dark:border-[#3D98F0]/25'
                          : 'bg-[#F7F7F5] dark:bg-[#2F2F2F] border-[#37352F]/10 dark:border-white/10 text-[#37352F]/80 dark:text-white/80'
                      }`}
                    >
                      {renderIcon(item)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-medium text-[#37352F] dark:text-white/90 truncate">
                        {item.label}
                      </span>
                      <span className="block text-[11px] text-[#37352F]/55 dark:text-white/50 truncate">
                        {item.description}
                      </span>
                    </span>
                    {item.shortcut && (
                      <span className="text-[11px] font-mono text-[#37352F]/40 dark:text-white/35 shrink-0">
                        {item.shortcut}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          );
        })
      )}
    </div>
  );
}
