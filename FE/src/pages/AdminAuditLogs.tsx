import React, { useEffect, useState } from 'react';
import { ClipboardList, Loader2, ChevronLeft, ChevronRight, AlertCircle } from 'lucide-react';
import { fetchApi } from '../lib/api';

const PAGE_SIZE = 50;

export default function AdminAuditLogs() {
  const [logs, setLogs] = useState<any[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    fetchApi(`/admin/audit-logs?page=${page}&limit=${PAGE_SIZE}`)
      .then((response) => {
        if (cancelled) return;
        setLogs(response.data?.logs || []);
        const pag = response.data?.pagination;
        if (pag) {
          setTotalPages(Math.max(1, pag.totalPages || 1));
          setTotal(pag.total || 0);
          // BE clamp safePage: đồng bộ page local để nút phân trang không lệch.
          if (pag.page !== page) setPage(pag.page);
        }
      })
      .catch((err: any) => {
        if (!cancelled) setError(err?.message || 'Không thể tải nhật ký.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page]);

  if (loading) return <div className="p-10 text-center"><Loader2 className="animate-spin mx-auto text-primary-600" /></div>;

  return <div className="page page-xl space-y-6"><div><h1 className="text-2xl font-semibold text-slate-900 flex items-center gap-2"><ClipboardList className="text-primary-600" /> Nhật ký Admin</h1><p className="text-slate-500 mt-1">Theo dõi các thao tác bảo mật trên hệ thống.</p></div>{error && <div className="bg-danger-50 border border-danger-200 text-danger-600 px-4 py-3 rounded-inner flex items-start gap-3"><AlertCircle className="w-5 h-5 shrink-0 mt-0.5" /><p className="text-sm font-medium">{error}</p></div>}<div className="bg-surface border border-slate-200 rounded-card shadow-card overflow-hidden"><div className="divide-y divide-slate-100">{logs.map((log) => <div key={log.id} className="p-5 grid grid-cols-1 md:grid-cols-[180px_1fr_220px] gap-3 items-center"><div className="text-sm font-semibold text-slate-800">{log.action}</div><div><p className="text-sm text-slate-700">{log.entity}{log.entityId ? ` #${log.entityId}` : ''}</p><p className="text-xs text-slate-400 mt-1">{log.actor?.fullName || log.actor?.email || 'Admin'}</p></div><time className="text-xs text-slate-500 md:text-right">{new Date(log.createdAt).toLocaleString('vi-VN')}</time></div>)}{logs.length === 0 && !error && <p className="p-10 text-center text-slate-500">Chưa có thao tác nào được ghi nhận.</p>}</div></div>{totalPages > 1 && <nav aria-label="Phân trang nhật ký" className="flex items-center justify-center gap-3"><button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1} className="btn-secondary px-3 py-2" aria-label="Trang trước"><ChevronLeft className="w-4 h-4" /></button><span className="text-sm text-slate-600">Trang <strong>{page}</strong>/{totalPages} ({total} bản ghi)</span><button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages} className="btn-secondary px-3 py-2" aria-label="Trang sau"><ChevronRight className="w-4 h-4" /></button></nav>}</div>;
}
