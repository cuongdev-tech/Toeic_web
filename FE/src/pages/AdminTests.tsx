import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { fetchApi } from '../lib/api';
import { PlusCircle, FileText, CheckCircle, Loader2, Edit, Unlink } from 'lucide-react';

export default function AdminTests() {
  // State cho Đề thi mới
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [duration, setDuration] = useState(120);
  // STANDARD = đề chuẩn TOEIC 200 câu / 120 phút (publish bắt đủ số câu từng Part).
  const [format, setFormat] = useState<'STANDARD' | 'CUSTOM'>('CUSTOM');
  
  // State quản lý chung
  const [loading, setLoading] = useState(false);
  const [createdTestId, setCreatedTestId] = useState<string | null>(null);
  
  // State cho danh sách đề thi có sẵn
  const [existingTests, setExistingTests] = useState<any[]>([]);
  const [selectedExistingId, setSelectedExistingId] = useState('');

  // Form state cho câu hỏi (Part 2 TOEIC chỉ có 3 đáp án A/B/C)
  const [partNumber, setPartNumber] = useState(1);
  const [questionText, setQuestionText] = useState('');
  const [options, setOptions] = useState(['A. ', 'B. ', 'C. ', 'D. ']);
  const [correctAnswer, setCorrectAnswer] = useState('A');
  const optionLetters = partNumber === 2 ? ['A', 'B', 'C'] : ['A', 'B', 'C', 'D'];
  const selectPart = (value: number) => {
    setPartNumber(value);
    // Đổi Part 2 <-> khác thì co/giãn số ô đáp án cho đúng chuẩn, giữ nội dung đã nhập.
    setOptions((prev) => {
      const next = [...prev];
      while (next.length < (value === 2 ? 3 : 4)) next.push(`${['A', 'B', 'C', 'D'][next.length]}. `);
      return next.slice(0, value === 2 ? 3 : 4);
    });
    setCorrectAnswer((prev) => (value === 2 && prev === 'D' ? 'A' : prev));
  };
  const [explanation, setExplanation] = useState('');
  const [importing, setImporting] = useState(false);
  const [importReport, setImportReport] = useState<string | null>(null);

  // Câu hỏi hiện có trong đề đã chọn (để xem nhanh + gỡ khỏi đề)
  const [testQuestions, setTestQuestions] = useState<any[]>([]);
  const [loadingQuestions, setLoadingQuestions] = useState(false);

  const loadTestQuestions = async (testId: string) => {
    setLoadingQuestions(true);
    try {
      const res = await fetchApi(`/admin/tests/${testId}/details`);
      if (res.success || res.status === 'success') {
        setTestQuestions(res.data?.questions || []);
      }
    } catch (err) {
      console.error('Lỗi tải câu hỏi của đề:', err);
    } finally {
      setLoadingQuestions(false);
    }
  };

  // Tải danh sách đề thi cũ khi vào trang
  useEffect(() => {
    const loadTests = async () => {
      try {
        const res = await fetchApi('/admin/tests');
        if (res.success) {
          // Tùy cấu trúc API trả về, lấy mảng data
          const testsArray = res.data?.tests || res.data || [];
          setExistingTests(testsArray);
        }
      } catch (err) {
        console.error('Lỗi tải danh sách đề:', err);
      }
    };
    loadTests();
  }, []);

  // Xử lý tạo đề thi mới
  const handleCreateTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetchApi('/admin/tests', {
        method: 'POST',
        body: JSON.stringify({ title, description, duration, format })
      });
      if (res.success) {
        alert('Tạo đề thi thành công! Giờ bạn có thể thêm câu hỏi bên dưới.');
        const newTest = res.data?.test || res.data;
        setCreatedTestId(newTest?.id || null);
        if (newTest?.id) {
          setExistingTests((items) => [newTest, ...items]);
          setSelectedExistingId(newTest.id);
        }
        setTestQuestions([]);
      } else {
        throw new Error(res.message);
      }
    } catch (err: any) {
      alert(err.message || 'Lỗi tạo đề thi');
    } finally {
      setLoading(false);
    }
  };

  // Xử lý chọn đề thi có sẵn
  const handleSelectExistingTest = () => {
    if (!selectedExistingId) {
      alert('Vui lòng chọn một đề thi từ danh sách!');
      return;
    }
    setCreatedTestId(selectedExistingId);
    loadTestQuestions(selectedExistingId);
  };

  const handleTogglePublish = async () => {
    const test = existingTests.find((item) => item.id === selectedExistingId);
    if (!test) return;
    const nextStatus = test.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED';
    // Đề STANDARD bắt đủ cấu trúc 200 câu + đúng 120 phút (BE chặn): báo trước
    // để admin không bấm Đăng rồi mới biết lỗi.
    if (nextStatus === 'PUBLISHED' && test.format === 'STANDARD' && test.duration !== 120) {
      if (!window.confirm(`Đề STANDARD phải đúng 120 phút (hiện ${test.duration} phút). Vẫn thử xuất bản?`)) return;
    }
    try {
      const res = await fetchApi(`/admin/tests/${test.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.success && res.status !== 'success') throw new Error(res.message || 'Không thể đổi trạng thái đề thi.');
      setExistingTests((items) => items.map((item) => item.id === test.id ? { ...item, status: nextStatus } : item));
      // Đề luyện chưa chuẩn vẫn cho publish nhưng cảnh báo rõ để admin biết.
      const warnings: string[] = res.data?.structure?.warnings || [];
      if (nextStatus === 'PUBLISHED' && warnings.length) {
        alert(`Đã xuất bản (đề luyện). Lưu ý cấu trúc chưa chuẩn TOEIC:\n- ${warnings.join('\n- ')}`);
      }
    } catch (error: any) {
      alert(error.message || 'Không thể đổi trạng thái đề thi.');
    }
  };

  // Xử lý thêm câu hỏi
  const handleAddQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createdTestId) return;
    // Chặn sớm nội dung rỗng ruột ("A. " chỉ có prefix) để BE không trả 400 khó hiểu.
    if (!questionText.trim()) {
      alert('Nhập nội dung câu hỏi (không để trống).');
      return;
    }
    const emptyOpt = options.findIndex((o) => !String(o || '').slice(1).replace(/^[\s.\):\-]+/, '').trim());
    if (emptyOpt >= 0) {
      alert(`Đáp án ${optionLetters[emptyOpt]} đang trống nội dung.`);
      return;
    }
    setLoading(true);
    try {
      const res = await fetchApi(`/admin/tests/${createdTestId}/questions`, {
        method: 'POST',
        body: JSON.stringify({
          partNumber: Number(partNumber),
          questionText,
          options,
          correctAnswer,
          explanation
        })
      });
      if (res.success) {
        alert('Thêm câu hỏi thành công!');
        setQuestionText('');
        setExplanation('');
        if (createdTestId) loadTestQuestions(createdTestId);
      } else {
        throw new Error(res.message);
      }
    } catch (err: any) {
      alert(err.message || 'Lỗi thêm câu hỏi');
    } finally {
      setLoading(false);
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

  const handleImportCsv = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !createdTestId) return;
    setImporting(true);
    setImportReport(null);
    try {
      const lines = (await file.text()).split(/\r?\n/).filter((line) => line.trim());
      if (lines.length < 2) throw new Error('CSV phải có header và ít nhất một câu hỏi.');
      const rows = lines.slice(1).map(parseCsvLine);
      let ok = 0;
      const failures: string[] = [];
      for (let i = 0; i < rows.length; i++) {
        const [questionText, optionA, optionB, optionC, optionD, correctAnswer, explanationText, part] = rows[i];
        const lineNo = i + 2;
        const parsedPart = Number(part);
        if (part !== undefined && part !== '' && (!Number.isInteger(parsedPart) || parsedPart < 1 || parsedPart > 7)) {
          failures.push(`Dòng ${lineNo}: Part phải từ 1 đến 7.`);
          continue;
        }
        const rowPart = Number.isInteger(parsedPart) && parsedPart >= 1 && parsedPart <= 7 ? parsedPart : 1;
        const rowLetters = rowPart === 2 ? ['A', 'B', 'C'] : ['A', 'B', 'C', 'D'];
        const rowOptions = rowPart === 2 ? [optionA, optionB, optionC] : [optionA, optionB, optionC, optionD];
        const normalizedAnswer = String(correctAnswer || '').trim().toUpperCase();
        if (!questionText?.trim() || !rowLetters.includes(normalizedAnswer)) {
          failures.push(`Dòng ${lineNo}: thiếu nội dung hoặc đáp án không thuộc ${rowLetters.join('/')}.`);
          continue;
        }
        if (rowOptions.some((o) => !String(o || '').trim())) {
          failures.push(`Dòng ${lineNo}: thiếu nội dung đáp án (Part ${rowPart} cần ${rowOptions.length} ô).`);
          continue;
        }
        try {
          await fetchApi(`/admin/tests/${createdTestId}/questions`, {
            method: 'POST',
            body: JSON.stringify({ partNumber: rowPart, questionText: String(questionText).trim(), options: rowOptions.map((o) => String(o).trim()), correctAnswer: normalizedAnswer, explanation: explanationText || '' }),
          });
          ok += 1;
        } catch (err: any) {
          failures.push(`Dòng ${lineNo}: ${err.message || 'lỗi không rõ'}.`);
        }
      }
      setImportReport(
        `Import xong: ${ok}/${rows.length} câu thành công${failures.length ? `. Lỗi:\n${failures.slice(0, 10).join('\n')}${failures.length > 10 ? `\n... và ${failures.length - 10} dòng nữa.` : ''}` : '.'}`,
      );
      await loadTestQuestions(createdTestId);
    } catch (error: any) {
      alert(error.message || 'Không thể import CSV.');
    } finally {
      event.target.value = '';
      setImporting(false);
    }
  };

  const handleUnlinkQuestion = async (questionId: string) => {
    if (!createdTestId || !window.confirm('Gỡ câu hỏi khỏi đề này? (Câu hỏi vẫn giữ lại trong kho)')) return;
    try {
      await fetchApi(`/admin/tests/${createdTestId}/questions/${questionId}`, { method: 'DELETE' });
      loadTestQuestions(createdTestId);
    } catch (error: any) {
      alert(error.message || 'Không thể gỡ câu hỏi.');
    }
  };

  const handleImportExcel = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !createdTestId) return;
    const formData = new FormData();
    formData.append('file', file);
    setImporting(true);
    try {
      // Qua fetchApi để được tự refresh token khi 401 (fetch thô sẽ 401 cứng).
      const preview = await fetchApi(`/admin/tests/${createdTestId}/questions/import-excel?preview=true`, { method: 'POST', body: formData });
      const titles = (preview.data?.titles ?? []).join('\n');
      if (!window.confirm(`Import ${preview.data?.count ?? 0} câu hỏi?

${titles}`)) return;
      const data = await fetchApi(`/admin/tests/${createdTestId}/questions/import-excel`, { method: 'POST', body: formData });
      alert(`Đã import ${data.data?.imported || 0} câu hỏi từ Excel.`);
      loadTestQuestions(createdTestId);
    } catch (error: any) {
      const rows: { row: number; message: string }[] = error?.details?.errors ?? [];
      const heading = error?.message || 'Không thể import Excel.';
      alert([heading, ...rows.map(({ row, message }) => `Dòng ${row} – ${message}`)].join('\n'));
    }
    finally { event.target.value = ''; setImporting(false); }
  };

  return (
    <div className="page page-md font-sans space-y-6">
      <div className="hero hero-dark !py-7">
        <div className="relative">
        <p className="hero-eyebrow !text-amber-100/80">Dành cho quản trị viên</p>
        <h1 className="hero-title">
          <FileText className="w-6 h-6 text-amber-200/90" /> Soạn đề
        </h1>
        <p className="hero-sub !text-slate-300/90">Tạo đề mới, hoặc mở đề có sẵn để thêm câu hỏi.</p>
        </div>
      </div>

      <Link className="btn-secondary" to="/content-studio">Biên tập, duyệt và xuất bản</Link>
      {!createdTestId ? (
        <div className="space-y-6">
          {/* TÍNH NĂNG MỚI: CHỌN ĐỀ THI ĐÃ CÓ */}
          <div className="card space-y-4">
            <h2 className="text-lg font-semibold text-slate-800 flex items-center gap-2">
              <Edit className="w-5 h-5 text-primary-500" /> Mở đề có sẵn để thêm câu hỏi
            </h2>
            <div className="flex gap-4">
              <select 
                value={selectedExistingId}
                onChange={(e) => setSelectedExistingId(e.target.value)}
                className="input flex-1"
              >
                <option value="">Chọn đề muốn thêm câu hỏi</option>
                {existingTests.map((t: any) => (
                  <option key={t.id} value={t.id}>{t.title}{t.format === 'STANDARD' ? ' [Chuẩn]' : ''} ({t.status === 'PUBLISHED' ? 'đã đăng' : 'nháp'})</option>
                ))}
              </select>
              <button 
                onClick={handleSelectExistingTest}
                className="btn-admin px-6 py-3"
              >
                Chọn đề này
              </button>
              <button type="button" onClick={handleTogglePublish} className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-inner border border-primary-200 text-primary-600 text-sm font-medium transition-colors hover:bg-primary-50">
                {existingTests.find((item) => item.id === selectedExistingId)?.status === 'PUBLISHED' ? 'Đưa về nháp' : 'Đăng đề'}
              </button>
            </div>
          </div>

          {/* HOẶC TẠO MỚI (GIỮ NGUYÊN NHƯ CŨ) */}
          <div className="relative flex items-center py-2">
            <div className="flex-grow border-t border-slate-200"></div>
            <span className="flex-shrink-0 mx-4 text-slate-400 text-sm font-medium">Hoặc tạo mới</span>
            <div className="flex-grow border-t border-slate-200"></div>
          </div>

          <form onSubmit={handleCreateTest} className="card space-y-4">
            <h2 className="text-lg font-semibold text-slate-800">Khởi tạo thông tin đề thi mới</h2>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Tiêu đề đề thi</label>
              <input 
                type="text" 
                value={title} 
                onChange={e => setTitle(e.target.value)} 
                className="input"
                required 
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Mô tả</label>
              <textarea 
                value={description} 
                onChange={e => setDescription(e.target.value)} 
                className="input"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Thời gian làm bài (phút, 1–300{format === 'STANDARD' ? '; đề chuẩn phải đúng 120' : ''})</label>
              <input
                type="number"
                min={1}
                max={300}
                value={duration}
                onChange={e => setDuration(Math.min(300, Math.max(1, Math.floor(Number(e.target.value) || 0) || 1)))}
                className="input"
                required
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Định dạng đề</label>
              <select value={format} onChange={e => setFormat(e.target.value as 'STANDARD' | 'CUSTOM')} className="input">
                <option value="CUSTOM">Đề luyện (tự chọn số câu / thời gian)</option>
                <option value="STANDARD">Đề chuẩn TOEIC (200 câu / 120 phút)</option>
              </select>
              {format === 'STANDARD' && (
                <p className="text-xs text-slate-500 mt-1">Publish yêu cầu đủ 6/25/39/30/30/16/54 câu Part 1–7 và đúng 120 phút.</p>
              )}
            </div>
            <button 
              type="submit" 
              disabled={loading}
              className="btn-primary w-full py-3"
            >
              {loading && <Loader2 className="w-5 h-5 animate-spin" />} Tạo Đề Thi & Tiếp Tục
            </button>
          </form>
        </div>
      ) : (
        /* BƯỚC 2: THÊM CÂU HỎI VÀO ĐỀ THI ĐÃ CHỌN */
        <div className="space-y-6">
          <div className="bg-success-50 border border-success-200 p-4 rounded-inner flex items-center justify-between">
            <span className="text-success-800 font-medium flex items-center gap-2">
              <CheckCircle className="w-5 h-5" /> Đang thêm câu hỏi cho đề thi (ID: {createdTestId})
            </span>
            <button 
              onClick={() => setCreatedTestId(null)} 
              className="text-sm text-primary-600 font-semibold hover:underline"
            >
              ← Quay lại chọn đề khác
            </button>
          </div>

          <div className="card space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-800">
                Câu hỏi hiện có ({loadingQuestions ? '...' : testQuestions.length})
              </h2>
              <Link to={`/admin/tests/${createdTestId}/edit`} className="text-sm text-primary-600 font-semibold hover:underline">
                Mở trình sửa đầy đủ (nhóm, media, transcript) →
              </Link>
            </div>
            {loadingQuestions ? (
              <p className="text-sm text-slate-500">Đang tải...</p>
            ) : testQuestions.length === 0 ? (
              <p className="text-sm text-slate-500">Đề chưa có câu hỏi nào. Thêm bên dưới hoặc import CSV/Excel.</p>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto">
                {testQuestions.map((q: any) => (
                  <div key={q.id} className="p-3 bg-slate-50 rounded-xl border border-slate-100 text-sm flex justify-between items-center gap-2">
                    <span className="min-w-0">
                      <strong>{q.orderIndex}.</strong> <span className="break-words">{q.questionText}</span>{' '}
                      <span className="text-slate-500 whitespace-nowrap">(Part {q.partNumber} — {q.correctAnswer})</span>
                    </span>
                    <button
                      type="button"
                      title="Gỡ khỏi đề (giữ trong kho)"
                      onClick={() => handleUnlinkQuestion(q.id)}
                      className="p-1.5 shrink-0 text-slate-400 hover:text-warning-600 rounded-lg hover:bg-warning-50"
                    >
                      <Unlink className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <form onSubmit={handleAddQuestion} className="card space-y-4">
            <h2 className="text-lg font-semibold text-slate-800">Bước 2: Thêm câu hỏi</h2>
            
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Part số mấy?</label>
                <select
                  value={partNumber}
                  onChange={e => selectPart(Number(e.target.value))}
                  className="input"
                >
                  {[1, 2, 3, 4, 5, 6, 7].map(p => <option key={p} value={p}>Part {p}{p === 2 ? ' (3 đáp án)' : ''}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Đáp án đúng</label>
                <select
                  value={correctAnswer}
                  onChange={e => setCorrectAnswer(e.target.value)}
                  className="input"
                >
                  {optionLetters.map(opt => <option key={opt} value={opt}>Đáp án {opt}</option>)}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Nội dung câu hỏi</label>
              <textarea 
                value={questionText} 
                onChange={e => setQuestionText(e.target.value)} 
                placeholder="Nhập câu hỏi..." 
                className="input"
                required 
              />
            </div>

            <div className="space-y-2">
              <label className="block text-sm font-medium text-slate-700">Các lựa chọn đáp án</label>
              {options.map((opt, idx) => (
                <input 
                  key={idx}
                  type="text"
                  value={opt}
                  onChange={e => {
                    const newOpts = [...options];
                    newOpts[idx] = e.target.value;
                    setOptions(newOpts);
                  }}
                  className="w-full p-2.5 border border-slate-200 rounded-lg outline-none text-sm"
                  required
                />
              ))}
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Lời giải chi tiết</label>
              <textarea 
                value={explanation} 
                onChange={e => setExplanation(e.target.value)} 
                placeholder="Giải thích vì sao chọn đáp án đó..." 
                className="input"
              />
            </div>

            <button 
              type="submit" 
              disabled={loading}
              className="btn-admin w-full py-3"
            >
              {loading && <Loader2 className="w-5 h-5 animate-spin" />} <PlusCircle className="w-5 h-5" /> Lưu và Thêm Câu Tiếp Theo
            </button>
            <div className="border-t border-slate-100 pt-4"><label className="block text-sm font-medium text-slate-700 mb-2">Import CSV hàng loạt</label><p className="text-xs text-slate-500 mb-2">Header: questionText, optionA, optionB, optionC, optionD, correctAnswer, explanation, partNumber</p><input type="file" accept=".csv,text/csv" disabled={importing} onChange={handleImportCsv} className="text-sm" />{importReport && <pre className="mt-2 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-inner p-3 whitespace-pre-wrap">{importReport}</pre>}</div>
            <div className="border-t border-slate-100 pt-4"><label className="block text-sm font-medium text-slate-700 mb-2">Import Excel hoặc CSV</label><p className="text-xs text-slate-500 mb-2">Cột: questionText, optionA, optionB, optionC, optionD, correctAnswer, explanation, partNumber, difficulty, tags</p><input type="file" accept=".xlsx,.csv" disabled={importing} onChange={handleImportExcel} className="text-sm" /></div>
          </form>
        </div>
      )}
    </div>
  );
}
