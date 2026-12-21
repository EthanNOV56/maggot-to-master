import React, { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { Check, Copy } from 'lucide-react';
import { extractTextFromNode, slugifyHeading } from '../utils/format';

interface MathMarkdownProps {
  content: string;
  className?: string;
  compact?: boolean;
}

function CodeBlock({
  code,
  language,
}: {
  code: string;
  language: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback copy
      const ta = document.createElement('textarea');
      ta.value = code;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div className="my-3 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700/70 bg-slate-900 text-slate-100 shadow-sm">
      <div className="flex items-center justify-between px-3.5 py-1.5 bg-slate-800/90 border-b border-slate-700/70">
        <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
          {language || 'code'}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-xs text-slate-300 hover:text-white hover:bg-slate-700/80 transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-emerald-400">已复制</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>复制</span>
            </>
          )}
        </button>
      </div>
      <div className="overflow-x-auto">
        <pre className="p-3.5 text-[13px] leading-relaxed font-mono text-slate-100 m-0">
          <code>{code}</code>
        </pre>
      </div>
    </div>
  );
}

export function scrollToMarkdownAnchor(
  container: HTMLElement | null,
  anchor: string | null | undefined
): boolean {
  if (!container || !anchor) return false;
  let decoded = anchor.replace(/^#/, '');
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // keep raw
  }
  const normalizedTarget = slugifyHeading(decoded);
  const headings = Array.from(
    container.querySelectorAll<HTMLElement>('h1[id], h2[id], h3[id], h4[id]')
  );

  let target: HTMLElement | undefined = headings.find((el) => el.id === decoded);
  if (!target && normalizedTarget) {
    target = headings.find(
      (el) => el.id === normalizedTarget || slugifyHeading(el.id) === normalizedTarget
    );
  }
  if (!target) {
    const low = decoded.toLowerCase();
    target = headings.find((el) => {
      const text = (el.dataset.headingText || el.textContent || '').toLowerCase();
      return text.includes(low) || (normalizedTarget && slugifyHeading(text).includes(normalizedTarget));
    });
  }

  if (!target) return false;
  target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  target.classList.remove('anchor-highlight');
  // Trigger reflow so animation restarts
  void target.offsetWidth;
  target.classList.add('anchor-highlight');
  return true;
}

