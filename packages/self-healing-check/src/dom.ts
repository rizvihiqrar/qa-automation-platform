// A page as plain data: no browser is needed to ask "which element would this locator find?".
export type Node = { tag: string; attrs?: Record<string, string>; text?: string; children?: Node[] };
export type El = { node: Node; parent: Node | null; index: number };

export const attr = (n: Node, name: string): string => n.attrs?.[name] ?? '';
export const classesOf = (n: Node): string[] => attr(n, 'class').split(/\s+/).filter(Boolean);

export function flatten(root: Node): El[] {
  const out: El[] = [];
  const walk = (node: Node, parent: Node | null): void => {
    out.push({ node, parent, index: out.length });
    for (const c of node.children ?? []) walk(c, node);
  };
  walk(root, null);
  return out;
}

export const clone = (n: Node): Node => structuredClone(n);

export function find(root: Node, pred: (n: Node) => boolean): Node | undefined {
  return flatten(root).find((e) => pred(e.node))?.node;
}

// An element a person could click: not hidden, not disabled.
export const usable = (n: Node): boolean => n.attrs?.hidden === undefined && n.attrs?.disabled === undefined;
