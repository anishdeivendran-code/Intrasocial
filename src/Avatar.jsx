const palette = ['#d7eff2', '#f4e3d6', '#dce8df', '#e8e1f3', '#f0e8cf']

export default function Avatar({ name = '', src, size = 'md', online = false }) {
  const initial = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '?'
  const color = palette[(name.charCodeAt(0) || 0) % palette.length]

  return (
    <span className={`avatar avatar-${size}`} style={{ backgroundColor: color }}>
      {src ? <img src={src} alt="" /> : <span aria-hidden="true">{initial}</span>}
      {online && <i className="online-dot" aria-label="Online" />}
    </span>
  )
}
