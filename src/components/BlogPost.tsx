import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { useGlitchEffect } from '../hooks/useGlitchEffect';
import { useContentPipeline } from '../hooks/useContentPipeline';
import { documentHead } from '../modules/documentHead';
import { REDACTED_POST_FILE_PREFIX } from '../utils/blogPost';
import { redactHtml } from '../utils/redaction';
import type { BlogPost as BlogPostType } from '../types/blog';

interface BlogPostProps {
  post: BlogPostType;
  isExpanded: boolean;
  onToggle: () => void;
}

/** 3D tilt max angle in degrees */
const TILT_MAX_ANGLE = 8;

/** Touch device detection — computed once at module load */
const isTouchDevice =
  typeof window !== 'undefined' &&
  ('ontouchstart' in window || navigator.maxTouchPoints > 0);

function renderRedactedText(text: string) {
  return Array.from(text, (character, index) => (
    <span className="redacted-character" key={index}>{character}</span>
  ));
}

export default function BlogPost({ post, isExpanded, onToggle }: BlogPostProps) {
  const isRedacted = post.file.startsWith(REDACTED_POST_FILE_PREFIX);
  // Content pipeline: fetch + parse markdown (skipped when collapsed)
  const { html, summary, loading, error } = useContentPipeline(
    isExpanded ? post.file : null,
  );

  // Mask before insertion so even the first paint cannot expose the text.
  const renderedHtml = useMemo(() => {
    const contentHtml = loading ? '<p class="content-loading">正在加载...</p>' : html;
    return isRedacted ? redactHtml(contentHtml) : contentHtml;
  }, [html, isRedacted, loading]);

  // DOM refs
  const postRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const metaRef = useRef<HTMLParagraphElement>(null);
  const contentPanelRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  // Follow lazy-loaded text, font changes, and images without a fixed height cap.
  useLayoutEffect(() => {
    const panel = contentPanelRef.current;
    const content = contentRef.current;
    if (!panel || !content) return;

    const syncHeight = () => {
      panel.style.setProperty('--post-content-height', `${content.scrollHeight}px`);
    };
    syncHeight();

    const observer = new ResizeObserver(syncHeight);
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  // Meta description from content summary (only when expanded)
  useEffect(() => {
    if (!isExpanded) return;
    documentHead.setTitle(post.title);
    if (summary) documentHead.setMeta(summary);
  }, [post.title, summary, isExpanded]);

  // ---- 鼠标涟漪 + 3D tilt ----
  const handleMouseMove = useCallback((e: MouseEvent<HTMLElement>) => {
    if (!postRef.current) return;
    const rect = postRef.current.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;
    postRef.current.style.setProperty('--mouse-x', `${mouseX}px`);
    postRef.current.style.setProperty('--mouse-y', `${mouseY}px`);

    // 3D tilt (disabled on touch devices)
    if (!isTouchDevice) {
      const tiltX = ((mouseY / rect.height) - 0.5) * -TILT_MAX_ANGLE;
      const tiltY = ((mouseX / rect.width) - 0.5) * TILT_MAX_ANGLE;
      postRef.current.style.setProperty('--tilt-x', `${tiltX}deg`);
      postRef.current.style.setProperty('--tilt-y', `${tiltY}deg`);
    }
  }, []);

  // ---- 内容就绪后 Prism 高亮 ----
  useEffect(() => {
    if (isRedacted || !html || !contentRef.current || !isExpanded) return;

    let cancelled = false;

    void import('../utils/highlight').then(({ highlightContent }) => {
      if (!cancelled && contentRef.current) {
        highlightContent(contentRef.current);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [html, isExpanded, isRedacted]);

  // ---- 点击切换 ----
  const handleClick = (e: MouseEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('.post-full-content')) return;
    onToggle();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('.post-full-content')) return;
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    onToggle();
  };

  // ---- 初始化鼠标位置 & tilt ----
  useEffect(() => {
    if (postRef.current) {
      postRef.current.style.setProperty('--mouse-x', '50%');
      postRef.current.style.setProperty('--mouse-y', '50%');
      postRef.current.style.setProperty('--tilt-x', '0deg');
      postRef.current.style.setProperty('--tilt-y', '0deg');
    }
  }, []);

  // ---- Glitch 效果 ----
  useGlitchEffect(titleRef, {
    enabled: post.hasGlitchEffect && !isRedacted,
    rhythmEnabled: false,
    intensity: 'light',
    profile: 'title',
  });

  useGlitchEffect(metaRef, {
    enabled: post.hasGlitchEffect && !isRedacted,
    rhythmEnabled: false,
    intensity: 'light',
    profile: 'meta',
  });

  useGlitchEffect(contentRef, {
    enabled: post.hasGlitchEffect && !isRedacted && !!html && !error,
    rhythmEnabled: false,
    paused: !isExpanded,
    intensity: 'heavy',
    profile: 'body',
  });

  // ---- 渲染 ----
  return (
    <article
      ref={postRef}
      className={`post${isRedacted ? ' post--redacted' : ''}`}
      data-file={post.file}
      data-date={post.dateStr}
      data-title={post.title}
      role="button"
      tabIndex={0}
      aria-expanded={isExpanded}
      aria-controls={`post-content-${post.dateStr}`}
      aria-busy={loading}
      onMouseMove={handleMouseMove}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    >
      <div className="post-content-wrapper">
        <h3 ref={titleRef}>{isRedacted ? renderRedactedText(post.title) : post.title}</h3>
        <p className="post-meta" ref={metaRef}>
          {isRedacted ? renderRedactedText(post.displayDate) : post.displayDate}
        </p>

        <div
          className={`post-full-content${isExpanded ? ' is-expanded' : ''}`}
          ref={contentPanelRef}
          id={`post-content-${post.dateStr}`}
          aria-hidden={!isExpanded}
          inert={!isExpanded}
        >
          <div
            className="rendered-content"
            ref={contentRef}
            dangerouslySetInnerHTML={{
              __html: renderedHtml,
            }}
          />
        </div>
      </div>
    </article>
  );
}
