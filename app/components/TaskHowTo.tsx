import { BookOpen, MessageCircle, Play } from 'lucide-react';
import { AI_CHATS, aiChatUrl, aiQuestion, taskWhy, youTubeSearchUrl } from '@/lib/taskHelp';
import type { Motorcycle } from '@/lib/types';

type TaskHowToProps = {
  bike: Pick<Motorcycle, 'year' | 'make' | 'model'>;
  taskName: string;
  /** The bike's owner's manual, if there's one on file. */
  manualUrl: string | null;
};

/**
 * The links stay on one line (owner, 2026-12-01: "Ask Claude" wrapped on a Pixel). They shorten
 * as the card narrows: "Ask" goes first, then the icons. On a tiny screen the text shrinks
 * with an ellipsis, so the row never wraps.
 */
const linkClass =
  'inline-flex min-w-0 items-center gap-1 whitespace-nowrap rounded-xl border border-line px-2 py-1.5 text-xs font-bold text-fg transition-colors hover:bg-raised';
const iconClass = 'hidden shrink-0 @min-[22rem]:block';

/** Why the task matters, and where to find out how to do it: the manual, YouTube, or an AI chat. */
export default function TaskHowTo({ bike, taskName, manualUrl }: TaskHowToProps) {
  const why = taskWhy(taskName);
  const question = aiQuestion(bike, taskName, manualUrl);
  return (
    <div className="space-y-2">
      {why && <p className="text-sm text-muted">{why}</p>}
      <div>
        <p className="mb-1.5 text-xs font-bold text-muted">How to do it</p>
        <div className="@container">
          <div className="flex gap-1.5">
            {manualUrl && (
              <a href={manualUrl} target="_blank" rel="noreferrer noopener" className={linkClass}>
                <BookOpen size={14} aria-hidden="true" className={iconClass} />
                <span className="truncate">Manual</span>
              </a>
            )}
            <a href={youTubeSearchUrl(bike, taskName)} target="_blank" rel="noreferrer noopener" className={linkClass}>
              <Play size={14} aria-hidden="true" className={iconClass} />
              <span className="truncate">YouTube</span>
            </a>
            {AI_CHATS.map((chat) => (
              <a
                key={chat.id}
                href={aiChatUrl(chat.id, question)}
                target="_blank"
                rel="noreferrer noopener"
                aria-label={`Ask ${chat.label}`}
                className={linkClass}
              >
                <MessageCircle size={14} aria-hidden="true" className={iconClass} />
                <span className="truncate">
                  <span className="hidden @min-[27rem]:inline">Ask </span>
                  {chat.label}
                </span>
              </a>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
