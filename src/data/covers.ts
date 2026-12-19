export interface CoverOption {
  id: string;
  label: string;
  type: 'image' | 'gradient';
  value: string;
}

export const USER_AVATAR = '/src/assets/images/avatar_user_profile_1797675446035.jpg';

export const COVER_OPTIONS: CoverOption[] = [
  {
    id: 'alpine',
    label: 'Sommets alpins',
    type: 'image',
    value: '/src/assets/images/cover_alpine_minimal_1797675444542.jpg',
  },
  {
    id: 'concrete',
    label: 'Lumière minérale',
    type: 'image',
    value: '/src/assets/images/cover_concrete_light_1797675446051.jpg',
  },
  {
    id: 'desk',
    label: 'Bureau calme',
    type: 'image',
    value: '/src/assets/images/cover_desk_workspace_1797675445957.jpg',
  },
  {
    id: 'ink',
    label: 'Lavis d’encre',
    type: 'image',
    value: '/src/assets/images/cover_geometric_ink_1797675445642.jpg',
  },
  {
    id: 'slate',
    label: 'Ardoise',
    type: 'gradient',
    value: 'linear-gradient(120deg, #334155 0%, #64748b 100%)',
  },
  {
    id: 'mist',
    label: 'Brume claire',
    type: 'gradient',
    value: 'linear-gradient(120deg, #e2e8f0 0%, #f1f5f9 100%)',
  },
  {
    id: 'graphite',
    label: 'Graphite',
    type: 'gradient',
    value: 'linear-gradient(135deg, #1f2937 0%, #4b5563 100%)',
  },
  {
    id: 'linen',
    label: 'Lin doux',
    type: 'gradient',
    value: 'linear-gradient(120deg, #d6d3d1 0%, #f5f5f4 100%)',
  },
];

export const PAGE_ICONS = [
  '📄', '📝', '📚', '🗂️', '🧭', '🎯', '✅', '🧠',
  '💡', '⚙️', '🔬', '📊', '🗓️', '🛠️', '🧩', '🚀',
  '✨', '🔖', '🗒️', '📌', '🌱', '🏗️', '🧪', '🎨',
  '📖', '💻', '🔐', '📦', '🗂', '📈', '🌿', '☕',
];

export function isImageCover(cover: string | null): boolean {
  if (!cover) return false;
  return cover.startsWith('/') || cover.startsWith('http') || cover.startsWith('data:');
}
