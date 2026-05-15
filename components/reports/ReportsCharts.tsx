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
import { taskChartData, xpChartData } from "@/lib/mock-data";

// Tamamlanan görev grafiği: haftalık görev adetlerini bar chart olarak gösterir.
export function CompletedTasksChart() {
  return (
    <div className="h-[220px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={taskChartData} margin={{ top: 14, right: 18, left: -12, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#E7E0F4" strokeDasharray="4 4" />
          <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fill: "#52607F", fontWeight: 500 }} />
          <YAxis axisLine={false} tickLine={false} tick={{ fill: "#52607F", fontWeight: 500 }} />
          <Tooltip
            cursor={{ fill: "rgba(109,74,255,0.06)" }}
            contentStyle={{
              border: "1px solid #E9E3F5",
              borderRadius: 16,
              boxShadow: "0 18px 48px rgba(65, 40, 130, 0.08)",
            }}
          />
          <Bar
            dataKey="value"
            radius={[10, 10, 0, 0]}
            fill="#7C55FF"
            barSize={40}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// XP grafiği: haftalık XP kazanımını yumuşak alan grafiğiyle gösterir.
export function XpAreaChart() {
  return (
    <div className="h-[220px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={xpChartData} margin={{ top: 14, right: 18, left: -12, bottom: 0 }}>
          <defs>
            <linearGradient id="xpGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#7C55FF" stopOpacity={0.28} />
              <stop offset="100%" stopColor="#7C55FF" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="#E7E0F4" strokeDasharray="4 4" />
          <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fill: "#52607F", fontWeight: 500 }} />
          <YAxis axisLine={false} tickLine={false} tick={{ fill: "#52607F", fontWeight: 500 }} />
          <Tooltip
            cursor={{ stroke: "#7C55FF", strokeWidth: 1 }}
            contentStyle={{
              border: "1px solid #E9E3F5",
              borderRadius: 16,
              boxShadow: "0 18px 48px rgba(65, 40, 130, 0.08)",
            }}
          />
          <Area
            type="monotone"
            dataKey="value"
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
