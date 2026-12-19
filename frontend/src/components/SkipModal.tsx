import { useEffect, useState } from 'react';
import type { Habit, HabitLog, SkipTag } from '../domain';
import { formatShortDateRu } from '../utils/format';
import { CloseIcon, PlusIcon } from './Icons';

interface SkipModalProps {
  habit: Habit;
  date: string;
  initialLog?: HabitLog | null;
  skipTags: SkipTag[];
  onCreateTag: (name: string, defaultExcused?: boolean) => SkipTag | null;
  onSave: (
    status: 'skipped' | 'excused',
    tagIds: string[],
    comment: string
  ) => void;
  onDelete?: () => void;
  onClose: () => void;
}

export function SkipModal({
  habit,
  date,
  initialLog,
  skipTags,
  onCreateTag,
  onSave,
  onDelete,
  onClose,
}: SkipModalProps) {
  const [status, setStatus] = useState<'skipped' | 'excused'>(
    initialLog?.status === 'excused' ? 'excused' : 'skipped'
  );
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>(
    initialLog?.skip_tag_ids ? [...initialLog.skip_tag_ids] : []
  );
  const [comment, setComment] = useState(initialLog?.comment ?? '');
  const [showNewTag, setShowNewTag] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [manualOverride, setManualOverride] = useState(false);

  useEffect(() => {
    setStatus(initialLog?.status === 'excused' ? 'excused' : 'skipped');
    setSelectedTagIds(initialLog?.skip_tag_ids ? [...initialLog.skip_tag_ids] : []);
    setComment(initialLog?.comment ?? '');
    setManualOverride(false);
  }, [initialLog, habit.id, date]);

  const handleToggleTag = (tag: SkipTag) => {
    const exists = selectedTagIds.includes(tag.id);
    const nextIds = exists
      ? selectedTagIds.filter((id) => id !== tag.id)
      : [...selectedTagIds, tag.id];
    setSelectedTagIds(nextIds);

    if (!exists && tag.default_excused) {
      setStatus('excused');
      setManualOverride(false);
    } else if (exists && tag.default_excused && !manualOverride) {
      const stillHasExcusedTag = nextIds.some(
        (id) => skipTags.find((t) => t.id === id)?.default_excused
      );
      if (!stillHasExcusedTag) {
        setStatus('skipped');
      }
    }
  };

  const handleAddInlineTag = () => {
    const trimmed = newTagName.trim();
    if (!trimmed) return;
    const created = onCreateTag(trimmed, false);
    if (created) {
      setSelectedTagIds((prev) => [...prev, created.id]);
      setNewTagName('');
      setShowNewTag(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(status, selectedTagIds, comment);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 dark:bg-black/70 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Причина пропуска"
      data-testid="skip-modal"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full sm:max-w-md bg-white dark:bg-zinc-900 rounded-t-2xl sm:rounded-2xl shadow-xl border border-slate-200 dark:border-zinc-800 max-h-[90vh] overflow-y-auto safe-bottom"
      >
        <div className="flex items-start justify-between gap-2 px-4 py-3.5 border-b border-slate-100 dark:border-zinc-800">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100 truncate">
              {habit.title}
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Пропуск · {formatShortDateRu(date)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="touch-target flex items-center justify-center rounded-xl text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 shrink-0"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              data-testid="skip-status-skipped"
              onClick={() => {
                setStatus('skipped');
                setManualOverride(true);
              }}
              className={`touch-target px-3 py-2.5 rounded-xl text-xs font-semibold border transition-colors ${
                status === 'skipped'
                  ? 'bg-amber-500 text-white border-amber-500'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700 dark:hover:bg-zinc-700'
              }`}
            >
              Обычный пропуск
            </button>
            <button
              type="button"
              data-testid="skip-status-excused"
              onClick={() => {
                setStatus('excused');
                setManualOverride(true);
              }}
              className={`touch-target px-3 py-2.5 rounded-xl text-xs font-semibold border transition-colors ${
                status === 'excused'
                  ? 'bg-sky-500 text-white border-sky-500'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700 dark:hover:bg-zinc-700'
              }`}
            >
              Уважительная причина
            </button>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                Причины (теги)
              </span>
              <button
                type="button"
                data-testid="skip-add-tag-toggle"
                onClick={() => setShowNewTag((v) => !v)}
                className="touch-target px-2.5 py-1 rounded-lg text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 flex items-center gap-1"
              >
                <PlusIcon className="w-3.5 h-3.5" />
                <span>Тег</span>
              </button>
            </div>

            {showNewTag && (
              <div className="flex gap-2">
                <input
                  type="text"
                  data-testid="skip-new-tag-input"
                  value={newTagName}
                  onChange={(e) => setNewTagName(e.target.value)}
                  placeholder="Название тега"
                  className="flex-1 min-w-0 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-slate-900 dark:text-zinc-100"
                />
                <button
                  type="button"
                  data-testid="skip-new-tag-save"
                  onClick={handleAddInlineTag}
                  className="touch-target px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold shrink-0 hover:bg-emerald-700"
                >
                  Добавить
                </button>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {skipTags.map((tag) => {
                const selected = selectedTagIds.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    data-testid={`skip-tag-${tag.id}`}
                    onClick={() => handleToggleTag(tag)}
                    className={`touch-target px-3 py-2 rounded-xl text-xs font-medium border transition-colors ${
                      selected
                        ? tag.default_excused
                          ? 'bg-sky-100 text-sky-900 border-sky-400 dark:bg-sky-950/70 dark:text-sky-200 dark:border-sky-600'
                          : 'bg-amber-100 text-amber-900 border-amber-400 dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700 dark:hover:bg-zinc-700'
                    }`}
                  >
                    {tag.name}
                    {tag.default_excused ? ' • уваж.' : ''}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-600 dark:text-zinc-400">
              Комментарий (необязательно)
            </span>
            <textarea
              data-testid="skip-comment-input"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={2}
              placeholder="Короткая заметка о причине..."
              className="w-full rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-slate-900 dark:text-zinc-100 resize-none"
            />
          </label>

          <div className="flex items-center gap-2 pt-1">
            {onDelete && initialLog && (
              <button
                type="button"
                data-testid="skip-delete-btn"
                onClick={onDelete}
                className="touch-target px-3 py-2.5 rounded-xl border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 text-xs font-semibold hover:bg-red-50 dark:hover:bg-red-950/40"
              >
                Удалить
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="touch-target flex-1 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 text-sm font-medium hover:bg-slate-50 dark:hover:bg-zinc-800"
            >
              Отмена
            </button>
            <button
              type="submit"
              data-testid="skip-save-btn"
              className="touch-target flex-1 px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700"
            >
              Сохранить
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
