// A reader for the small part of Mermaid flowcharts the drawings use. Anything outside that part is an error with the line
// number, so a drawing cannot quietly go wrong in a way this checker cannot see. Every line it reads is valid Mermaid.

export interface Node {
  id: string;
  label: string;
  cls: string | null;
  isSubgraph: boolean;
}

export interface Edge {
  from: string;
  to: string;
}

export interface Diagram {
  direction: string;
  nodes: Node[];
  edges: Edge[];
  problems: string[];
}

const ID = '[A-Za-z][A-Za-z0-9_]*';
const HEAD = new RegExp(`^flowchart (LR|RL|TB|BT|TD)$`);
const NODE = new RegExp(`^(${ID})\\["([^"\\n]*)"\\](?::::(${ID}))?$`);
const SUBGRAPH = new RegExp(`^subgraph (${ID})\\["([^"\\n]*)"\\]$`);
const EDGE = new RegExp(`^(${ID}) (-->|-\\.->|---)(?:\\|"[^"\\n]*"\\|)? (${ID})$`);
const CLASSDEF = new RegExp(`^classDef ${ID} \\S.*$`);

export function parseDiagram(text: string): Diagram {
  const d: Diagram = { direction: '', nodes: [], edges: [], problems: [] };
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let depth = 0;
  let sawHead = false;
  lines.forEach((raw, i) => {
    const n = i + 1;
    const line = raw.trim();
    if (line === '' || line.startsWith('%%')) return;
    if (!sawHead) {
      const h = HEAD.exec(line);
      if (!h) d.problems.push(`line ${n}: a drawing starts with "flowchart LR" (or TB), not "${line}"`);
      else d.direction = h[1]!;
      sawHead = true;
      return;
    }
    let m: RegExpExecArray | null;
    if ((m = SUBGRAPH.exec(line))) {
      d.nodes.push({ id: m[1]!, label: m[2]!, cls: null, isSubgraph: true });
      depth += 1;
    } else if (line === 'end') {
      depth -= 1;
      if (depth < 0) d.problems.push(`line ${n}: "end" with no subgraph to close`);
    } else if ((m = NODE.exec(line))) d.nodes.push({ id: m[1]!, label: m[2]!, cls: m[3] ?? null, isSubgraph: false });
    else if ((m = EDGE.exec(line))) d.edges.push({ from: m[1]!, to: m[3]! });
    else if (CLASSDEF.test(line)) return;
    else d.problems.push(`line ${n}: not a line this checker reads: "${line}"`);
  });
  if (!sawHead) d.problems.push('the drawing is empty');
  if (depth > 0) d.problems.push(`${depth} subgraph${depth === 1 ? '' : 's'} never closed with "end"`);
  const seen = new Set<string>();
  for (const node of d.nodes) {
    if (seen.has(node.id)) d.problems.push(`the id ${node.id} is declared twice`);
    seen.add(node.id);
  }
  for (const e of d.edges) {
    for (const end of [e.from, e.to]) if (!seen.has(end)) d.problems.push(`an arrow uses ${end}, which is never declared`);
  }
  if (sawHead && d.edges.length === 0) d.problems.push('the drawing has no arrows');
  for (const node of d.nodes) {
    if (!node.isSubgraph && !d.edges.some((e) => e.from === node.id || e.to === node.id)) d.problems.push(`${node.id} ("${node.label}") has no arrow, so it floats alone`);
  }
  return d;
}
