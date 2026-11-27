import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { fetchApi, resolveMediaUrl } from '../lib/api';
import { downloadJson } from '../lib/download';
import { speakEnglish } from '../lib/speech';
import VoicePicker from '../components/VoicePicker';

type Word = { id: string; word: string; meaning: string; collection: string | null; example: string | null; audioUrl: string | null; status: number; reviewCount: number; missCount: number; nextReviewDate: string };
type Clip = { key: string; value: { label: string; part: number; start: number; end: number; audioUrl: string | null; text: string } };
type Totals = { collection: string | null; _count: { _all: number }; _sum: { reviewCount: number | null; missCount: number | null } };

export default function StudyLibrary({ listening = false }: { listening?: boolean }) {
  const [words, setWords] = useState<Word[]>([]);
  const [clips, setClips] = useState<Clip[]>([]);
  const [totals, setTotals] = useState<Totals[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('');
  const [mode, setMode] = useState('all');
  const [editing, setEditing] = useState<Word | null>(null);
  const [deck, setDeck] = useState<Word[]>([]);
  const [deckIndex, setDeckIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);

  async function load() {
    try {
      const { data } = await fetchApi(listening ? '/study/listening' : '/study/vocabulary');
      if (listening) setClips(data);
      else { setWords(data.words); setTotals(data.totals); }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Không tải được dữ liệu.'); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, [listening]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    setBusy(true);
    try {
      await fetchApi(`/study/vocabulary/${editing.id}`, { method: 'PATCH', body: JSON.stringify(editing) });
      setEditing(null);
      setMessage('Đã lưu thông tin.');
      await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Chưa lưu được.'); }
    finally { setBusy(false); }
  }

  async function importWords(file: File) {
    setBusy(true);
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('Tệp JSON phải nhỏ hơn 5 MB.');
      const parsed: unknown = JSON.parse(await file.text());
      const rows = Array.isArray(parsed) ? parsed : (parsed as { words?: unknown })?.words;
      if (!Array.isArray(rows)) throw new Error('Tệp phải chứa danh sách từ vựng.');
      let imported = 0;
      let skipped = 0;
      for (let offset = 0; offset < rows.length; offset += 100) {
        const { data } = await fetchApi('/study/vocabulary/import', { method: 'POST', body: JSON.stringify({ words: rows.slice(offset, offset + 100) }) });
        imported += data.imported;
        skipped += data.skipped;
      }
      setMessage(`Đã nhập ${imported} từ, bỏ qua ${skipped} từ trùng.`);
      await load();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Không nhập được tệp.';
      await load();
      setMessage(message);
    }
    finally { setBusy(false); }
  }

  const visible = words.filter((word) => (!filter || word.collection === filter) &&
    (mode === 'all' || (mode === 'forgotten' && word.missCount > 0) ||
     (mode === 'phrase' && /\s/.test(word.word)) || (mode === 'example' && !!word.example)));
  const dueCards = visible.filter(word => new Date(word.nextReviewDate).getTime() <= Date.now());
  const card = deck[deckIndex];

  async function review(isRemembered: boolean) {
    if (!card || busy) return;
    setBusy(true);
    try {
      const { data } = await fetchApi(`/vocab/${card.id}/review`, { method: 'PATCH', body: JSON.stringify({ isRemembered }) });
      setWords(rows => rows.map(word => word.id === card.id ? data.vocab : word));
      setRevealed(false);
      if (deckIndex + 1 < deck.length) setDeckIndex(deckIndex + 1);
      else { setDeck([]); setMessage(`Đã ôn ${deck.length} thẻ.`); await load(); }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Chưa cập nhật được lượt ôn.'); }
    finally { setBusy(false); }
  }

  return <main className="page page-lg py-6 space-y-6">
    <header className="hero hero-indigo"><h1 className="hero-title">{listening ? 'Đoạn nghe đã lưu' : 'Bộ từ của tôi'}</h1>
      <p className="hero-sub">{listening ? 'Mở lại đoạn khó và nghe theo mốc đã lưu.' : 'Xếp từ theo bộ, xem câu ví dụ và tìm lại các từ hay quên.'}</p>
    </header>
    <Link className="btn-secondary" to={listening ? '/listening' : '/vocab'}>{listening ? 'Về luyện nghe' : 'Về sổ từ'}</Link>
    <VoicePicker />
    {message && <p role="status" className="card text-sm">{message}</p>}
    {loading && <p role="status">Đang tải…</p>}
    {listening ? <section className="grid gap-3 md:grid-cols-2">
      {!loading && !clips.length && <p>Chưa có đoạn nào. Mở một bài luyện nghe để lưu đoạn khó.</p>}
      {clips.map(({ key, value }) => <article key={key} className="card space-y-3">
        <h2 className="font-semibold">{value.label}</h2><p className="text-sm">Part {value.part} · {value.start.toFixed(1)}–{value.end.toFixed(1)} giây</p>
        {value.audioUrl ? <audio controls className="w-full" src={resolveMediaUrl(value.audioUrl)}
          onLoadedMetadata={(event) => { event.currentTarget.currentTime = value.start; }}
          onTimeUpdate={(event) => {
            if (event.currentTarget.currentTime >= value.end) { event.currentTarget.pause(); event.currentTarget.currentTime = value.start; }
          }} /> : <button className="btn-secondary" onClick={() => speakEnglish(value.text)}>Nghe giọng đọc</button>}
        <button className="btn-secondary" onClick={async () => {
          try { await fetchApi(`/study/listening/${key}`, { method: 'DELETE' }); setClips((rows) => rows.filter((row) => row.key !== key)); }
          catch (error) { setMessage(error instanceof Error ? error.message : 'Không bỏ lưu được.'); }
        }}>Bỏ lưu</button>
      </article>)}
    </section> : <>
      <section className="card flex flex-wrap gap-3 items-center">
        <label className="text-sm">Bộ từ <select className="input" value={filter} onChange={(event) => setFilter(event.target.value)}>
          <option value="">Tất cả bộ</option>{totals.filter((row) => row.collection).map((row) => <option key={row.collection} value={row.collection!}>{row.collection}</option>)}
        </select></label>
        <label className="text-sm">Ôn theo <select className="input" value={mode} onChange={(event) => setMode(event.target.value)}>
          <option value="all">Tất cả từ</option><option value="forgotten">Từ hay quên</option><option value="phrase">Cụm từ</option><option value="example">Có ngữ cảnh</option>
        </select></label>
        <button className="btn-secondary" onClick={() => downloadJson('toeic-bo-tu.json', { words: visible })}>Xuất JSON</button>
        <button className="btn-primary" disabled={!dueCards.length || busy} onClick={() => {
          setDeck(dueCards); setDeckIndex(0); setRevealed(false); setMessage('');
        }}>Ôn {dueCards.length} thẻ đến hạn</button>
        <label className="text-sm">Nhập JSON <input type="file" className="input" accept=".json,application/json" disabled={busy} onChange={(event) => {
          const file = event.target.files?.[0]; event.target.value = ''; if (file) void importWords(file);
        }} /></label>
      </section>
      {card && <section className="card space-y-3" aria-label="Ôn từ theo bộ">
        <p className="text-sm">Thẻ {deckIndex + 1}/{deck.length}</p>
        <h2 className="text-xl font-semibold">
          {mode === 'example' && card.example && !revealed && card.example.toLowerCase().includes(card.word.toLowerCase())
            ? card.example.replace(new RegExp(card.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '…') : card.word}
        </h2>
        {revealed ? <>
          <p>{card.word} · {card.meaning}</p>{card.example && <p className="italic">{card.example}</p>}
          {card.audioUrl ? <audio key={card.id} controls className="w-full" src={card.audioUrl} />
            : <button className="btn-secondary" onClick={() => speakEnglish(card.word)}>Nghe phát âm</button>}
          <div className="flex flex-wrap gap-2"><button className="btn-secondary" disabled={busy} onClick={() => void review(false)}>Chưa thuộc</button>
            <button className="btn-primary" disabled={busy} onClick={() => void review(true)}>Đã thuộc</button></div>
        </> : <button className="btn-primary" onClick={() => setRevealed(true)}>Xem đáp án</button>}
        <button className="text-sm underline" onClick={() => setDeck([])}>Dừng ôn</button>
      </section>}
      <section className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{totals.map((row) => {
        const count = row._sum.reviewCount ?? 0;
        return <div className="card" key={row.collection ?? 'uncategorized'}><p className="font-semibold">{row.collection ?? 'Chưa xếp bộ'}</p>
          <p className="text-sm">{row._count._all} từ · {count ? `nhớ ${Math.round((count - (row._sum.missCount ?? 0)) / count * 100)}% qua ${count} lượt ôn` : 'Chưa ôn'}</p></div>;
      })}</section>
      {editing && <form className="card space-y-3" onSubmit={save}>
        <h2 className="font-semibold">Sửa thẻ {editing.word}</h2>
        <label className="block">Tên bộ<input className="input" maxLength={80} value={editing.collection ?? ''} onChange={(event) => setEditing({ ...editing, collection: event.target.value })} /></label>
        <label className="block">Câu ví dụ<textarea className="input" maxLength={600} value={editing.example ?? ''} onChange={(event) => setEditing({ ...editing, example: event.target.value })} /></label>
        <label className="block">URL audio HTTPS<input className="input" type="url" value={editing.audioUrl ?? ''} onChange={(event) => setEditing({ ...editing, audioUrl: event.target.value })} /></label>
        <div className="flex gap-3"><button className="btn-primary" disabled={busy}>Lưu thẻ</button><button className="btn-secondary" type="button" onClick={() => setEditing(null)}>Hủy</button></div>
      </form>}
      <section className="grid gap-3 md:grid-cols-2">
        {!loading && !visible.length && <p>Chưa có từ phù hợp.</p>}
        {visible.map((word) => <article key={word.id} className="card space-y-2">
          <h2 className="font-semibold">{word.word} {word.missCount > 0 && <span className="text-xs text-amber-700">Đã quên {word.missCount} lần</span>}</h2>
          <p>{word.meaning}</p>{word.example && <p className="text-sm text-slate-600 italic">{word.example}</p>}
          {word.audioUrl ? <audio controls preload="none" className="w-full" src={word.audioUrl} /> : <button className="btn-secondary" onClick={() => speakEnglish(word.word)}>Nghe</button>}
          <button className="btn-secondary ml-2" onClick={() => setEditing(word)}>Sửa thẻ</button>
        </article>)}
      </section>
    </>}
  </main>;
}
