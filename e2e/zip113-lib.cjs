/* Zip 113 (🎾113.cleanup): shared checks for e2e/zip113.cjs.
 *   splitWords(page, root?)  every word drawn across two lines (a word broken mid-word), with the element it sits in.
 *   tapBox(page, sel)        the on-screen tap area of an element, its ::before area included (the larger of the two).
 */
async function splitWords(page, rootSel = 'body') {
  return page.evaluate((sel) => {
    const out = [];
    const roots = [...document.querySelectorAll(sel)];
    for (const root of roots) {
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walk.nextNode())) {
        const el = node.parentElement;
        if (!el || el.closest('[aria-hidden="true"], .sr-only, script, style, svg, dialog:not([open])')) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none') continue;
        const text = node.textContent || '';
        const re = /[A-Za-z0-9’'&]+/g;
        let m;
        while ((m = re.exec(text))) {
          if (m[0].length < 2) continue;
          const tops = new Set();
          let visible = false;
          for (let i = m.index; i < m.index + m[0].length; i++) {
            const r = document.createRange();
            r.setStart(node, i);
            r.setEnd(node, i + 1);
            const rect = r.getBoundingClientRect();
            if (rect.width === 0 && rect.height === 0) continue;
            visible = true;
            tops.add(Math.round(rect.top / 4));
          }
          if (visible && tops.size > 1) {
            const tops2 = [...tops].sort((a, b) => a - b);
            if (tops2[tops2.length - 1] - tops2[0] >= 2) out.push({ word: m[0], cls: (el.className && el.className.baseVal === undefined ? el.className : '') || el.tagName, text: text.trim().slice(0, 60) });
          }
        }
      }
    }
    return out;
  }, rootSel);
}

async function tapBox(page, sel) {
  return page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const b = getComputedStyle(el, '::before');
    let w = r.width;
    let h = r.height;
    if (b.content && b.content !== 'none' && b.position === 'absolute') {
      const px = (v) => (v === 'auto' ? 0 : parseFloat(v) || 0);
      w = Math.max(w, r.width - px(b.left) - px(b.right));
      h = Math.max(h, r.height - px(b.top) - px(b.bottom));
    }
    return { w: Math.round(w * 10) / 10, h: Math.round(h * 10) / 10, faceW: Math.round(r.width), faceH: Math.round(r.height) };
  }, sel);
}

module.exports = { splitWords, tapBox };
