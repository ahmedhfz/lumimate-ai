"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type ChartPoint = {
  day: string;
  value: number;
};

export function CompletedTasksChart({ data }: { data: ChartPoint[] }) {
  return (
    <div className="h-[190px] w-full sm:h-[220px]">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 14, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#E7E0F4" strokeDasharray="4 4" />
          <XAxis dataKey="day" axisLine={false} tickLine={false} interval={0} tick={{ fill: "#52607F", fontWeight: 500, fontSize: 12 }} />
          <YAxis axisLine={false} tickLine={false} width={40} tick={{ fill: "#52607F", fontWeight: 500, fontSize: 12 }} allowDecimals={false} />
          <Tooltip
            cursor={{ fill: "rgba(109,74,255,0.06)" }}
            contentStyle={{
              border: "1px solid #E9E3F5",
              borderRadius: 16,
              boxShadow: "0 18px 48px rgba(65, 40, 130, 0.08)",
            }}
            itemStyle={{ fontSize: 12 }}
            labelStyle={{ fontSize: 12 }}
          />
          <Bar dataKey="value" name="Görev" radius={[10, 10, 0, 0]} fill="#7C55FF" barSize={40} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function XpAreaChart({ data }: { data: ChartPoint[] }) {
  return (
    <div className="h-[190px] w-full sm:h-[220px]">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 14, right: 12, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="xpGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#7C55FF" stopOpacity={0.28} />
              <stop offset="100%" stopColor="#7C55FF" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="#E7E0F4" strokeDasharray="4 4" />
          <XAxis dataKey="day" axisLine={false} tickLine={false} interval={0} padding={{ left: 12, right: 12 }} tick={{ fill: "#52607F", fontWeight: 500, fontSize: 12 }} />
          <YAxis axisLine={false} tickLine={false} width={40} tick={{ fill: "#52607F", fontWeight: 500, fontSize: 12 }} allowDecimals={false} />
          <Tooltip
            cursor={{ stroke: "#7C55FF", strokeWidth: 1 }}
            contentStyle={{
              border: "1px solid #E9E3F5",
              borderRadius: 16,
              boxShadow: "0 18px 48px rgba(65, 40, 130, 0.08)",
            }}
            itemStyle={{ fontSize: 12 }}
            labelStyle={{ fontSize: 12 }}
          />
          <Area
            type="monotone"
            dataKey="value"
            name="XP"
            stroke="#6D4AFF"
            strokeWidth={3}
            fill="url(#xpGradient)"
            dot={{ fill: "#6D4AFF", stroke: "#fff", strokeWidth: 3, r: 6 }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
