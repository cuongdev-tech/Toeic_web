import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatVnDate, formatVnShort } from '../../lib/vn-date';

interface ScoreHistoryChartProps {
  data: { date: string; score: number }[];
  maxScore?: number;
}

/** Biểu đồ đường lịch sử điểm — tách riêng để lazy-load Recharts. */
export default function ScoreHistoryChart({ data, maxScore }: ScoreHistoryChartProps) {
  // BE có thể trả ngược/thiếu sort: sort theo ngày để đường không zigzag.
  const sorted = [...(data || [])].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
  );
  const max = sorted.reduce((m, d) => Math.max(m, Number(d.score) || 0), 0);
  // Đề CUSTOM thang nhỏ (vd 10): domain động để đường không bẹt đáy.
  const domain: [number, number] = [0, maxScore ?? (max > 0 && max <= 100 ? Math.max(100, Math.ceil(max * 1.2)) : 990)];
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={sorted}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={(value) => formatVnShort(value)}
          />
          <YAxis domain={domain} />
          <Tooltip labelFormatter={(value) => formatVnDate(String(value))} />
          <Line type="monotone" dataKey="score" stroke="var(--color-primary-600)" strokeWidth={3} dot={{ r: 4 }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
