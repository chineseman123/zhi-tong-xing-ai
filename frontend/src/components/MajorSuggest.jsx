import { useEffect, useState } from 'react';
import { api } from '../api';

export default function MajorSuggest({ value, onChange, placeholder = '输入后选择专业类，如：电子信息' }) {
  const [q, setQ] = useState(value || '');
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!q.trim()) return undefined;
    const t = setTimeout(async () => {
      try {
        const data = await api(`/api/catalog/majors?q=${encodeURIComponent(q)}`);
        setItems(data.items || []);
        setOpen(true);
      } catch {
        setItems([]);
      }
    }, 200);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <div style={{ position: 'relative' }}>
      <input
        value={q}
        placeholder={placeholder}
        autoComplete="off"
        onChange={(e) => {
          setQ(e.target.value);
          if (!e.target.value.trim()) {
            setItems([]);
            setOpen(false);
          }
          onChange(e.target.value);
        }}
        onFocus={() => items.length && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 180)}
      />
      {open && items.length > 0 && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: '100%',
            zIndex: 8,
            background: '#fff',
            border: '1px solid var(--line)',
            borderRadius: 12,
            maxHeight: 220,
            overflow: 'auto',
          }}
        >
          {items.map((m) => (
            <button
              key={`${m.l1}-${m.l2}`}
              type="button"
              style={{
                display: 'block',
                width: '100%',
                textAlign: 'left',
                border: 'none',
                background: 'transparent',
                padding: '8px 12px',
              }}
              onMouseDown={(e) => {
                e.preventDefault();
                onChange(m.l2);
                setQ(m.l2);
                setOpen(false);
              }}
            >
              {m.l1} / {m.l2}
            </button>
          ))}
        </div>
      )}
      <p className="muted" style={{ margin: '6px 0 0', fontSize: '0.8rem' }}>
        目录为教育部本科「专业类」（二级），不是具体专业名。也可先手打，如「电子信息工程」。
      </p>
    </div>
  );
}
