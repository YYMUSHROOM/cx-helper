/**
 * 超星学习通自动刷课 v6 — 控制台粘贴版（F12 → Console → 粘贴全部 → 回车）
 * 也支持书签加载
 *
 * v6 加固点：
 *  1. 递归扫描任意层级的 iframe（v5 只能扫一层，超星视频常嵌两层）
 *  2. 增加每秒兜底轮询：即使播放器不触发 ended 事件也能检测到"播完"
 *  3. 支持页面出现"100%"完成标识时触发跳转
 *  4. 大幅扩充"下一节"按钮 / 播放按钮的选择器
 *  5. 启动后立即显示明显浮窗，方便确认脚本是否生效
 */
(function () {
  'use strict';
  if (window._cxAutoplayLoaded) { console.log('[刷课] 已在运行中'); return; }
  window._cxAutoplayLoaded = true;

  const CFG = { rate: 2, nextDelay: 3500, scrollDelay: 800 };
  const log = (...a) => console.log('%c[刷课]', 'color:#7c3aed;font-weight:bold', ...a);

  function toast(t, c) {
    c = c || '#7c3aed';
    const o = document.getElementById('_cx_toast'); if (o) o.remove();
    const e = document.createElement('div'); e.id = '_cx_toast'; e.textContent = t;
    Object.assign(e.style, { position: 'fixed', bottom: '24px', right: '24px', background: c, color: '#fff', padding: '10px 18px', borderRadius: '8px', fontSize: '14px', zIndex: '999999', boxShadow: '0 4px 12px rgba(0,0,0,.3)', transition: 'opacity .4s' });
    document.body.appendChild(e);
    setTimeout(() => { e.style.opacity = '0'; setTimeout(() => e.remove(), 500); }, 3500);
  }

  function updateStatus(m) {
    const e = document.getElementById('_cx_status'); if (e) e.textContent = '状态：' + m;
  }

  function setRate(v) { try { if (v && Math.abs(v.playbackRate - CFG.rate) > 0.01) v.playbackRate = CFG.rate; } catch (e) {} }

  /* ---- 递归收集所有文档（含多层 iframe） ---- */
  function getDocs() {
    const out = [], seen = new Set();
    const add = (d) => { if (d && !seen.has(d)) { seen.add(d); out.push(d); } };
    try { add(window.top.document); } catch (e) {}
    add(document);
    // out 长度会动态增长，因此 for 循环天然支持任意层级
    for (let i = 0; i < out.length; i++) {
      try { out[i].querySelectorAll('iframe').forEach(f => { try { add(f.contentDocument); } catch (e) {} }); } catch (e) {}
    }
    return out;
  }

  const NEXT_SELS = [
    '.nextBtn', '#nextBtn', 'a.nextBtn', 'button.nextBtn',
    '[class*="nextBtn"]', '.next-btn', '[class*="next-btn"]',
    '.chapter-next', '.task-next', '.btn-next-chapter',
    '#prevNextFocusNext', '.prev_next.next', '.nextChapter', '[class*="nextChapter"]',
    '.ans-job-icon.notdid', '.job-unfinish'
  ];

  function findNextBtn(doc) {
    for (const s of NEXT_SELS) { try { const e = doc.querySelector(s); if (e && e.offsetParent !== null) return e; } catch (e) {} }
    const kws = ['下一节', '下一课', '下一讲', '下一章', '下一个', '继续学习', '下一任务'];
    let nodes;
    try { nodes = doc.querySelectorAll('a, button, span, div[onclick], li[onclick], li, div'); } catch (e) { return null; }
    for (const el of nodes) {
      let t = ''; try { t = el.textContent.trim(); } catch (e) { continue; }
      if (!t || t.length > 12) continue;
      if (kws.includes(t) || kws.some(k => t.includes(k))) return el;
    }
    return null;
  }

  function clickPlay() {
    return new Promise(r => {
      log('等待3s后点击播放按钮…'); updateStatus('等待新视频加载…');
      const PLAY_SELS = [
        '.vjs-big-play-button', '.prism-big-play-btn', '.xgplayer-start', '.xgplayer-play',
        '.play-btn', '.play-button', '[class*="big-play"]', '[class*="bigPlay"]',
        '[class*="play-icon"]', '[class*="playIcon"]', '.dplayer-play-icon',
        '.jw-display-icon-container', '.video-play', '.btn-play', '[class*="player"] [class*="play"]'
      ];
      const tryOnce = () => {
        const docs = getDocs();
        for (const d of docs) {
          for (const s of PLAY_SELS) { try { const e = d.querySelector(s); if (e && e.offsetParent !== null) { e.click(); return true; } } catch (e) {} }
          try { for (const v of d.querySelectorAll('video')) { if (v.paused && v.readyState >= 2) { v.play().catch(() => {}); return true; } } } catch (e) {}
        }
        return false;
      };
      setTimeout(() => {
        if (tryOnce()) { toast('▶️ 已点击播放'); updateStatus('正在播放下一节 ▶️'); r(true); return; }
        let n = 0;
        const poll = setInterval(() => {
          n++;
          if (tryOnce() || n >= 4) {
            clearInterval(poll);
            if (n < 4) { toast('▶️ 已点击播放'); updateStatus('正在播放下一节 ▶️'); r(true); }
            else { toast('⚠️ 请手动点击播放', '#d97706'); updateStatus('⚠️ 请手动点击播放'); r(false); }
          }
        }, 2000);
      }, 3000);
    });
  }

  function scrollClick(btn) {
    return new Promise(r => {
      log('找到按钮，滚动点击:', (btn.textContent || '').trim() || btn.className);
      try { btn.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
      setTimeout(async () => {
        try { btn.click(); } catch (e) {}
        toast('✅ 已点击下一节'); updateStatus('已跳转，等待加载…');
        await clickPlay();
        _ns = false;
        r(true);
      }, CFG.scrollDelay);
    });
  }

  let _ns = false;
  function waitAndNext(v) {
    if (_ns) return; _ns = true;
    toast(`🎬 播放完成，${CFG.nextDelay / 1000}s 后跳下一节`);
    updateStatus('视频完成，等待跳转…');
    setTimeout(async () => {
      const docs = getDocs();
      for (const d of docs) { const b = findNextBtn(d); if (b) { await scrollClick(b); return; } }
      let n = 0; const poll = setInterval(async () => {
        n++;
        for (const d of docs) { const b = findNextBtn(d); if (b) { clearInterval(poll); await scrollClick(b); return; } }
        if (n >= 15) { clearInterval(poll); toast('⚠️ 未找到下一节按钮', '#d97706'); updateStatus('⚠️ 未找到按钮'); _ns = false; }
      }, 1000);
    }, CFG.nextDelay);
  }

  function bind(v) {
    if (v._cxBound) return; v._cxBound = true;
    log('绑定视频'); setRate(v);
    v.addEventListener('play', () => setRate(v));
    v.addEventListener('playing', () => setRate(v));
    v.addEventListener('ratechange', () => { if (Math.abs(v.playbackRate - CFG.rate) > 0.01) setTimeout(() => setRate(v), 200); });
    v.addEventListener('ended', () => waitAndNext(v));
    v.addEventListener('timeupdate', () => { if (!v.duration || v.paused) return; if (v.duration - v.currentTime < 1.5 && !_ns) waitAndNext(v); });
  }

  function scan() { getDocs().forEach(d => { try { d.querySelectorAll('video').forEach(bind); } catch (e) {} }); }

  /* ---- 兜底：即使播放器不触发 ended，也能发现"播完" ---- */
  function checkComplete() {
    if (_ns) return;
    for (const d of getDocs()) {
      let vs; try { vs = d.querySelectorAll('video'); } catch (e) { continue; }
      for (const v of vs) {
        if (!v.duration || v.paused) continue;
        if (v.ended || (v.duration - v.currentTime) < 1.5) { waitAndNext(v); return; }
      }
    }
    // 页面出现 100% 完成标识也触发
    for (const d of getDocs()) {
      try {
        const marks = d.querySelectorAll('[class*="percent"],[class*="progress-text"],[class*="finish"],[class*="complete"]');
        for (const m of marks) {
          const t = (m.textContent || '').trim();
          if (/^100\s*%?$/.test(t)) { waitAndNext(null); return; }
        }
      } catch (e) {}
    }
  }

  let popupTimer;
  function handlePopups() {
    const k = ['我在看', '继续观看', '我还在', '确认', '确定', '继续', '点击继续'];
    getDocs().forEach(d => {
      try { d.querySelectorAll('.layui-layer,.layui-m-layer,.modal,[class*="dialog"],[class*="popup"],[id*="modal"],[id*="dialog"]').forEach(r => { if (!r.offsetParent) return; r.querySelectorAll('a,button,span').forEach(e => { if (k.some(kw => (e.textContent || '').trim().includes(kw))) { e.click(); toast('🛡️ 处理弹窗'); } }); }); } catch (e) {}
    });
  }

  function createPanel() {
    if (document.getElementById('_cx_panel')) return;
    const p = document.createElement('div'); p.id = '_cx_panel';
    Object.assign(p.style, { position: 'fixed', top: '72px', right: '10px', background: '#1e1b4b', color: '#e0e7ff', padding: '12px 16px', borderRadius: '12px', fontSize: '13px', zIndex: '999998', minWidth: '160px', boxShadow: '0 6px 24px rgba(0,0,0,.45)', userSelect: 'none', cursor: 'move', border: '2px solid #7c3aed' });
    p.innerHTML = '<div style="font-weight:700;font-size:15px;margin-bottom:10px;">🎓 刷课 v6 <span style="color:#4ade80;">●</span></div>' +
      '<div style="margin-bottom:8px;">倍速：<select id="_cx_rate" style="background:#312e81;color:#fff;border:none;padding:2px 6px;border-radius:4px;"><option value="1">1x</option><option value="1.5">1.5x</option><option value="2" selected>2x</option></select></div>' +
      '<div style="margin-bottom:6px;"><label style="cursor:pointer;"><input type="checkbox" id="_cx_auto_popup" checked> 自动弹窗</label></div>' +
      '<div style="margin-bottom:6px;"><button id="_cx_force" style="background:#312e81;color:#e0e7ff;border:1px solid #4f46e5;padding:3px 8px;border-radius:4px;cursor:pointer;font-size:12px;width:100%;">🔘 手动下一节</button></div>' +
      '<hr style="border-color:#3730a3;margin:8px 0;"><div id="_cx_status" style="font-size:12px;color:#a5b4fc;">状态：运行中 ✅</div>';
    document.body.appendChild(p);

    document.getElementById('_cx_rate').addEventListener('change', e => { CFG.rate = parseFloat(e.target.value); getDocs().forEach(d => { try { d.querySelectorAll('video').forEach(setRate); } catch (err) {} }); toast('倍速 ' + CFG.rate + 'x'); });
    document.getElementById('_cx_force').addEventListener('click', () => {
      _ns = false;
      for (const d of getDocs()) { const b = findNextBtn(d); if (b) { scrollClick(b); return; } }
      toast('⚠️ 没找到按钮', '#d97706');
    });

    let drag = false, ox = 0, oy = 0;
    p.addEventListener('mousedown', e => { if (['SELECT', 'INPUT', 'BUTTON'].includes(e.target.tagName)) return; drag = true; ox = e.clientX - p.offsetLeft; oy = e.clientY - p.offsetTop; });
    document.addEventListener('mousemove', e => { if (!drag) return; p.style.left = (e.clientX - ox) + 'px'; p.style.top = (e.clientY - oy) + 'px'; p.style.right = 'auto'; });
    document.addEventListener('mouseup', () => drag = false);
  }

  function main() {
    if (!document.body) { setTimeout(main, 200); return; }
    log('v6 启动:', location.href);
    createPanel();
    scan();
    try { new MutationObserver(() => scan()).observe(document.body, { childList: true, subtree: true }); } catch (e) {}
    try { if (window.top.document.body !== document.body) { new MutationObserver(() => scan()).observe(window.top.document.body, { childList: true, subtree: true }); } } catch (e) {}
    popupTimer = setInterval(() => { const cb = document.getElementById('_cx_auto_popup'); if (!cb || cb.checked) handlePopups(); }, 1500);
    setInterval(scan, 2000);
    setInterval(checkComplete, 1000);
    toast('🎓 刷课助手 v6 已启动（2x倍速）');
    updateStatus('运行中 ✅');
  }

  setTimeout(main, 100);
})();
