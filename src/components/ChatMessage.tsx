import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import 'highlight.js/styles/github-dark.css';
import type { Message } from '../types';
import './ChatMessage.css';

interface ChatMessageProps {
  message: Message;
}

const allowedMarkdownElements = [
  'p',
  'br',
  'strong',
  'em',
  'blockquote',
  'ul',
  'ol',
  'li',
  'code',
  'pre',
  'a',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'h1',
  'h2',
  'h3',
  'h4',
  'hr',
];

function formatToolContent(content: string) {
  try {
    return JSON.stringify(JSON.parse(content) as unknown, null, 2);
  } catch {
    return content;
  }
}

export default function ChatMessage({ message }: ChatMessageProps) {
  const isUser = message.role === 'user';
  const isTool = message.role === 'tool';
  const wrapperClass = isUser ? 'user-wrapper' : isTool ? 'tool-wrapper' : 'ai-wrapper';

  return (
    <div className={`message-wrapper ${wrapperClass}`}>
      <div className="avatar" aria-hidden="true">
        {isUser ? 'U' : isTool ? 'T' : 'AI'}
      </div>
      <div className="message-content">
        {isUser ? (
          <div className="user-text">{message.content}</div>
        ) : isTool ? (
          <div className="tool-text">
            <div className="tool-title">工具执行完成：{message.name}</div>
            <pre>{formatToolContent(message.content)}</pre>
          </div>
        ) : (
          <div className="markdown-body">
            <ReactMarkdown
              rehypePlugins={[rehypeHighlight]}
              allowedElements={allowedMarkdownElements}
              components={{
                a: ({ href, children }) => (
                  <a href={href} target="_blank" rel="noreferrer">
                    {children}
                  </a>
                ),
              }}
            >
              {message.content}
            </ReactMarkdown>
          </div>
        )}
      </div>
    </div>
  );
}
