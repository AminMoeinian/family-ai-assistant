import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, ListTree, Network, X } from 'lucide-react';

export interface GraphNode {
  id: string;
  label: string;
  group?: string;
  summary?: string;
}

export interface GraphEdge {
  from: string;
  to: string;
  label?: string;
}

export interface GraphifyPayload {
  title?: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

const GROUP_COLORS = [
  { fill: '#c25e3e', bg: 'rgba(194, 94, 62, 0.14)', stroke: '#c25e3e' },
  { fill: '#0f766e', bg: 'rgba(15, 118, 110, 0.14)', stroke: '#0f766e' },
  { fill: '#b45309', bg: 'rgba(180, 83, 9, 0.14)', stroke: '#b45309' },
  { fill: '#2563eb', bg: 'rgba(37, 99, 235, 0.14)', stroke: '#2563eb' },
  { fill: '#7c3aed', bg: 'rgba(124, 58, 237, 0.14)', stroke: '#7c3aed' },
  { fill: '#be185d', bg: 'rgba(190, 24, 93, 0.14)', stroke: '#be185d' },
];

export function parseGraphifyJson(raw: string): GraphifyPayload | null {
  try {
    const cleaned = raw
      .trim()
      .replace(/^```(?:json|graphify)?\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    const parsed = JSON.parse(cleaned) as Partial<GraphifyPayload>;
    if (!parsed || !Array.isArray(parsed.nodes) || parsed.nodes.length === 0) return null;

    const nodes: GraphNode[] = parsed.nodes
      .filter((n) => n && typeof n.id === 'string' && typeof n.label === 'string')
      .slice(0, 28)
      .map((n) => ({
        id: String(n.id),
        label: String(n.label).slice(0, 60),
        group: typeof n.group === 'string' ? n.group.slice(0, 30) : 'core',
        summary: typeof n.summary === 'string' ? n.summary.slice(0, 240) : undefined,
      }));

    if (nodes.length === 0) return null;
    const nodeIds = new Set(nodes.map((n) => n.id));
    const edges: GraphEdge[] = Array.isArray(parsed.edges)
      ? parsed.edges
          .filter(
            (e) =>
              e &&
              typeof e.from === 'string' &&
              typeof e.to === 'string' &&
              nodeIds.has(e.from) &&
              nodeIds.has(e.to) &&
              e.from !== e.to
          )
          .slice(0, 60)
          .map((e) => ({
            from: String(e.from),
            to: String(e.to),
            label: typeof e.label === 'string' ? e.label.slice(0, 40) : undefined,
          }))
      : [];

    return {
      title: typeof parsed.title === 'string' ? parsed.title.slice(0, 80) : 'Knowledge Graph',
      nodes,
      edges,
    };
  } catch {
    return null;
  }
}

interface PositionedNode extends GraphNode {
  x: number;
  y: number;
  degree: number;
  colorIdx: number;
}

export const KnowledgeGraphCard: React.FC<{ rawJson: string }> = ({ rawJson }) => {
  const graph = useMemo(() => parseGraphifyJson(rawJson), [rawJson]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'graph' | 'list'>('graph');
  const [copied, setCopied] = useState(false);

  const layout = useMemo(() => {
    if (!graph) return null;
    const width = 680;
    const height = 400;
    const cx = width / 2;
    const cy = height / 2;

    // Compute degree ("God Nodes" sit near center, leaf concepts orbit cleanly)
    const degreeMap = new Map<string, number>();
    for (const n of graph.nodes) degreeMap.set(n.id, 0);
    for (const e of graph.edges) {
      degreeMap.set(e.from, (degreeMap.get(e.from) || 0) + 1);
      degreeMap.set(e.to, (degreeMap.get(e.to) || 0) + 1);
    }

    const groups = Array.from(new Set(graph.nodes.map((n) => n.group || 'core')));
    const groupColorMap = new Map<string, number>();
    groups.forEach((g, idx) => groupColorMap.set(g, idx % GROUP_COLORS.length));

    const sorted = [...graph.nodes].sort(
      (a, b) => (degreeMap.get(b.id) || 0) - (degreeMap.get(a.id) || 0)
    );

    const positioned: PositionedNode[] = sorted.map((n, idx) => {
      const deg = degreeMap.get(n.id) || 0;
      const colorIdx = groupColorMap.get(n.group || 'core') ?? 0;

      if (idx === 0 && sorted.length > 2) {
        return { ...n, x: cx, y: cy, degree: deg, colorIdx };
      }

      const ringIdx = idx <= 6 ? 1 : 2;
      const itemsInRing = ringIdx === 1 ? Math.min(6, sorted.length - 1) : Math.max(1, sorted.length - 7);
      const posInRing = ringIdx === 1 ? idx - 1 : idx - 7;
      const angle = (posInRing / itemsInRing) * Math.PI * 2 - Math.PI / 2 + (ringIdx === 2 ? 0.35 : 0);
      const rx = ringIdx === 1 ? 165 : 275;
      const ry = ringIdx === 1 ? 110 : 162;

      return {
        ...n,
        x: Math.round(cx + Math.cos(angle) * rx),
        y: Math.round(cy + Math.sin(angle) * ry),
        degree: deg,
        colorIdx,
      };
    });

    // Light deterministic repulsion pass to prevent node overlaps
    for (let iter = 0; iter < 18; iter++) {
      for (let i = 0; i < positioned.length; i++) {
        for (let j = i + 1; j < positioned.length; j++) {
          const a = positioned[i];
          const b = positioned[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy) || 1;
          const minDist = 92;
          if (dist < minDist) {
            const push = (minDist - dist) / 2;
            const ux = dx / dist;
            const uy = dy / dist;
            if (i > 0) {
              a.x = Math.max(70, Math.min(width - 70, a.x - ux * push));
              a.y = Math.max(40, Math.min(height - 40, a.y - uy * push));
            }
            b.x = Math.max(70, Math.min(width - 70, b.x + ux * push));
            b.y = Math.max(40, Math.min(height - 40, b.y + uy * push));
          }
        }
      }
    }

    const byId = new Map(positioned.map((n) => [n.id, n]));
    return { width, height, nodes: positioned, byId, groups, groupColorMap };
  }, [graph]);

  if (!graph || !layout) return null;

  const selectedNode = selectedId ? layout.byId.get(selectedId) || null : null;
  const connectedIds = new Set<string>();
  const connectedEdges: GraphEdge[] = [];
  if (selectedNode) {
    connectedIds.add(selectedNode.id);
    for (const e of graph.edges) {
      if (e.from === selectedNode.id || e.to === selectedNode.id) {
        connectedIds.add(e.from);
        connectedIds.add(e.to);
        connectedEdges.push(e);
      }
    }
  }

  const handleCopyJson = async () => {
    await navigator.clipboard.writeText(JSON.stringify(graph, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const handleDownloadSvg = () => {
    const svgEl = document.getElementById(`graphify-svg-${graph.title?.length || 1}-${graph.nodes.length}`);
    if (!svgEl) return;
    const blob = new Blob([svgEl.outerHTML], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(graph.title || 'knowledge-graph').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      dir="ltr"
      className="my-4 w-full max-w-full rounded-2xl overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xs"
    >
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Network className="w-4 h-4 text-[var(--accent)] shrink-0" />
          <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
            {graph.title}
          </span>
          <span className="text-[10px] font-mono-code px-1.5 py-0.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] shrink-0">
            {graph.nodes.length} nodes · {graph.edges.length} links
          </span>
        </div>

        <div className="flex items-center gap-1">
          <div className="inline-flex rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setViewMode('graph')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-medium cursor-pointer ${
                viewMode === 'graph'
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <Network className="w-3 h-3" />
              Graph
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-medium cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <ListTree className="w-3 h-3" />
              List
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopyJson}
            className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] cursor-pointer"
            title="Copy Graph JSON"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
          {viewMode === 'graph' && (
            <button
              type="button"
              onClick={handleDownloadSvg}
              className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] cursor-pointer"
              title="Download SVG"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Group Legend */}
      {layout.groups.length > 1 && (
        <div className="px-3.5 py-1.5 border-b border-[var(--border-subtle)]/60 flex flex-wrap gap-2 text-[10px]">
          {layout.groups.map((g) => {
            const c = GROUP_COLORS[layout.groupColorMap.get(g) ?? 0];
            return (
              <span key={g} className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: c.fill }} />
                {g}
              </span>
            );
          })}
        </div>
      )}

      {viewMode === 'graph' ? (
        <div className="relative bg-[var(--bg-canvas)]/60 overflow-x-auto">
          <svg
            id={`graphify-svg-${graph.title?.length || 1}-${graph.nodes.length}`}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            className="w-full min-w-[320px] h-auto max-h-[380px] select-none"
          >
            {/* Edges */}
            {graph.edges.map((e, idx) => {
              const a = layout.byId.get(e.from);
              const b = layout.byId.get(e.to);
              if (!a || !b) return null;
              const isHighlighted =
                !selectedNode || e.from === selectedNode.id || e.to === selectedNode.id;
              const mx = (a.x + b.x) / 2;
              const my = (a.y + b.y) / 2;
              return (
                <g key={`${e.from}-${e.to}-${idx}`} opacity={isHighlighted ? 1 : 0.16}>
                  <line
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke={selectedNode && isHighlighted ? '#c25e3e' : '#a8a29e'}
                    strokeWidth={selectedNode && isHighlighted ? 2 : 1.25}
                    strokeDasharray={selectedNode && isHighlighted ? undefined : '0'}
                  />
                  {e.label && (
                    <text
                      x={mx}
                      y={my - 4}
                      textAnchor="middle"
                      fontSize="9"
                      fill="currentColor"
                      className="text-[var(--text-secondary)]"
                    >
                      {e.label.slice(0, 22)}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Nodes */}
            {layout.nodes.map((node) => {
              const palette = GROUP_COLORS[node.colorIdx];
              const isSelected = selectedNode?.id === node.id;
              const isDimmed = selectedNode && !connectedIds.has(node.id);
              const r = Math.min(26, 15 + node.degree * 2);
              const shortLabel =
                node.label.length > 20 ? `${node.label.slice(0, 19)}…` : node.label;

              return (
                <g
                  key={node.id}
                  onClick={() => setSelectedId((cur) => (cur === node.id ? null : node.id))}
                  className="cursor-pointer transition-opacity"
                  opacity={isDimmed ? 0.22 : 1}
                >
                  <circle
                    cx={node.x}
                    cy={node.y}
                    r={isSelected ? r + 4 : r}
                    fill={isSelected ? palette.fill : palette.bg}
                    stroke={palette.stroke}
                    strokeWidth={isSelected ? 2.5 : 1.6}
                  />
                  <text
                    x={node.x}
                    y={node.y + r + 13}
                    textAnchor="middle"
                    fontSize="10.5"
                    fontWeight={isSelected || node.degree >= 3 ? 600 : 500}
                    fill="currentColor"
                    className="text-[var(--text-primary)]"
                  >
                    {shortLabel}
                  </text>
                </g>
              );
            })}
          </svg>

          {/* Selected Node Inspector */}
          {selectedNode ? (
            <div className="px-4 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: GROUP_COLORS[selectedNode.colorIdx].fill }}
                  />
                  <span className="font-semibold text-[var(--text-primary)] truncate">
                    {selectedNode.label}
                  </span>
                  {selectedNode.group && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                      {selectedNode.group}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              {selectedNode.summary && (
                <p dir="auto" className="text-[var(--text-secondary)] leading-relaxed">
                  {selectedNode.summary}
                </p>
              )}
              {connectedEdges.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {connectedEdges.map((e, i) => {
                    const otherId = e.from === selectedNode.id ? e.to : e.from;
                    const other = layout.byId.get(otherId);
                    if (!other) return null;
                    return (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setSelectedId(other.id)}
                        className="px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] hover:bg-[var(--accent)]/15 text-[11px] text-[var(--text-primary)] cursor-pointer"
                      >
                        {e.label ? `${e.label} → ` : '↔ '}
                        {other.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="px-3.5 py-1.5 border-t border-[var(--border-subtle)]/60 text-[10px] text-[var(--text-secondary)] text-center">
              Tap any node to inspect its details &amp; connections
            </div>
          )}
        </div>
      ) : (
        <div className="p-3.5 space-y-2 max-h-72 overflow-y-auto text-xs">
          {layout.nodes.map((node) => (
            <div
              key={node.id}
              className="p-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: GROUP_COLORS[node.colorIdx].fill }}
                  />
                  {node.label}
                </span>
                <span className="text-[10px] text-[var(--text-secondary)]">
                  {node.degree} links
                </span>
              </div>
              {node.summary && (
                <p dir="auto" className="text-[var(--text-secondary)] leading-relaxed">
                  {node.summary}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
