import React, { useEffect, useState } from 'react';
import { fetchApi } from '../lib/api';
import { SUGGESTED_TAGS } from '../lib/tags';

interface Props {
  selected: string[];
  onChange: (tags: string[]) => void;
}

/**
 * Chọn chủ điểm để luyện (Phase 3) + gợi ý 1 chạm tag yếu nhất
 * từ GET /analytics/weaknesses (radarChartByTag, subject trùng tên tag).
 */
export default function TagFilter({ selected, onChange }: Props) {
  const [weakest, setWeakest] = useState<{ subject: string; score: number } | null>(null);

  useEffect(() => {
    fetchApi('/analytics/weaknesses')
      .then((res) => {
        const list: Array<{ subject: string; score: number }> = res.data?.radarChartByTag || [];
        const cand = list
          .filter((t) => SUGGESTED_TAGS.includes(t.subject))
          .sort((a, b) => a.score - b.score)[0];
        if (cand) setWeakest({ subject: cand.subject, score: cand.score });
      })
      .catch(() => undefined);
  }, []);

  const toggle = (tag: string) => {
    onChange(selected.includes(tag) ? selected.filter((t) => t !== tag) : [...selected, tag]);
  };

  return (
    <div className="mt-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-sm font-medium text-slate-600">Chủ điểm <span className="font-normal text-slate-400">(tùy chọn — để trống là luyện tất cả)</span></p>
        {selected.length > 0 && (
          <button type="button" onClick={() => onChange([])} className="text-xs font-medium text-slate-500 hover:text-slate-800">
            Xóa lọc
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-2 mt-2">
        {SUGGESTED_TAGS.map((tag) => {
          const active = selected.includes(tag);
          return (
            <button
              key={tag}
              type="button"
              onClick={() => toggle(tag)}
              aria-pressed={active}
              className={`px-4 py-2 rounded-full border text-sm font-medium ${active ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-slate-600 border-slate-200 hover:border-primary-300'}`}
            >
              {tag}
            </button>
          );
        })}
      </div>
      {weakest && !selected.includes(weakest.subject) && (
        <button
          type="button"
          onClick={() => onChange([weakest.subject])}
          className="mt-2 text-xs font-medium text-primary-600 hover:underline"
        >
          Tag yếu nhất của bạn: {weakest.subject} ({weakest.score}%) — bấm để luyện ngay
        </button>
      )}
      {selected.length > 0 && (
        <p className="text-xs text-slate-500 mt-2">Tổ hợp Part + chủ điểm quá hẹp có thể hết câu — thử bỏ bớt tag nếu báo thiếu câu hỏi.</p>
      )}
    </div>
  );
}
