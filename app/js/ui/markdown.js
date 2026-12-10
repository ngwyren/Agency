/* Safe Markdown to DOM for the team's reports (never innerHTML). */
import { h } from '../lib/dom.js';

function inline(el, text) {
  const re =
    /(\[CẦN XÁC MINH[^\]\n]*\])|\*\*([^*\n]+)\*\*|`([^`\n]+)`|\[([^\]\n]+)\]\((https:\/\/[^\s)]+)\)|\*([^*\s][^*\n]*)\*/g;
  let i = 0,
    m;
  while ((m = re.exec(text))) {
    if (m.index > i) el.append(text.slice(i, m.index));
    if (m[1]) el.append(h('mark', { class: 'vx', text: m[1] }));
    else if (m[2] != null) el.append(h('strong', { text: m[2] }));
    else if (m[3] != null) el.append(h('code', { text: m[3] }));
    else if (m[4] != null) el.append(h('a', { href: m[5], target: '_blank', rel: 'noopener noreferrer', text: m[4] }));
    else el.append(h('em', { text: m[6] }));
    i = re.lastIndex;
  }
  if (i < text.length) el.append(text.slice(i));
}
function md(src) {
  const out = h('div', { class: 'md' }),
    L = String(src || '')
      .replace(/\r/g, '')
      .split('\n');
  const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/,
    HEAD = /^(#{1,6})\s+(.*)$/,
    FENCE = /^\s*```/,
    QUOTE = /^\s*>\s?/;
  const sep = l => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(l || '');
  const cells = l =>
    l
      .trim()
      .replace(/^\||\|$/g, '')
      .split('|')
      .map(c => c.trim());
  const table = i => L[i].includes('|') && sep(L[i + 1]);
  const lines = (el, buf) =>
    buf.forEach((t, k) => {
      if (k) el.append(h('br'));
      inline(el, t.trim());
    });
  let i = 0,
    m;
  while (i < L.length) {
    const l = L[i];
    if (!l.trim()) {
      i++;
      continue;
    }
    if (FENCE.test(l)) {
      const buf = [];
      i++;
      while (i < L.length && !FENCE.test(L[i])) buf.push(L[i++]);
      i++;
      out.append(h('pre', null, h('code', { text: buf.join('\n') })));
      continue;
    }
    if ((m = HEAD.exec(l))) {
      const e = h('h' + Math.min(6, m[1].length + 2));
      inline(e, m[2].replace(/\s+#+\s*$/, ''));
      out.append(e);
      i++;
      continue;
    }
    if (/^\s*([-*_])\s*(\1\s*){2,}$/.test(l)) {
      out.append(h('hr'));
      i++;
      continue;
    }
    if (table(i)) {
      const head = h('tr');
      cells(l).forEach(c => {
        const th = h('th');
        inline(th, c);
        head.append(th);
      });
      const body = h('tbody');
      i += 2;
      while (i < L.length && L[i].trim() && L[i].includes('|')) {
        const r = h('tr');
        cells(L[i]).forEach(c => {
          const td = h('td');
          inline(td, c);
          r.append(td);
        });
        body.append(r);
        i++;
      }
      out.append(h('div', { class: 'tbl' }, h('table', null, h('thead', null, head), body)));
      continue;
    }
    if (QUOTE.test(l)) {
      const buf = [];
      while (i < L.length && QUOTE.test(L[i])) buf.push(L[i++].replace(QUOTE, ''));
      const q = h('blockquote');
      lines(q, buf);
      out.append(q);
      continue;
    }
    if ((m = LIST.exec(l))) {
      const list = h(/\d/.test(m[2]) ? 'ol' : 'ul');
      while (i < L.length && (m = LIST.exec(L[i]))) {
        const li = h('li', { class: m[1].length >= 2 ? 'sub' : null });
        inline(li, m[3]);
        i++;
        while (i < L.length && /^\s{2,}\S/.test(L[i]) && !LIST.test(L[i])) {
          li.append(h('br'));
          inline(li, L[i].trim());
          i++;
        }
        list.append(li);
      }
      out.append(list);
      continue;
    }
    const buf = [L[i++]];
    while (
      i < L.length &&
      L[i].trim() &&
      !FENCE.test(L[i]) &&
      !HEAD.test(L[i]) &&
      !QUOTE.test(L[i]) &&
      !LIST.test(L[i]) &&
      !table(i)
    )
      buf.push(L[i++]);
    const p = h('p');
    lines(p, buf);
    out.append(p);
  }
  return out;
}

export { md };
