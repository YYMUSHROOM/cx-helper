/**
 * 超星学习通自动刷课 v5 — 控制台粘贴版（F12 → Console → 粘贴 → 回车）
 * 也支持书签加载
 */
(function () {
  'use strict';
  if (window._cxAutoplayLoaded) return console.log('[刷课] 已在运行中');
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

  function setRate(v) { try { v.playbackRate = CFG.rate; } catch (e) {} }

  function getDocs() {
    const r = [];
    try { r.push(window.top.document); } catch (e) {}
    if (!r.includes(document)) r.push(document);
    const scan = (d) => {
      try { d.querySelectorAll('iframe').forEach(f => { try { const dd = f.contentDocument; if (dd && !r.includes(dd)) { r.push(dd); scan(dd); } } catch (e) {} }); } catch (e) {}
    };
    r.forEach(scan); return r;
  }

  function findNextBtn(doc) {
    const sels = ['.nextBtn', '#nextBtn', 'a.nextBtn', 'button.nextBtn', '[class*="nextBtn"]', '.next-btn', '[class*="next-btn"]', '.chapter-next', '.task-next', '.btn-next-chapter', '.ans-job-icon.notdid'];
    for (const s of sels) { try { const e = doc.querySelector(s); if (e) return e; } catch (e) {} }
    const kws = ['下一节', '下一课', '下一讲', '下一章', '下一个', '继续学习'];
    const nodes = doc.querySelectorAll('a, button, span, div[onclick], li[onclick]');
    for (const el of nodes) { const t = el.textContent.trim(); if (kws.includes(t) || (t.length <= 6 && kws.some(k => t.includes(k)))) return el; }
    return null;
  }

  function clickPlay() {
    return new Promise(r => {
      log('等待3s后点击播放按钮…'); updateStatus('等待新视频加载…');
      setTimeout(() => {
        const docs = getDocs();
        const sels = ['.vjs-big-play-button', '.prism-big-play-btn', '.xgplayer-start', '.play-btn', '.play-button', '[class*="big-play"]', '[class*="bigPlay"]', '[class*="play-icon"]', '.dplayer-play-icon', '.jw-display-icon-container'];
        let ok = false;
        for (const d of docs) {
          for (const s of sels) { try { const e = d.querySelector(s); if (e && e.offsetParent !== null) { e.click(); ok = true; break; } } catch (e) {} }
          if (ok) break;
          try { for (const v of d.querySelectorAll('video')) { if (v.paused && v.readyState >= 2) { v.play().catch(() => {}); ok = true; break; } } } catch (e) {}
          if (ok) break;
        }
        if (ok) { toast('▶️ 已点击播放'); updateStatus('正在播放下一节 ▶️'); r(true); return; }
        let n = 0;
        const poll = setInterval(() => {
          n++;
          const d2 = getDocs();
          let o = false;
          for (const d of d2) {
            for (const s of sels) { try { const e = d.querySelector(s); if (e && e.offsetParent !== null) { e.click(); o = true; break; } } catch (e) {} }
            if (!o) { try { for (const v of d.querySelectorAll('video')) { if (v.paused && v.readyState >= 2) { v.play().catch(() => {}); o = true; break; } } } catch (e) {} }
            if (o) break;
          }
          if (o || n >= 3) { clearInterval(poll); o ? (toast('▶️ 已点击播放'), updateStatus('正在播放下一节 ▶️')) : (toast('⚠️ 请手动点击播放', '#d97706'), updateStatus('⚠️ 请手动点击播放')); r(o); }
        }, 2000);
      }, 3000);
    });
  }

  function scrollClick(btn) {
    return new Promise(r => {
      log('找到按钮，滚动点击:', btn.textContent.trim() || btn.className);
      btn.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(async () => { btn.click(); toast('✅ 已点击下一节'); updateStatus('已跳转，等待加载…'); await clickPlay(); r(true); }, CFG.scrollDelay);
    });
  }

  let _ns = false;
  function waitAndNext(v) {
    if (_ns) return; _ns = true;
    toast(`🎬 播放完成，${CFG.nextDelay / 1000}s 后跳下一节`);
    updateStatus('视频完成，等待跳转…');
    setTimeout(async () => {
      const docs = getDocs();
      for (const d of docs) { const b = findNextBtn(d); if (b) { await scrollClick(b); _ns = false; return; } }
      let n = 0; const poll = setInterval(async () => {
        n++;
        for (const d of docs) { const b = findNextBtn(d); if (b) { clearInterval(poll); await scrollClick(b); _ns = false; return; } }
        if (n >= 15) { clearInterval(poll); toast('⚠️ 未找到下一节按钮', '#d97706'); updateStatus('⚠️ 未找到按钮'); _ns = false; }
      }, 1000);
    }, CFG.nextDelay);
  }

  function bind(v) {
    if (v._cxBound) return; v._cxBound = true;
    log('绑定视频'); setRate(v);
    v.addEventListener('play', () => setRate(v));
    v.addEventListener('ratechange', () => { if (Math.abs(v.playbackRate - CFG.rate) > 0.01) setTimeout(() => setRate(v), 200); });
    v.addEventListener('ended', () => waitAndNext(v));
    v.addEventListener('timeupdate', () => { if (!v.duration || v.paused) return; if (v.duration - v.currentTime < 1.5 && !_ns) waitAndNext(v); });
  }

  function scan() { getDocs().forEach(d => { try { d.querySelectorAll('video').forEach(bind); } catch (e) {} }); }

  let popupTimer;
  function handlePopups() {
    const k = ['我在看', '继续观看', '我还在', '确认', '确定', '继续', '点击继续'];
    getDocs().forEach(d => {
      try { d.querySelectorAll('.layui-layer,.layui-m-layer,.modal,[class*="dialog"],[class*="popup"],[id*="modal"],[id*="dialog"]').forEach(r => { if (!r.offsetParent) return; r.querySelectorAll('a,button,span').forEach(e => { if (k.some(kw => e.textContent.trim().includes(kw))) { e.click(); toast('🛡️ 处理弹窗'); } }); }); } catch (e) {}
    });
  }

  function createPanel() {
    if (document.getElementById('_cx_panel')) return;
    const p = document.createElement('div'); p.id = '_cx_panel';
    Object.assign(p.style, { position: 'fixed', top: '72px', right: '10px', background: '#1e1b4b', color: '#e0e7ff', padding: '12px 16px', borderRadius: '12px', fontSize: '13px', zIndex: '999998', minWidth: '160px', boxShadow: '0 6px 24px rgba(0,0,0,.45)', userSelect: 'none', cursor: 'move' });
    p.innerHTML = '<div style="font-weight:700;font-size:15px;margin-bottom:10px;">🎓 刷课 v5</div>' +
      '<div style="margin-bottom:8px;">倍速：<select id="_cx_rate" style="background:#312e81;color:#fff;border:none;padding:2px 6px;border-radius:4px;"><option value="1">1x</option><option value="1.5">1.5x</option><option value="2" selected>2x</option></select></div>' +
      '<div style="margin-bottom:6px;"><label style="cursor:pointer;"><input type="checkbox" id="_cx_auto_popup" checked> 自动弹窗</label></div>' +
      '<div style="margin-bottom:6px;"><button id="_cx_force" style="background:#312e81;color:#e0e7ff;border:1px solid #4f46e5;padding:3px 8px;border-radius:4px;cursor:pointer;font-size:12px;width:100%;">🔘 手动下一节</button></div>' +
      '<hr style="border-color:#3730a3;margin:8px 0;"><div id="_cx_status" style="font-size:12px;color:#a5b4fc;">状态：运行中 ✅</div>';
    document.body.appendChild(p);

    document.getElementById('_cx_rate').addEventListener('change', e => { CFG.rate = parseFloat(e.target.value); document.querySelectorAll('video').forEach(v => setRate(v)); toast('倍速 ' + CFG.rate + 'x'); });
    document.getElementById('_cx_force').addEventListener('click', () => { _ns = false; getDocs().forEach(d => { const b = findNextBtn(d); if (b) { scrollClick(b); return; } }); toast('⚠️ 没找到按钮', '#d97706'); });

    let drag = false, ox = 0, oy = 0;
    p.addEventListener('mousedown', e => { if (['SELECT','INPUT','BUTTON'].includes(e.target.tagName)) return; drag = true; ox = e.clientX - p.offsetLeft; oy = e.clientY - p.offsetTop; });
    document.addEventListener('mousemove', e => { if (!drag) return; p.style.left = (e.clientX - ox) + 'px'; p.style.top = (e.clientY - oy) + 'px'; p.style.right = 'auto'; });
    document.addEventListener('mouseup', () => drag = false);
  }

  function main() {
    // 如果页面还没加载完 body，等一等
    if (!document.body) { setTimeout(main, 200); return; }
    log('v5 启动:', location.href);
    createPanel();
    scan();
    try { new MutationObserver(() => scan()).observe(document.body, { childList: true, subtree: true }); } catch (e) {}
    try { if (window.top.document.body !== document.body) { new MutationObserver(() => scan()).observe(window.top.document.body, { childList: true, subtree: true }); } } catch (e) {}
    popupTimer = setInterval(() => { if (!document.getElementById('_cx_auto_popup') || document.getElementById('_cx_auto_popup').checked) handlePopups(); }, 1500);
    setInterval(scan, 3000);
    toast('🎓 刷课助手已启动（2x倍速）');
    updateStatus('运行中 ✅');
  }

  setTimeout(main, 100);
})();
