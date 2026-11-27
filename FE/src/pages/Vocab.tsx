import { syncPendingWords } from '../lib/pending-vocab';
import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { fetchApi } from '../lib/api';
import { BookOpen, Plus, Layers, List, Sparkles, Trash2, Edit2, Search, Download, Compass, HelpCircle, Zap, Eye, Flame } from 'lucide-react';
import Flashcard from '../components/Flashcard';
import TopicExplorer from '../components/TopicExplorer';
import WordContextPanel from '../components/WordContextPanel';
import { speakEnglish as pronounce } from '../lib/speech';

export default function Vocab() {
  const [vocabs, setVocabs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  useEffect(() => {
    const sync = () => { void syncPendingWords().then(setPendingCount).catch(() => undefined); };
    window.addEventListener('online', sync);
    return () => window.removeEventListener('online', sync);
  }, []);
  const [tab, setTab] = useState<'flashcard' | 'list' | 'explore'>('flashcard');
  
  // Search & Filter state (search debounce 300ms để không spam GET /vocab từng ký tự)
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedLevel, setSelectedLevel] = useState('');
  const [selectedKind, setSelectedKind] = useState<'all' | 'word' | 'phrase'>('all');
  const [dueOnly, setDueOnly] = useState(true);

  // Flashcard state
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);

  // Add/Edit form state
  const [word, setWord] = useState('');
  const [meaning, setMeaning] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [importing, setImporting] = useState(false);

  // Panel ngữ cảnh (Phase 5): { vocabId, word } của từ đang xem
  const [contextFor, setContextFor] = useState<{ vocabId: string; word: string } | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const loadVocabs = async (signal?: AbortSignal) => {
    try {
      void syncPendingWords().then(setPendingCount).catch(() => undefined);
      let queryStr = '';
      const params = new URLSearchParams();
      if (debouncedSearch) params.append('search', debouncedSearch);
      if (selectedLevel !== '') params.append('level', selectedLevel);
      if (selectedKind !== 'all') params.append('kind', selectedKind);
      if (dueOnly && tab !== 'explore') params.append('due', 'true');
      if (params.toString()) queryStr = `?${params.toString()}`;

      const res = await fetchApi(`/vocab${queryStr}`, signal ? { signal } : {});
      if (res.success || res.status === 'success') {
        setVocabs(res.data?.vocabs || []);
        setCurrentIndex(0);
      }
    } catch (error: any) {
      if (error?.name === 'AbortError') return;
      console.error('Lỗi tải từ vựng:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    loadVocabs(controller.signal);
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch, selectedLevel, selectedKind, dueOnly, tab]);

  const buildCsv = (rows: any[]) =>
    ['word,meaning,status,nextReviewDate', ...rows.map((v) => [v.word, v.meaning, v.status, v.nextReviewDate].map((value) => `"${String(value ?? '').replaceAll('"', '""')}"`).join(','))].join('\n');

  const downloadCsv = (csv: string, filename: string) => {
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Xuất theo đúng danh sách đang hiển thị (đang lọc flashcard/due thì chỉ xuất subset đó).
  const exportCsv = () => {
    downloadCsv(buildCsv(vocabs), 'toeic-vocabulary.csv');
  };

  // Xuất toàn bộ sổ tay (bỏ mọi bộ lọc) để không tưởng xuất hết mà chỉ được subset.
  const exportAllCsv = async () => {
    try {
      const res = await fetchApi('/vocab');
      const all = res.data?.vocabs || res.data || [];
      if (!Array.isArray(all) || !all.length) {
        alert('Sổ tay đang trống, không có gì để xuất.');
        return;
      }
      downloadCsv(buildCsv(all), 'toeic-vocabulary-full.csv');
    } catch (error: any) {
      alert(error?.message || 'Không xuất được toàn bộ sổ tay.');
    }
  };

  const parseCsvLine = (line: string): string[] => {
    const result: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (char === ',' && !inQuotes) {
        result.push(current.trim().replace(/^"|"$/g, ''));
        current = '';
      } else {
        current += char;
      }
    }
    result.push(current.trim().replace(/^"|"$/g, ''));
    return result;
  };

  const importCsv = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      const rows = (await file.text()).split(/\r?\n/).filter((line) => line.trim()).slice(1);
      let imported = 0;
      const failures: string[] = [];
      for (let i = 0; i < rows.length; i++) {
        const [importedWord, importedMeaning] = parseCsvLine(rows[i]);
        if (!importedWord || !importedMeaning) {
          failures.push(`Dòng ${i + 2}: thiếu từ hoặc nghĩa.`);
          continue;
        }
        try {
          await fetchApi('/vocab', { method: 'POST', body: JSON.stringify({ word: importedWord, meaning: importedMeaning }) });
          imported += 1;
        } catch (error: any) {
          // 1 dòng trùng/lỗi không được dừng cả file (báo rõ để user sửa).
          failures.push(`Dòng ${i + 2} (${importedWord}): ${error?.message || 'lỗi không rõ'}.`);
        }
      }
      alert(
        `Đã import ${imported}/${rows.length} từ vựng.` +
          (failures.length ? `\nLỗi:\n${failures.slice(0, 10).join('\n')}${failures.length > 10 ? `\n... và ${failures.length - 10} dòng nữa.` : ''}` : ''),
      );
      loadVocabs();
    } catch (error: any) {
      alert(error.message || 'Không thể import CSV.');
    } finally {
      event.target.value = '';
      setImporting(false);
    }
  };

  const handleSaveVocab = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!word || !meaning) return;
    setSubmitting(true);
    try {
      if (editingId) {
        await fetchApi(`/vocab/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify({ word, meaning })
        });
        alert('Cập nhật từ vựng thành công!');
        setEditingId(null);
      } else {
        await fetchApi('/vocab', {
          method: 'POST',
          body: JSON.stringify({ word, meaning })
        });
        alert('Thêm từ vựng thành công!');
      }
      setWord('');
      setMeaning('');
      loadVocabs();
    } catch (error: any) {
      alert(error.message || 'Lỗi thao tác từ vựng');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEdit = (v: any) => {
    setEditingId(v.id);
    setWord(v.word);
    setMeaning(v.meaning);
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Bạn có chắc muốn xóa từ này?')) return;
    try {
      await fetchApi(`/vocab/${id}`, { method: 'DELETE' });
      loadVocabs();
    } catch (error) {
      alert('Lỗi khi xóa từ vựng');
    }
  };

  const handleSeedDefault = async () => {
    try {
      const res = await fetchApi('/vocab/seed', { method: 'POST' });
      if (res.success || res.status === 'success') {
        alert('Đã nạp bộ từ vựng mẫu TOEIC thành công!');
        loadVocabs();
      }
    } catch (error) {
      alert('Lỗi nạp từ vựng mẫu');
    }
  };

  const handleReview = async (isRemembered: boolean) => {
    const currentVocab = vocabs[currentIndex];
    if (!currentVocab) return;

    try {
      await fetchApi(`/vocab/${currentVocab.id}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ isRemembered })
      });
      
      setIsFlipped(false);
      if (currentIndex < vocabs.length - 1) {
        setCurrentIndex(currentIndex + 1);
      } else {
        setCurrentIndex(0);
        loadVocabs();
        alert('Đã hoàn thành vòng ôn tập!');
      }
    } catch (error) {
      console.error('Lỗi ôn tập:', error);
    }
  };

  if (loading) return <div className="p-10 text-center text-slate-500 font-medium">Đang tải danh sách từ vựng...</div>;

  return (
    <div className="page page-md space-y-6">
      <Link className="btn-secondary w-fit" to="/vocab/collections">Bộ từ của tôi</Link>
      {pendingCount > 0 && <p role="status" className="text-sm text-slate-600">{pendingCount} từ đang chờ đồng bộ.</p>}
      <div className="hero hero-mint !py-7">
        <div className="hero-ring -right-12 -top-16 h-52 w-52 border-[22px] border-white/15" />
        <div className="relative flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div>
            <p className="hero-eyebrow">Từ vựng</p>
            <h1 className="hero-title">
              <BookOpen className="w-6 h-6" /> Sổ tay từ
            </h1>
            <p className="hero-sub">Từ nào đến hạn sẽ hiện lên trước. Thuộc thì thưa dần, chưa thuộc thì gặp lại sớm.</p>
          </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={handleSeedDefault}
            className="flex items-center gap-1.5 px-3 py-2 bg-white/15 text-white border border-white/25 rounded-xl text-sm font-semibold hover:bg-white/25 transition-colors"
          >
            <Download className="w-4 h-4" /> Nạp từ mẫu
          </button>
          <button onClick={exportCsv} title="Xuất đúng danh sách đang hiển thị" className="flex items-center gap-1.5 px-3 py-2 bg-white/15 text-white border border-white/25 rounded-xl text-sm font-semibold hover:bg-white/25 transition-colors">
            <Download className="w-4 h-4" /> Xuất CSV
          </button>
          <button onClick={exportAllCsv} title="Xuất toàn bộ sổ tay, bỏ mọi bộ lọc" className="flex items-center gap-1.5 px-3 py-2 bg-white/15 text-white border border-white/25 rounded-xl text-sm font-semibold hover:bg-white/25 transition-colors">
            <Download className="w-4 h-4" /> Xuất tất cả
          </button>
          <label className="flex items-center gap-1.5 px-3 py-2 bg-white/15 text-white border border-white/25 rounded-xl text-sm font-semibold hover:bg-white/25 transition-colors cursor-pointer"><Download className="w-4 h-4" /> Nhập CSV<input type="file" accept=".csv,text/csv" disabled={importing} onChange={importCsv} className="hidden" /></label>
          <div className="flex bg-black/20 p-1 rounded-xl border border-white/20">
            <button
              onClick={() => setTab('flashcard')}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                tab === 'flashcard' ? 'bg-white text-emerald-700 shadow-sm' : 'text-white/80 hover:text-white'
              }`}
            >
              <Layers className="w-4 h-4" /> Flashcard
            </button>
            <button
              onClick={() => setTab('list')}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                tab === 'list' ? 'bg-white text-emerald-700 shadow-sm' : 'text-white/80 hover:text-white'
              }`}
            >
              <List className="w-4 h-4" /> Danh sách ({vocabs.length})
            </button>
            <button
              onClick={() => setTab('explore')}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                tab === 'explore' ? 'bg-white text-emerald-700 shadow-sm' : 'text-white/80 hover:text-white'
              }`}
            >
              <Compass className="w-4 h-4" /> Khám phá
            </button>
          </div>
        </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Link to="/vocab/quiz" className="card card-accent p-4 flex items-center gap-3 hover:shadow-card-hover transition-all">
          <span className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-primary-50 text-primary-600 shrink-0">
            <HelpCircle className="w-5 h-5" />
          </span>
          <span>
            <span className="block font-semibold text-slate-900">Kiểm tra từ vựng</span>
            <span className="block text-xs text-slate-500 mt-0.5">Trắc nghiệm, gõ chính tả, đúng/sai, nghe rồi viết — làm xong tự cập nhật thẻ</span>
          </span>
        </Link>
        <Link to="/vocab/quiz?source=hard" className="card card-accent p-4 flex items-center gap-3 hover:shadow-card-hover transition-all">
          <span className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-danger-50 text-danger-600 shrink-0">
            <Flame className="w-5 h-5" />
          </span>
          <span>
            <span className="block font-semibold text-slate-900">Ôn dồn mấy từ hay quên</span>
            <span className="block text-xs text-slate-500 mt-0.5">Mấy từ toàn bị đánh “chưa thuộc” gom hết vô đây</span>
          </span>
        </Link>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Link to="/vocab/game" className="card card-accent p-4 flex items-center gap-3 hover:shadow-card-hover transition-all">
          <span className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-warning-50 text-warning-600 shrink-0">
            <Zap className="w-5 h-5" />
          </span>
          <span>
            <span className="block font-semibold text-slate-900">Game nối từ bấm giờ</span>
            <span className="block text-xs text-slate-500 mt-0.5">Nối từ với nghĩa, đua với đồng hồ, nối sai trừ 3 giây</span>
          </span>
        </Link>
        <Link to="/dictionary" className="card card-accent p-4 flex items-center gap-3 hover:shadow-card-hover transition-all">
          <span className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-sky-50 text-sky-600 shrink-0">
            <Search className="w-5 h-5" />
          </span>
          <span>
            <span className="block font-semibold text-slate-900">Từ điển tra nhanh</span>
            <span className="block text-xs text-slate-500 mt-0.5">Gõ từ ra nghĩa, ví dụ, phát âm — lưu vào sổ 1 chạm</span>
          </span>
        </Link>
      </div>

      {tab !== 'explore' && (
        <>
      {/* Form thêm / sửa từ vựng */}
      <form onSubmit={handleSaveVocab} className="card p-5 flex flex-col md:flex-row gap-4 items-center">
        <input
          type="text"
          placeholder="Từ vựng tiếng Anh (ví dụ: evaluate)"
          value={word}
          onChange={(e) => setWord(e.target.value)}
          className="input"
          required
        />
        <input
          type="text"
          placeholder="Ý nghĩa tiếng Việt (ví dụ: đánh giá)"
          value={meaning}
          onChange={(e) => setMeaning(e.target.value)}
          className="input"
          required
        />
        <div className="flex gap-2 w-full md:w-auto">
          <button
            type="submit"
            disabled={submitting}
            className="btn-primary flex-1 md:flex-none px-6 py-3"
          >
            <Plus className="w-4 h-4" /> {editingId ? 'Cập nhật' : 'Thêm từ mới'}
          </button>
          {editingId && (
            <button
              type="button"
              onClick={() => { setEditingId(null); setWord(''); setMeaning(''); }}
              className="btn-secondary"
            >
              Hủy
            </button>
          )}
        </div>
      </form>

      {/* Bộ công cụ Tìm kiếm và Lọc */}
      <div className="card p-4 flex flex-col md:flex-row gap-4 items-center justify-between">
        <div className="relative w-full md:w-80">
          <Search className="absolute left-3.5 top-3.5 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="Tìm kiếm từ vựng..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="input pl-10"
          />
        </div>
        <div className="flex items-center gap-2 w-full md:w-auto">
          <span className="text-sm font-medium text-slate-500 whitespace-nowrap">Loại:</span>
          <select
            value={selectedKind}
            onChange={(e) => setSelectedKind(e.target.value as 'all' | 'word' | 'phrase')}
            className="input md:w-auto"
          >
            <option value="all">Từ đơn + cụm từ</option>
            <option value="word">Từ đơn</option>
            <option value="phrase">Cụm từ cố định</option>
          </select>
          <span className="text-sm font-medium text-slate-500 whitespace-nowrap">Cấp độ:</span>
          <select
            value={selectedLevel}
            onChange={(e) => setSelectedLevel(e.target.value)}
            className="input md:w-auto"
          >
            <option value="">Tất cả các cấp</option>
            <option value="0">Cấp 0 (mới, cần ôn nhiều)</option>
            <option value="1">Cấp 1</option>
            <option value="2">Cấp 2</option>
            <option value="3">Cấp 3 trở lên</option>
          </select>
          <label className="flex items-center gap-2 text-sm text-slate-600 whitespace-nowrap"><input type="checkbox" checked={dueOnly} onChange={(event) => setDueOnly(event.target.checked)} className="accent-primary-600" /> Cần ôn hôm nay</label>
        </div>
      </div>
        </>
      )}

      {tab === 'explore' ? (
        <TopicExplorer onChanged={loadVocabs} />
      ) : vocabs.length === 0 ? (
        <div className="card p-12 text-center space-y-3">
          <Sparkles className="w-10 h-10 text-primary-400 mx-auto" />
          <p className="text-lg font-semibold text-slate-800">Chưa thấy từ nào.</p>
          <p className="text-sm text-slate-500">Hãy thử tìm kiếm từ khóa khác, bấm "Nạp từ mẫu TOEIC" hoặc thêm từ mới vào sổ tay.</p>
        </div>
      ) : tab === 'flashcard' ? (
        /* Giao diện Flashcard ôn tập — component lật 3D, tối ưu mobile */
        <div className="flex flex-col items-center px-1 sm:px-0">
          <Flashcard
            key={vocabs[currentIndex]?.id ?? currentIndex}
            card={vocabs[currentIndex]}
            index={currentIndex}
            total={vocabs.length}
            flipped={isFlipped}
            onFlip={() => setIsFlipped((prev) => !prev)}
            onPronounce={pronounce}
            onKnown={() => handleReview(true)}
            onUnknown={() => handleReview(false)}
          />
          {vocabs[currentIndex] && (
            <button
              type="button"
              onClick={() => setContextFor({ vocabId: vocabs[currentIndex].id, word: vocabs[currentIndex].word })}
              className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-primary-600 hover:underline"
            >
              <Eye className="w-4 h-4" /> Xem từ trong ngữ cảnh
            </button>
          )}
        </div>
      ) : (
        /* Giao diện Danh sách từ vựng */
        <div className="bg-surface border border-slate-200 rounded-card shadow-card overflow-hidden">
          <div className="divide-y divide-slate-100">
            {vocabs.map((v) => (
              <div key={v.id} className="p-4 flex items-center justify-between hover:bg-slate-50 transition-colors">
                <div>
                  <h3 className="font-semibold text-slate-900 flex items-center gap-2 flex-wrap">
                    {v.word}
                    {/\s/.test(String(v.word || '').trim()) && (
                      <span className="text-[11px] font-medium bg-mint-50 text-mint-700 border border-mint-200 px-2 py-0.5 rounded-full">cụm từ</span>
                    )}
                  </h3>
                  <p className="text-sm text-slate-600">{v.meaning}</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs bg-slate-100 text-slate-600 px-3 py-1 rounded-full font-medium">
                    Cấp {v.status}
                  </span>
                  <button
                    onClick={() => setContextFor({ vocabId: v.id, word: v.word })}
                    className="p-2 text-slate-400 hover:text-primary-600 transition-colors rounded-lg hover:bg-primary-50"
                    title="Xem từ trong ngữ cảnh"
                  >
                    <Eye className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => handleEdit(v)}
                    className="p-2 text-slate-400 hover:text-primary-600 transition-colors rounded-lg hover:bg-primary-50"
                    title="Sửa từ"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => handleDelete(v.id)}
                    className="p-2 text-slate-400 hover:text-danger-600 transition-colors rounded-lg hover:bg-danger-50"
                    title="Xóa từ"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {contextFor && (
        <WordContextPanel vocabId={contextFor.vocabId} displayWord={contextFor.word} onClose={() => setContextFor(null)} />
      )}
    </div>
  );
}