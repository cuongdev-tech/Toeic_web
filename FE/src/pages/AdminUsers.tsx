import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, Unlock, Loader2, Users, ChevronRight, ChevronLeft, AlertCircle } from 'lucide-react';
import { fetchApi } from '../lib/api';

const PAGE_SIZE = 20;

export default function AdminUsers() {
  const [users, setUsers] = useState<any[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pendingId, setPendingId] = useState<string | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    fetchApi(`/admin/users?page=${page}&limit=${PAGE_SIZE}`)
      .then((response) => {
        if (cancelled) return;
        setUsers(response.data?.users || []);
        const pag = response.data?.pagination;
        if (pag) {
          setTotalPages(Math.max(1, pag.totalPages || 1));
          setTotal(pag.total || 0);
          // BE clamp safePage: đồng bộ page local để nút phân trang không lệch.
          if (pag.page !== page) setPage(pag.page);
        } else {
          // Tương thích BE cũ trả mảng trần (không pagination).
          setTotalPages(1);
          setTotal((response.data?.users || []).length);
        }
      })
      .catch((err: any) => {
        if (!cancelled) setError(err?.message || 'Không thể tải danh sách học viên.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page]);

  const toggleStatus = async (event: React.MouseEvent, user: any) => {
    event.stopPropagation();
    if (pendingId) return;
    setPendingId(user.id);
    try {
      await fetchApi(`/admin/users/${user.id}/status`, { method: 'PATCH', body: JSON.stringify({ isActive: !user.isActive }) });
      setUsers((items) => items.map((item) => item.id === user.id ? { ...item, isActive: !item.isActive } : item));
    } catch (error: any) {
      alert(error.message || 'Không thể cập nhật trạng thái tài khoản.');
    } finally {
      setPendingId(null);
    }
  };

  if (loading) return <div className="p-10 text-center"><Loader2 className="animate-spin mx-auto text-primary-600" /></div>;

  return <div className="page page-xl space-y-6"><div className="hero hero-dark !py-7"><div className="relative"><p className="hero-eyebrow !text-amber-100/80">Dành cho quản trị viên</p><h1 className="hero-title"><Users className="w-6 h-6 text-amber-200/90" /> Học viên</h1><p className="hero-sub !text-slate-300/90">Bấm vào từng bạn để xem quá trình học.</p></div></div>{error && <div className="bg-danger-50 border border-danger-200 text-danger-600 px-4 py-3 rounded-inner flex items-start gap-3"><AlertCircle className="w-5 h-5 shrink-0 mt-0.5" /><p className="text-sm font-medium">{error}</p></div>}<div className="bg-surface border border-slate-200 rounded-card shadow-card overflow-hidden"><div className="divide-y divide-slate-100">{users.map((user) => <div key={user.id} onClick={() => navigate(`/admin/users/${user.id}`)} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer hover:bg-slate-50 transition-colors"><div className="flex items-center gap-3 min-w-0"><div className="min-w-0"><p className="font-semibold text-slate-900">{user.fullName}</p><p className="text-sm text-slate-500">{user.email}</p><p className="text-xs text-slate-400 mt-1">{user._count?.testAttempts || 0} lượt thi{typeof user.targetScore === 'number' ? ` • Mục tiêu ${user.targetScore}` : ''}</p></div><ChevronRight className="w-4 h-4 text-slate-300 shrink-0" /></div><div className="flex items-center gap-3"><span className={`badge ${user.isActive ? 'bg-success-50 text-success-700' : 'bg-danger-50 text-danger-700'}`}>{user.isActive ? 'Đang hoạt động' : 'Đã khóa'}</span><button onClick={(e) => toggleStatus(e, user)} disabled={pendingId === user.id} className="flex items-center gap-2 border border-slate-200 px-3 py-2 rounded-input text-sm hover:border-primary-300 bg-white disabled:opacity-50">{user.isActive ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}{user.isActive ? 'Khóa' : 'Mở khóa'}</button></div></div>)}</div>{users.length === 0 && !error && <p className="p-10 text-center text-slate-500">Chưa có học viên.</p>}</div>{totalPages > 1 && <nav aria-label="Phân trang học viên" className="flex items-center justify-center gap-3"><button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1} className="btn-secondary px-3 py-2" aria-label="Trang trước"><ChevronLeft className="w-4 h-4" /></button><span className="text-sm text-slate-600">Trang <strong>{page}</strong>/{totalPages} ({total} học viên)</span><button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages} className="btn-secondary px-3 py-2" aria-label="Trang sau"><ChevronRight className="w-4 h-4" /></button></nav>}</div>;
}
