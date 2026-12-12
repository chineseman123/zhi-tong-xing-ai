import { useState } from 'react';
import { CARD_TYPES, CARD_TYPE_LABEL, cardMeta } from '../../utils/resume';

function toDraft(card) {
  return {
    type: card.type,
    title: card.title,
    organization: card.organization || '',
    role: card.role || '',
    time: card.time || '',
    content: (card.content || []).join('\n'),
  };
}

export default function ExperienceCardItem({ card, highlighted, busy, isFirst, isLast, onSave, onDelete, onMove }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => toDraft(card));

  function startEdit() {
    setDraft(toDraft(card));
    setEditing(true);
  }

  async function save() {
    const ok = await onSave({
      ...draft,
      content: draft.content.split('\n').map((s) => s.trim()).filter(Boolean),
    });
    if (ok) setEditing(false);
  }

  if (editing) {
    return (
      <article className="exp-card editing">
        <div className="form-row">
          <div className="field">
            <label>类型</label>
            <select value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value })}>
              {CARD_TYPES.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>时间</label>
            <input value={draft.time} placeholder="2025.03-2025.06" onChange={(e) => setDraft({ ...draft, time: e.target.value })} />
          </div>
        </div>
        <div className="field">
          <label>经历名称</label>
          <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
        </div>
        <div className="form-row">
          <div className="field">
            <label>公司 / 组织 / 课程</label>
            <input value={draft.organization} onChange={(e) => setDraft({ ...draft, organization: e.target.value })} />
          </div>
          <div className="field">
            <label>身份 / 职位</label>
            <input value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })} />
          </div>
        </div>
        <div className="field">
          <label>要点（一行一条）</label>
          <textarea rows={6} value={draft.content} onChange={(e) => setDraft({ ...draft, content: e.target.value })} />
        </div>
        <div className="actions compact">
          <button className="btn" type="button" disabled={busy} onClick={save}>保存</button>
          <button className="btn ghost" type="button" disabled={busy} onClick={() => setEditing(false)}>取消</button>
        </div>
      </article>
    );
  }

  return (
    <article className={`exp-card ${highlighted ? 'highlighted' : ''}`}>
      <header>
        <div>
          <span className="exp-type">{CARD_TYPE_LABEL[card.type] || '经历'}</span>
          <h4>{card.title}</h4>
          <div className="exp-meta">
            {[cardMeta(card), card.time].filter(Boolean).join(' ｜ ') || '可以点「编辑」补充组织、身份和时间'}
          </div>
        </div>
        <div className="exp-actions">
          <button type="button" className="icon-btn" title="上移" disabled={busy || isFirst} onClick={() => onMove(-1)}>↑</button>
          <button type="button" className="icon-btn" title="下移" disabled={busy || isLast} onClick={() => onMove(1)}>↓</button>
          <button type="button" className="icon-btn" title="编辑" disabled={busy} onClick={startEdit}>编辑</button>
          <button type="button" className="icon-btn danger" title="删除" disabled={busy} onClick={onDelete}>删除</button>
        </div>
      </header>
      <ul>
        {(card.content || []).map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    </article>
  );
}
