/**
 * Resolve the document and window that own a DOM node.
 *
 * Obsidian adds `doc` and `win` to nodes so plugin UI can survive pop-out
 * windows and, on Obsidian 1.16 mobile, the phone sidebar's own document.
 * Fall back to standard DOM ownership when the runtime or test DOM does not expose them.
 */

interface NodeContext {
  doc?: Document;
  win?: Window;
}

export function ownerDocumentOf(node: Node): Document {
  const doc = (node as unknown as NodeContext).doc;
  if (doc) return doc;
  return node.ownerDocument ?? document;
}

export function ownerWindowOf(node: Node): Window {
  const win = (node as unknown as NodeContext).win;
  if (win) return win;
  const doc = ownerDocumentOf(node);
  return doc.defaultView ?? window;
}
