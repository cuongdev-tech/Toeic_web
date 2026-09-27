import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatVnShort } from '../../lib/vn-date';

interface AdminActivityChartProps {
  data: { date: string; count: number }[];
}

/** Biểu đồ cột lượt làm bài 7 ngày — tách riêng để lazy-load Recharts. */
export default function AdminActivityChart({ data }: AdminActivityChartProps) {
  const filled = [...(data || [])].sort((a, b) => a.date.localeCompare(b.date));
  if (!filled.length) return <p className="text-sm text-slate-500 py-8 text-center">Chưa có lượt nộp nào trong 7 ngày qua.</p>;
  return (
    <div className="h-80 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={filled}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
          <XAxis dataKey="date" axisLine={false} tickLine={false} tickFormatter={(v) => formatVnShort(String(v)) || String(v)} />
          <YAxis allowDecimals={false} axisLine={false} tickLine={false} />
          <Tooltip cursor={{ fill: '#f8fafc' }} />
          <Bar dataKey="count" fill="var(--color-primary-600)" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