export function MathMarkdown({ content, className = '', compact = false }: MathMarkdownProps) {
  // Memoize plugins to avoid unnecessary re-renders
  const remarkPlugins = useMemo(() => [remarkGfm, remarkMath], []);
  const rehypePlugins = useMemo(() => [rehypeKatex], []);

  const slugCounts = new Map<string, number>();
  const nextSlug = (rawText: string) => {
    const base = slugifyHeading(rawText) || 'section';
    const prev = slugCounts.get(base) ?? 0;
    slugCounts.set(base, prev + 1);
    return prev === 0 ? base : `${base}-${prev}`;
  };

  return (
    <div
      className={`math-markdown break-words text-slate-800 dark:text-slate-200 ${
        compact ? 'text-sm leading-relaxed' : 'text-[15px] leading-7'
      } ${className}`}
    >
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        components={{
          h1({ children }) {
            const raw = extractTextFromNode(children);
            const id = nextSlug(raw);
            return (
              <h1
                id={id}
                data-heading-text={raw.trim()}
                className="scroll-mt-20 text-xl md:text-2xl font-bold tracking-tight text-slate-900 dark:text-white mt-6 mb-3 pb-2 border-b border-slate-200 dark:border-slate-800"
              >
                {children}
              </h1>
            );
          },
          h2({ children }) {
            const raw = extractTextFromNode(children);
            const id = nextSlug(raw);
            return (
              <h2
                id={id}
                data-heading-text={raw.trim()}
                className="scroll-mt-20 text-lg md:text-xl font-bold tracking-tight text-slate-900 dark:text-white mt-6 mb-2.5 flex items-center gap-2"
              >
                <span className="w-1 h-5 rounded-full bg-emerald-500 shrink-0" />
                <span>{children}</span>
              </h2>
            );
          },
          h3({ children }) {
            const raw = extractTextFromNode(children);
            const id = nextSlug(raw);
            return (
              <h3
                id={id}
                data-heading-text={raw.trim()}
                className="scroll-mt-20 text-base md:text-[17px] font-semibold text-slate-900 dark:text-slate-100 mt-5 mb-2"
              >
                {children}
              </h3>
            );
          },
          h4({ children }) {
            const raw = extractTextFromNode(children);
            const id = nextSlug(raw);
            return (
              <h4
                id={id}
                data-heading-text={raw.trim()}
                className="scroll-mt-20 text-sm font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300 mt-4 mb-1.5"
              >
                {children}
              </h4>
            );
          },
          p({ children }) {
            return (
              <p className={compact ? 'my-1 first:mt-0 last:mb-0' : 'my-2.5 first:mt-0 last:mb-0'}>
                {children}
              </p>
            );
          },
          ul({ children }) {
            return (
              <ul className="my-2.5 pl-5 list-disc space-y-1.5 marker:text-emerald-500">
                {children}
              </ul>
            );
          },
          ol({ children }) {
            return (
              <ol className="my-2.5 pl-5 list-decimal space-y-1.5 marker:text-sky-500 marker:font-semibold">
                {children}
              </ol>
            );
          },
          li({ children }) {
            return <li className="leading-relaxed">{children}</li>;
          },
          blockquote({ children }) {
            return (
              <blockquote className="my-3 pl-4 pr-3 py-2 border-l-3 border-emerald-500/70 bg-emerald-500/[0.06] dark:bg-emerald-500/[0.08] rounded-r-xl text-slate-700 dark:text-slate-300">
                {children}
              </blockquote>
            );
          },
          hr() {
            return <hr className="my-5 border-slate-200 dark:border-slate-800" />;
          },
          a({ href, children }) {
            return (
              <a
                href={href}
                target={href?.startsWith('#') ? undefined : '_blank'}
                rel={href?.startsWith('#') ? undefined : 'noreferrer'}
                className="text-sky-600 dark:text-sky-400 underline decoration-sky-500/40 underline-offset-2 hover:decoration-sky-400"
              >
                {children}
              </a>
            );
          },
          strong({ children }) {
            return (
              <strong className="font-semibold text-slate-900 dark:text-white">
                {children}
              </strong>
            );
          },
          table({ children }) {
            return (
              <div className="my-3.5 w-full overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-sm text-left border-collapse">
                  {children}
                </table>
              </div>
            );
          },
          thead({ children }) {
            return (
              <thead className="bg-slate-100/90 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 font-semibold">
                {children}
              </thead>
            );
          },
          tbody({ children }) {
            return (
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
                {children}
              </tbody>
            );
          },
          tr({ children }) {
            return (
              <tr className="odd:bg-white even:bg-slate-50/60 dark:odd:bg-slate-900/40 dark:even:bg-slate-800/30">
                {children}
              </tr>
            );
          },
          th({ children }) {
            return <th className="px-3.5 py-2.5 text-xs uppercase tracking-wide whitespace-nowrap">{children}</th>;
          },
          td({ children }) {
            return <td className="px-3.5 py-2.5 align-top">{children}</td>;
          },
          pre({ children }) {
            const child = React.Children.toArray(children)[0];
            if (React.isValidElement(child)) {
              const props = child.props as { className?: string; children?: unknown };
              const match = /language-([\w+-]+)/.exec(props.className || '');
              const lang = match?.[1] || 'text';
              const rawCode = extractTextFromNode(props.children).replace(/\n$/, '');
              return <CodeBlock code={rawCode} language={lang} />;
            }
            return (
              <pre className="my-3 p-3.5 rounded-xl bg-slate-900 text-slate-100 overflow-x-auto text-[13px]">
                {children}
              </pre>
            );
          },
          code({ className: codeClass, children, ...rest }) {
            // If it's inside a <pre>, pre() handles rendering. This handles inline code.
            const isBlock = Boolean(codeClass && /language-/.test(codeClass));
            if (isBlock) {
              return (
                <code className={codeClass} {...rest}>
                  {children}
                </code>
              );
            }
            return (
              <code
                className="px-1.5 py-0.5 mx-0.5 rounded-md text-[0.88em] font-mono bg-slate-200/80 dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 border border-slate-300/60 dark:border-slate-700/70"
                {...rest}
              >
                {children}
              </code>
            );
          },
        }}
      >
        {content || ''}
      </ReactMarkdown>
    </div>
  );
}
