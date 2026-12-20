import type { Page } from '../../types';
import { stripHtml } from '../../utils/workspaceLogic';

export interface GraphNode {
  id: string;
  title: string;
  icon: string;
  degree: number;
  x: number;
  y: number;
}

export interface GraphEdge {
  source: string;
  target: string;
  kind: 'wikilink' | 'hierarchy';
}

export interface KnowledgeGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface PageConnections {
  outgoing: Page[];
  incoming: Page[];
  unresolvedTitles: string[];
}

/**
 * Extrait tous les titres entre doubles crochets [[Nom de page]].
 */
export function extractWikiLinks(rawText: string): string[] {
  const plain = stripHtml(rawText);
  const found: string[] = [];
  const seen = new Set<string>();
  const regex = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(plain)) !== null) {
    const title = m[1].trim();
    if (!title) continue;
    const key = title.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      found.push(title);
    }
  }
  return found;
}

function getPageRawText(page: Page): string {
  const parts: string[] = [];
  for (const b of page.blocks) {
    if (b.content) parts.push(b.content);
    if (b.toggleBody) parts.push(b.toggleBody);
    if (b.tableData) {
      parts.push(...b.tableData.headers);
      for (const row of b.tableData.rows) {
        parts.push(...row);
      }
    }
    if (b.databaseData) {
      parts.push(b.databaseData.title);
      for (const row of b.databaseData.rows) {
        if (row.title) parts.push(row.title);
        if (row.notes) parts.push(row.notes);
        if (row.category) parts.push(row.category);
        if (row.assignee) parts.push(row.assignee);
      }
    }
  }
  return parts.join('\n');
}

export function getPageConnections(page: Page, allPages: Page[]): PageConnections {
  const activePages = allPages.filter((p) => !p.isDeleted);
  const byTitle = new Map<string, Page>();
  for (const p of activePages) {
    const key = (p.title || '').trim().toLowerCase();
    if (key) byTitle.set(key, p);
  }

  const outTitles = extractWikiLinks(getPageRawText(page));
  const outgoing: Page[] = [];
  const unresolvedTitles: string[] = [];
  const outIds = new Set<string>();

  for (const title of outTitles) {
    const target = byTitle.get(title.toLowerCase());
    if (target && target.id !== page.id) {
      if (!outIds.has(target.id)) {
        outIds.add(target.id);
        outgoing.push(target);
      }
    } else if (!target) {
      unresolvedTitles.push(title);
    }
  }

  const myTitle = (page.title || '').trim().toLowerCase();
  const incoming: Page[] = [];
  if (myTitle) {
    for (const other of activePages) {
      if (other.id === page.id) continue;
      const links = extractWikiLinks(getPageRawText(other)).map((t) => t.toLowerCase());
      if (links.includes(myTitle)) {
        incoming.push(other);
      }
    }
  }

  return { outgoing, incoming, unresolvedTitles };
}

/**
 * Construit le graphe de connaissances à partir des liens [[Page]] et de la hiérarchie parent/enfant.
 */
export function buildKnowledgeGraph(pages: Page[], width = 820, height = 520): KnowledgeGraph {
  const active = pages.filter((p) => !p.isDeleted);
  const byTitle = new Map<string, Page>();
  const byId = new Map<string, Page>();
  for (const p of active) {
    byId.set(p.id, p);
    const key = (p.title || '').trim().toLowerCase();
    if (key) byTitle.set(key, p);
  }

  const edgeKeys = new Set<string>();
  const edges: GraphEdge[] = [];
  const degreeMap = new Map<string, number>();

  const addEdge = (source: string, target: string, kind: GraphEdge['kind']) => {
    if (source === target || !byId.has(source) || !byId.has(target)) return;
    const key = `${source}->${target}:${kind}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ source, target, kind });
    degreeMap.set(source, (degreeMap.get(source) ?? 0) + 1);
    degreeMap.set(target, (degreeMap.get(target) ?? 0) + 1);
  };

  for (const page of active) {
    if (page.parentId && byId.has(page.parentId)) {
      addEdge(page.parentId, page.id, 'hierarchy');
    }
    for (const linkTitle of extractWikiLinks(getPageRawText(page))) {
      const target = byTitle.get(linkTitle.toLowerCase());
      if (target) {
        addEdge(page.id, target.id, 'wikilink');
      }
    }
  }

  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width, height) * 0.34;
  const nodes: GraphNode[] = active.map((p, idx) => {
    const angle = (idx / Math.max(1, active.length)) * Math.PI * 2 - Math.PI / 2;
    return {
      id: p.id,
      title: p.title || 'Sans titre',
      icon: p.icon,
      degree: degreeMap.get(p.id) ?? 0,
      x: Math.round(cx + Math.cos(angle) * radius),
      y: Math.round(cy + Math.sin(angle) * radius),
    };
  });

  // Quelques passes de répulsion/attraction déterministes pour un espacement équilibré
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  for (let iter = 0; iter < 36; iter++) {
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        const dx = b.x - a.x || 1;
        const dy = b.y - a.y || 1;
        const dist = Math.hypot(dx, dy);
        if (dist < 170) {
          const push = (170 - dist) * 0.08;
          const ux = dx / dist;
          const uy = dy / dist;
          a.x -= ux * push;
          a.y -= uy * push;
          b.x += ux * push;
          b.y += uy * push;
        }
      }
    }
    for (const edge of edges) {
      const a = nodeMap.get(edge.source);
      const b = nodeMap.get(edge.target);
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 1;
      const desired = edge.kind === 'wikilink' ? 140 : 120;
      const pull = (dist - desired) * 0.03;
      const ux = dx / dist;
      const uy = dy / dist;
      a.x += ux * pull;
      a.y += uy * pull;
      b.x -= ux * pull;
      b.y -= uy * pull;
    }
    for (const n of nodes) {
      n.x += (cx - n.x) * 0.02;
      n.y += (cy - n.y) * 0.02;
      n.x = Math.max(70, Math.min(width - 70, n.x));
      n.y = Math.max(55, Math.min(height - 55, n.y));
    }
  }

  return { nodes, edges };
}
