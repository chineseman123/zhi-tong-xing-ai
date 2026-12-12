import React from 'react';

/** 去掉/转换行内标记：**加粗** 变粗体、单个 * 直接去掉；《来源》P页 变上标脚注 */
function inlineNodes(text, refs, keyPrefix) {
  const out = [];
  const citeRe = /[（(]?《([^》]+)》\s*[Pp]?\s*(\d+)?[）)]?/g;
  let last = 0;
  let k = 0;
  let m;
  while ((m = citeRe.exec(text))) {
    if (m.index > last) out.push(...boldNodes(text.slice(last, m.index), `${keyPrefix}-${k}`));
    k += 1;
    const idx = (refs || []).findIndex(
      (r) => r.source && (m[1].includes(r.source) || r.source.includes(m[1])),
    );
    if (idx >= 0) {
      out.push(
        <sup key={`${keyPrefix}-c${k}`} className="footnote-ref">
          [{idx + 1}]
        </sup>,
      );
    } else {
      out.push(<React.Fragment key={`${keyPrefix}-r${k}`}>{m[0]}</React.Fragment>);
    }
    last = citeRe.lastIndex;
  }
  if (last < text.length) out.push(...boldNodes(text.slice(last), `${keyPrefix}-${k}`));
  return out;
}

function boldNodes(chunk, keyPrefix) {
  return chunk
    .split(/(\*\*[^*]+\*\*)/g)
    .filter((x) => x !== '')
    .map((p, i) => {
      if (p.startsWith('**') && p.endsWith('**') && p.length > 4) {
        return <strong key={`${keyPrefix}-b${i}`}>{p.slice(2, -2)}</strong>;
      }
      return <React.Fragment key={`${keyPrefix}-t${i}`}>{p.replace(/\*/g, '')}</React.Fragment>;
    });
}

/** 把模型返回的 markdown-ish 文本渲染成带小标题、分条、加粗的干净结构 */
export default function RichText({ text = '', refs = [] }) {
  const lines = String(text).split(/\r?\n/);
  const blocks = [];
  let list = null;
  const flushList = () => {
    if (list) {
      blocks.push(<ul key={`ul-${blocks.length}`}>{list}</ul>);
      list = null;
    }
  };

  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) {
      flushList();
      return;
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      flushList();
      const lvl = Math.min(heading[1].length, 4);
      blocks.push(
        <div key={i} className={`rich-h rich-h${lvl}`}>
          {inlineNodes(heading[2], refs, `h${i}`)}
        </div>,
      );
      return;
    }
    const bullet = line.match(/^[-*•]\s+(.*)$/) || line.match(/^\d+[.、)]\s*(.*)$/);
    if (bullet) {
      if (!list) list = [];
      list.push(<li key={i}>{inlineNodes(bullet[1], refs, `l${i}`)}</li>);
      return;
    }
    flushList();
    blocks.push(<p key={i}>{inlineNodes(line, refs, `p${i}`)}</p>);
  });
  flushList();
  return <div className="rich-text">{blocks}</div>;
}
