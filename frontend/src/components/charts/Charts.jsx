import {
  Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Pie, PieChart, ResponsiveContainer, Scatter,
  ScatterChart, Tooltip, XAxis, YAxis, Area, AreaChart,
} from 'recharts'

const TOOLTIP_STYLE = {
  contentStyle: { background: '#152238', border: '1px solid #2b3341', borderRadius: 8, color: '#e2e8f0', fontSize: 12 },
  labelStyle: { color: '#e2e8f0' },
  itemStyle: { color: '#e2e8f0' },
}

const AXIS = { stroke: '#566175', fontSize: 11, tickLine: false, axisLine: false }
const COORD = (value) => Number(value).toFixed(3)

export function DonutChart({ data, colors, nameKey = 'name', valueKey = 'value', height = 260 }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <PieChart>
        <Pie data={data} dataKey={valueKey} nameKey={nameKey} innerRadius="55%" outerRadius="85%" paddingAngle={2} stroke="#0f1b2d">
          {data.map((entry, index) => (
            <Cell key={entry[nameKey]} fill={colors?.[entry[nameKey]] || colors?.[index] || '#3b82f6'} />
          ))}
        </Pie>
        <Tooltip {...TOOLTIP_STYLE} />
        <Legend wrapperStyle={{ fontSize: 12, color: '#cbd5e1' }} />
      </PieChart>
    </ResponsiveContainer>
  )
}

/** Horizontal bar chart: category names on the left, values along the bottom. */
export function HBarChart({ data, nameKey = 'name', valueKey = 'value', color = '#3b82f6', height = 260, colors }) {
  const chartHeight = Math.max(height, data.length * 34 + 50)
  const shorten = (value) => {
    const words = String(value ?? '').split(/\s+/)
    let text = ''
    words.forEach((word) => {
      if (text && `${text} ${word}`.length > 24) return
      text = text ? `${text} ${word}` : word
    })
    return text.length < String(value ?? '').length ? `${text}…` : text
  }
  return (
    <ResponsiveContainer width="100%" height={chartHeight}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 32, left: 4, bottom: 4 }}>
        <CartesianGrid stroke="#1c2b45" strokeDasharray="3 3" horizontal={false} />
        <XAxis type="number" tick={AXIS} allowDecimals={false} />
        <YAxis type="category" dataKey={nameKey} tick={AXIS} width={160} tickFormatter={shorten} />
        <Tooltip {...TOOLTIP_STYLE} cursor={{ fill: 'rgba(59,130,246,0.08)' }} />
        <Bar dataKey={valueKey} fill={color} radius={[0, 4, 4, 0]} maxBarSize={22}>
          {colors && data.map((entry, index) => <Cell key={entry[nameKey]} fill={colors?.[entry[nameKey]] || colors[index] || color} />)}
          <LabelList dataKey={valueKey} position="right" fill="#cbd5e1" fontSize={11} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}

export function MapScatter({ locations, height = 320 }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ScatterChart margin={{ top: 12, right: 16, bottom: 12, left: 12 }}>
        <CartesianGrid stroke="#1c2b45" strokeDasharray="3 3" />
        <XAxis dataKey="lng" type="number" name="lng" tick={AXIS} tickFormatter={COORD} domain={['dataMin - 0.01', 'dataMax + 0.01']} />
        <YAxis dataKey="lat" type="number" name="lat" tick={AXIS} tickFormatter={COORD} domain={['dataMin - 0.01', 'dataMax + 0.01']} width={64} />
        <Tooltip {...TOOLTIP_STYLE} cursor={{ strokeDasharray: '3 3' }} formatter={(value, name, payload) => [payload.payload.name, 'location']} />
        <Scatter data={locations} fill="#22c55e" isAnimationActive={false}>
          {locations.map((entry) => (
            <Cell key={entry.id} fill={entry.color || '#22c55e'} />
          ))}
        </Scatter>
      </ScatterChart>
    </ResponsiveContainer>
  )
}

export function TimelineChart({ data, height = 240 }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 16, left: -16, bottom: 0 }}>
        <defs>
          <linearGradient id="timeline" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3b82f6" stopOpacity={0.6} />
            <stop offset="100%" stopColor="#3b82f6" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="#1c2b45" strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="month" tick={AXIS} />
        <YAxis tick={AXIS} allowDecimals={false} />
        <Tooltip {...TOOLTIP_STYLE} />
        <Area type="monotone" dataKey="incidents" stroke="#60a5fa" strokeWidth={2} fill="url(#timeline)" />
      </AreaChart>
    </ResponsiveContainer>
  )
}
