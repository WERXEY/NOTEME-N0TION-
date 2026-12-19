import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Network, Search, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { Page } from '../../types';
import { buildKnowledgeGraph, type GraphNode } from './graphLogic';

interface KnowledgeGraphModalProps {
  isOpen: boolean;
  pages: Page[];
  activePageId?: string;
  onClose: () => void;
  onSelectPage: (pageId: string) => void;
}

const CANVAS_W = 820;
const CANVAS_H = 500;

export function KnowledgeGraphModal({
  isOpen,
  pages,
  activePageId,
  onClose,
  onSelectPage,
}: KnowledgeGraphModalProps) {
  const [search, setSearch] = useState('');
  const [zoom, setZoom] = useState(1);
  const [customPositions, setCustomPositions] = useState<Record<string, { x: number; y: number }>>({});
  const [dragId, setDragId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const baseGraph = useMemo(() => buildKnowledgeGraph(pages, CANVAS_W, CANVAS_H), [pages]);

  const nodes = useMemo<GraphNode[]>(
    () =>
      baseGraph.nodes.map((n) =>
        customPositions[n.id] ? { ...n, ...customPositions[n.id] } : n
      ),
    [baseGraph.nodes, customPositions]
  );

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const handleClose = useCallback(() => {
    setDragId(null);
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, handleClose]);

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragId || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * (CANVAS_W / zoom);
    const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * (CANVAS_H / zoom);
    setCustomPositions((prev) => ({
      ...prev,
      [dragId]: {
        x: Math.max(40, Math.min(CANVAS_W - 40, x)),
        y: Math.max(40, Math.min(CANVAS_H - 40, y)),
      },
    }));
  };

  if (!isOpen) return null;

  const q = search.trim().toLowerCase();
  const wikiEdgeCount = baseGraph.edges.filter((e) => e.kind === 'wikilink').length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Graphe de connaissances"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="w-full max-w-[880px] max-h-[90vh] flex flex-col overflow-hidden rounded-xl bg-white dark:bg-[#1E1E1E] border border-[#37352F]/12 dark:border-white/12 shadow-[0_24px_64px_rgba(0,0,0,0.28)]">
        {/* En-tête */}
        <div className="px-5 py-3.5 border-b border-[#37352F]/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <Network className="w-4 h-4 text-[#2383E2] dark:text-[#58A6F5]" />
            <div>
              <h2 className="text-sm font-semibold text-[#37352F] dark:text-white">
                Graphe de connaissances
              </h2>
              <p className="text-[11px] text-[#37352F]/55 dark:text-white/50 tabular-nums">
                {nodes.length} pages · {wikiEdgeCount} lien{wikiEdgeCount > 1 ? 's' : ''} [[Page]] · glissez les nœuds ou cliquez pour ouvrir
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-[#37352F]/40 dark:text-white/40" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Surligner…"
                className="pl-7 pr-2 py-1 w-36 text-xs rounded-md bg-[#F7F7F5] dark:bg-[#262626] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white"
              />
            </div>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.6, Math.round((z - 0.15) * 100) / 100))}
              aria-label="Zoom arrière"
              className="p-1.5 rounded-md hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08] text-[#37352F]/70 dark:text-white/70"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.8, Math.round((z + 0.15) * 100) / 100))}
              aria-label="Zoom avant"
              className="p-1.5 rounded-md hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08] text-[#37352F]/70 dark:text-white/70"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleClose}
              aria-label="Fermer le graphe"
              className="p-1.5 rounded-md hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08] text-[#37352F]/60 dark:text-white/60"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Graphe SVG interactif */}
        <div className="flex-1 bg-[#FAFAF9] dark:bg-[#181818] overflow-hidden">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${CANVAS_W / zoom} ${CANVAS_H / zoom}`}
            className="w-full h-[500px] block select-none cursor-grab active:cursor-grabbing"
            onPointerMove={handleSvgPointerMove}
            onPointerUp={() => setDragId(null)}
            onPointerLeave={() => setDragId(null)}
          >
            {/* Arêtes */}
            {baseGraph.edges.map((edge, idx) => {
              const a = nodeMap.get(edge.source);
              const b = nodeMap.get(edge.target);
              if (!a || !b) return null;
              const isHighlighted =
                hoveredId && (edge.source === hoveredId || edge.target === hoveredId);
              return (
                <line
                  key={idx}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={
                    edge.kind === 'wikilink'
                      ? isHighlighted
                        ? '#2383E2'
                        : 'rgba(35,131,226,0.55)'
                      : 'rgba(120,120,120,0.28)'
                  }
                  strokeWidth={isHighlighted ? 2.6 : edge.kind === 'wikilink' ? 1.8 : 1.1}
                  strokeDasharray={edge.kind === 'hierarchy' ? '4 4' : undefined}
                />
              );
            })}

            {/* Nœuds */}
            {nodes.map((node) => {
              const isCurrent = node.id === activePageId;
              const isMatch = q ? node.title.toLowerCase().includes(q) : true;
              const r = 13 + Math.min(10, node.degree * 2.5);
              return (
                <g
                  key={node.id}
                  transform={`translate(${node.x}, ${node.y})`}
                  opacity={isMatch ? 1 : 0.25}
                  className="cursor-pointer"
                  onPointerEnter={() => setHoveredId(node.id)}
                  onPointerLeave={() => setHoveredId(null)}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDragId(node.id);
                  }}
                  onDoubleClick={() => {
                    onSelectPage(node.id);
                    handleClose();
                  }}
                >
                  <circle
                    r={r}
                    stroke={isCurrent ? '#1A6FC4' : hoveredId === node.id ? '#2383E2' : '#8A8983'}
                    strokeWidth={isCurrent || hoveredId === node.id ? 2.5 : 1.5}
                    className={isCurrent ? 'fill-[#2383E2]' : 'fill-white dark:fill-[#2B2B2B]'}
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize="12"
                    className="pointer-events-none"
                  >
                    {node.icon}
                  </text>
                  <text
                    y={r + 14}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight={isCurrent ? '700' : '500'}
                    className="fill-[#37352F] dark:fill-[#E6E6E6] pointer-events-none"
                  >
                    {node.title.length > 22 ? `${node.title.slice(0, 21)}…` : node.title}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Légende */}
        <div className="px-5 py-2.5 border-t border-[#37352F]/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#37352F]/60 dark:text-white/55 bg-[#FAFAF9] dark:bg-[#222222] shrink-0">
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-0.5 bg-[#2383E2] inline-block" /> Lien [[Page]]
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 border-t border-dashed border-[#8A8983] inline-block" /> Sous-page
            </span>
          </div>
          <span>Double-cliquez sur un nœud pour ouvrir la page</span>
        </div>
      </div>
    </div>
  );
}
