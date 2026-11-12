/** Preserve the original text in the DOM while masking each rendered character. */
export function redactHtml(html: string): string {
  if (!html) return html;

  const template = document.createElement('template');
  template.innerHTML = html;

  const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (node.parentElement?.closest('script, style')) continue;
    // Keep formatting whitespace between block elements out of the mask.
    if (!node.data.trim() && /[\r\n\t]/.test(node.data)) continue;
    textNodes.push(node);
  }

  for (const node of textNodes) {
    const fragment = document.createDocumentFragment();
    for (const character of node.data) {
      if (/[\r\n\t]/.test(character)) {
        fragment.append(document.createTextNode(character));
        continue;
      }

      const span = document.createElement('span');
      span.className = 'redacted-character';
      span.textContent = character;
      fragment.append(span);
    }
    node.replaceWith(fragment);
  }

  // Native hover tooltips must not reveal an otherwise masked label.
  template.content.querySelectorAll('[title]').forEach(element => {
    element.removeAttribute('title');
  });

  return template.innerHTML;
}
