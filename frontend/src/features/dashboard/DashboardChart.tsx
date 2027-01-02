import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts'
import type { Dashboard } from '@/api/types'
import { tzs } from '@/lib/utils'

export default function DashboardChart({ series }: { series: Dashboard['series'] }) {
  return (
    <ResponsiveContainer>
      <BarChart data={series}>
        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
        <Tooltip formatter={(value: number) => tzs(value)} />
        <Bar dataKey="value" fill="var(--ac)" radius={[3, 3, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  )
}
