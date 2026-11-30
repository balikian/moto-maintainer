import { BookOpen, MessageCircle, Play } from 'lucide-react';
import { AI_CHATS, aiChatUrl, aiQuestion, taskWhy, youTubeSearchUrl } from '@/lib/taskHelp';
import type { Motorcycle } from '@/lib/types';
import { ui } from './ui';

type TaskHowToProps = {
  bike: Pick<Motorcycle, 'year' | 'make' | 'model'>;
  taskName: string;
  /** The bike's owner's manual, if there's one on file. */
  manualUrl: string | null;
};

const linkClass = `${ui.chipButton} px-2.5 py-1.5 text-xs`;

/** Why the task matters, and where to find out how to do it: the manual, YouTube, or an AI chat. */
export default function TaskHowTo({ bike, taskName, manualUrl }: TaskHowToProps) {
  const why = taskWhy(taskName);
  const question = aiQuestion(bike, taskName, manualUrl);
  return (
    <div className="space-y-2">
      {why && <p className="text-sm text-muted">{why}</p>}
      <div>
        <p className="mb-1.5 text-xs font-bold text-muted">How to do it</p>
        <div className="flex flex-wrap gap-1.5">
          {manualUrl && (
            <a href={manualUrl} target="_blank" rel="noreferrer noopener" className={linkClass}>
              <BookOpen size={14} aria-hidden="true" /> Manual
            </a>
          )}
          <a href={youTubeSearchUrl(bike, taskName)} target="_blank" rel="noreferrer noopener" className={linkClass}>
            <Play size={14} aria-hidden="true" /> YouTube
          </a>
          {AI_CHATS.map((chat) => (
            <a key={chat.id} href={aiChatUrl(chat.id, question)} target="_blank" rel="noreferrer noopener" className={linkClass}>
              <MessageCircle size={14} aria-hidden="true" /> Ask {chat.label}
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}
