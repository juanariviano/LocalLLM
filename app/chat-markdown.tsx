import { memo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import type { Element, Root, RootContent } from 'hast';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import type { RetrievalSource } from '../lib/retrieval/contracts';
import './chat-markdown.css';

function safeUrl(value: string) {
  if (value.startsWith('#')) return value;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

const components: Components = {
  a: ({ node: _node, href, children, ...props }) => {
    if (!href) return <span>{children}</span>;
    if (href.startsWith('#')) return <a {...props} href={href}>{children}</a>;
    return <a {...props} href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
  },
  table: ({ children }) => <div className="chat-markdown-table"><table>{children}</table></div>,
};

function renderCitations(citationIds: ReadonlySet<string>) {
  function replace(node: RootContent): RootContent[] {
    if (node.type === 'element' && !['a', 'pre', 'code'].includes(node.tagName)) {
      node.children = node.children.flatMap(replace) as Element['children'];
    }
    if (node.type !== 'text') return [node];
    const parts: RootContent[] = [];
    let start = 0;
    for (const match of node.value.matchAll(/\[(S[1-9]\d*)\]/g)) {
      const [marker, id] = match;
      if (!citationIds.has(id)) continue;
      if (match.index > start) parts.push({ type: 'text', value: node.value.slice(start, match.index) });
      parts.push({
        type: 'element', tagName: 'button', properties: { dataCitation: id },
        children: [{ type: 'text', value: marker }],
      });
      start = match.index + marker.length;
    }
    if (start === 0) return [node];
    if (start < node.value.length) parts.push({ type: 'text', value: node.value.slice(start) });
    return parts;
  }

  return (tree: Root) => {
    if (citationIds.size) tree.children = tree.children.flatMap(replace);
  };
}

export const ChatMarkdown = memo(function ChatMarkdown({ content, messageId, sources, onCitation }: {
  content: string;
  messageId: string;
  sources?: RetrievalSource[];
  onCitation: (messageId: string, citationId: string) => void;
}) {
  return (
    <div className="chat-markdown">
      <ReactMarkdown
        components={{
          ...components,
          button: ({ node, children }) => {
            const id = node?.properties.dataCitation;
            if (typeof id !== 'string') return <span>{children}</span>;
            return (
              <button type="button" className="chat-citation" aria-label={`Lihat sumber ${id}`}
                onClick={() => onCitation(messageId, id)}>{children}</button>
            );
          },
        }}
        disallowedElements={['img']}
        remarkPlugins={[remarkGfm]}
        remarkRehypeOptions={{ clobberPrefix: `message-${messageId}-` }}
        rehypePlugins={[[rehypeHighlight, { detect: false }], [renderCitations, new Set(sources?.flatMap((item) => item.citationId ? [item.citationId] : []))]]}
        skipHtml
        urlTransform={safeUrl}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
});
