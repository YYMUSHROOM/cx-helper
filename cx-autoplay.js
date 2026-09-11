/**
 * 超星学习通自动刷课 v7 — 控制台粘贴版（F12 → Console → 粘贴全部 → 回车）
 * 也支持书签加载
 *
 * ===== v7 新增：空小节自动跳过 =====
 * 现象：有些章下面挂着 2 个小节（目录上显示 ①②），第 1 节是视频，第 2 节是
 *      "暂无内容"的空白页。视频播完点一次"下一节"只会停在这个空白小节上，
 *      必须再点一次"下一节"才能到下一个有视频的小节。
 *
 * 做法：每次点击"下一节"后进入「导航裁决」状态：
 *      1. 先等页面稳定（默认 3 秒），期间绝不判断，避免把"加载中"误判成"空的"
 *      2. 看到真实视频  → 点播放，进入正常监控，绝不再点下一节
 *      3. 看到"暂无内容"占位（连续两次确认 + 页面上确实没有任何播放器）
 *         → 自动再点一次"下一节"，最多连续跳 30 个，防止课程到底后死循环
 *      4. 都不是 → 继续等，超过 25 秒才放弃并提示
 *
 * 为什么只有一个小节时不会多点：只有"确实看到空状态证据"才会补点一次，
 * 而且要求连续两次判断都为空、且没有任何视频/播放按钮，才认定是空小节。
 * 为什么两个小节时不会漏点：判定通过后会重新计时，在新落点上再跑一遍同样的裁决。
 *
 * ===== v6 已有 =====
 *  1. 递归扫描任意层级的 iframe
 *  2. 每秒兜底轮询，即使播放器不触发 ended 也能检测到"播完"
 *  3. 支持页面出现"100%"完成标识时触发跳转
 *  4. 大幅扩充"下一节"按钮 / 播放按钮的选择器
 *  5. 右上角紫色浮窗，可调倍速、可手动下一节
 */
(function () {
  'use strict';
  if (window._cxAutoplayLoaded) { console.log('[刷课] 已在运行中'); return; }
  window._cxAutoplayLoaded = true;

  const CFG = {
    rate: 2,            // 倍速
    nextDelay: 3500,    // 视频播完后等多久再点"下一节"
    scrollDelay: 800,   // 滚动到位后等多久再真正 click
    settle: 3000,       // 点完"下一节"后，先等这么久才开始判断新小节
    tick: 600,          // 判断节奏
    watchTimeout: 25000 // 既没内容也没空状态时的兜底上限
  };
  const MAX_SKIP = 30;    // 最多连续跳过多少个空小节（防课程到底后死循环）
  let skipEnabled = true; // 浮窗上的"自动跳过空小节"开关
  const log = (...a) => console.log('%c[刷课]', 'color:#7c3aed;font-weight:bold', ...a);

  /* ---------------- 页面状态 ---------------- */
  let _ns = false;          // 视频已播完、正在等跳转（防重复触发）
  let navActive = false;    // 正在"导航裁决"中
  let navT0 = 0;            // 本次落点的起始时间
  let navGen = 0;           // 代次，防止旧循环干扰新的导航
  let skipCount = 0;        // 本次连续跳过空小节的数量
  let emptyStreak = 0;      // 连续判定为"空"的次数
  let _lastSrc = '';        // 上一节视频的 src，用来识别残留的旧播放器

  /* ---------------- 小工具 ---------------- */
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

  function visible(el) {
    if (!el || !el.getBoundingClientRect) return false;
    try {
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') return false;
      if (parseFloat(st.opacity) < 0.05) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 2 && r.height >= 2;
    } catch (e) { return false; }
  }

  /* ---- 递归收集所有文档（含多层 iframe） ---- */
  function getDocs() {
    const out = [], seen = new Set();
    const add = (d) => { if (d && !seen.has(d)) { seen.add(d); out.push(d); } };
    try { add(window.top.document); } catch (e) {}
    add(document);
    for (let i = 0; i < out.length; i++) {
      try { out[i].querySelectorAll('iframe').forEach(f => { try { add(f.contentDocument); } catch (e) {} }); } catch (e) {}
    }
    return out;
  }

  /* ---------------- 找"下一节"按钮 ---------------- */
  const NEXT_SELS = [
    '.nextBtn', '#nextBtn', 'a.nextBtn', 'button.nextBtn',
    '[class*="nextBtn"]', '.next-btn', '[class*="next-btn"]',
    '.chapter-next', '.task-next', '.btn-next-chapter',
    '#prevNextFocusNext', '.prev_next.next', '.nextChapter', '[class*="nextChapter"]',
    '.ans-job-icon.notdid', '.job-unfinish'
  ];
  const NEXT_KWS = ['下一节', '下一课', '下一讲', '下一章', '下一个', '继续学习', '下一任务'];

  function isDisabled(el) {
    try {
      if (!el) return true;
      if (el.disabled) return true;
      if (el.getAttribute && el.getAttribute('aria-disabled') === 'true') return true;
      const c = String((el.className && el.className.baseVal) || el.className || '');
      if (/(^|[\s_-])(disabled|disable|forbid|noClick|unclick)/i.test(c)) return true;
    } catch (e) {}
    return false;
  }

  function findNextBtn(doc) {
    for (const s of NEXT_SELS) {
      try { const e = doc.querySelector(s); if (e && visible(e) && !isDisabled(e)) return e; } catch (e) {}
    }
    let nodes;
    try { nodes = doc.querySelectorAll('a,button,[role="button"],span,div,li'); } catch (e) { return null; }
    const cands = [];
    for (const el of nodes) {
      let t = ''; try { t = (el.textContent || '').trim(); } catch (e) { continue; }
      if (!t || t.length > 12) continue;
      if (!NEXT_KWS.some(k => t.includes(k))) continue;
      if (!visible(el) || isDisabled(el)) continue;
      cands.push(el);
    }
    if (!cands.length) return null;
    // 优先 <a>/<button>、优先"叶子"节点（避免点到把按钮包起来的空壳 div）
    const rank = (el) => {
      let s = 0;
      const tag = el.tagName;
      if (tag === 'A' || tag === 'BUTTON') s -= 100;
      if (el.getAttribute('role') === 'button') s -= 60;
      if (el.onclick) s -= 40;
      try { s += el.querySelectorAll('*').length * 2; } catch (e) {}
      s += (el.textContent || '').trim().length;
      return s;
    };
    cands.sort((a, b) => rank(a) - rank(b));
    return cands[0];
  }

  function findNext() {
    for (const d of getDocs()) { const b = findNextBtn(d); if (b) return b; }
    return null;
  }

  /* ---------------- 找视频 / 播放按钮 / 空状态 ---------------- */
  const PLAY_SELS = [
    '.vjs-big-play-button', '.prism-big-play-btn', '.xgplayer-start', '.xgplayer-play',
    '.play-btn', '.play-button', '[class*="big-play"]', '[class*="bigPlay"]',
    '[class*="play-icon"]', '[class*="playIcon"]', '.dplayer-play-icon',
    '.jw-display-icon-container', '.video-play', '.btn-play', '[class*="player"] [class*="play"]'
  ];
  const EMPTY_KWS = ['暂无内容', '暂无视频', '暂无学习内容', '本小节暂无', '该小节暂无', '本节暂无', '无内容', '暂无资料', '暂时没有'];

  // 真实视频：可见、且有源（或已加载元数据），并且不是上一节残留的旧播放器
  function findRealVideo() {
    for (const d of getDocs()) {
      let vs; try { vs = d.querySelectorAll('video'); } catch (e) { continue; }
      for (const v of vs) {
        if (!visible(v)) continue;
        let src = '';
        try { src = (v.currentSrc || v.src || '').trim(); } catch (e) {}
        if (src && _lastSrc && src === _lastSrc) continue;       // 上一节残留的播放器
        if (src) return v;
        try { if (v.querySelector('source')) return v; } catch (e) {}
        if (v.duration > 0 && v.readyState > 1) return v;
      }
    }
    return null;
  }

  function findPlayBtn() {
    for (const d of getDocs()) {
      for (const s of PLAY_SELS) {
        try { const e = d.querySelector(s); if (e && visible(e)) return e; } catch (e) {}
      }
    }
    return null;
  }

  // 空小节证据：可见的"暂无内容"文字，或空状态占位图
  function isEmptySignal() {
    for (const d of getDocs()) {
      let nodes;
      try { nodes = d.querySelectorAll('div,p,span,section,td'); } catch (e) { nodes = null; }
      if (nodes) {
        for (const n of nodes) {
          if (!visible(n)) continue;
          let t = ''; try { t = (n.textContent || '').trim(); } catch (e) { continue; }
          if (!t || t.length > 24) continue;                      // 太长的是外层包裹，不是空状态文案
          if (EMPTY_KWS.some(k => t.includes(k))) return true;
        }
      }
      try {
        const ph = d.querySelectorAll('[class*="empty"],[class*="no-content"],[class*="noContent"],[class*="nodata"],[class*="no-data"]');
        for (const e of ph) { if (visible(e)) return true; }
      } catch (e) {}
    }
    return false;
  }

  /* ---------------- 点击"下一节" ---------------- */
  function doNextClick(btn) {
    return new Promise(res => {
      try { btn.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
      setTimeout(() => {
        try { btn.click(); } catch (e) {}
        log('已点击下一节:', (btn.textContent || '').trim() || btn.className);
        res();
      }, CFG.scrollDelay);
    });
  }

  /* ---------------- 点播放（带重试） ---------------- */
  function clickPlay(startDelay) {
    return new Promise(r => {
      log('等待点击播放按钮…'); updateStatus('等待新视频加载…');
      const tryOnce = () => {
        for (const d of getDocs()) {
          for (const s of PLAY_SELS) { try { const e = d.querySelector(s); if (e && visible(e)) { e.click(); return true; } } catch (e) {} }
          try { for (const v of d.querySelectorAll('video')) { if (!visible(v)) continue; if (v.paused && v.readyState >= 2) { v.play().catch(() => {}); return true; } } } catch (e) {}
        }
        return false;
      };
      setTimeout(() => {
        if (tryOnce()) { toast('▶️ 已点击播放'); updateStatus('正在播放 ▶️'); r(true); return; }
        let n = 0;
        const poll = setInterval(() => {
          n++;
          if (tryOnce() || n >= 4) {
            clearInterval(poll);
            if (n < 4) { toast('▶️ 已点击播放'); updateStatus('正在播放 ▶️'); r(true); }
            else { toast('⚠️ 请手动点击播放', '#d97706'); updateStatus('⚠️ 请手动点击播放'); r(false); }
          }
        }, 2000);
      }, startDelay == null ? 3000 : startDelay);
    });
  }

  /* ---------------- 导航裁决：判断新小节有没有内容 ---------------- */
  function startNav(reason) {
    skipCount = 0; emptyStreak = 0;
    navActive = true; navT0 = Date.now(); navGen++;
    log('进入导航裁决（' + (reason || '') + '）');
    navLoop(navGen);
  }

  function navLoop(gen) {
    if (gen !== navGen || !navActive) return;
    setTimeout(() => {
      if (gen !== navGen || !navActive) return;
      const elapsed = Date.now() - navT0;

      // 0) 稳定期：给页面加载留时间，期间绝不判断
      if (elapsed < CFG.settle) return navLoop(gen);

      // 1) 真实视频 → 有内容
      if (findRealVideo()) {
        navActive = false; emptyStreak = 0; _ns = false;
        toast('▶️ 新小节已加载'); updateStatus('正在播放 ▶️');
        clickPlay(600).then(() => { _lastSrc = ''; });
        return;
      }

      // 2) 空状态证据（连续两次确认）→ 自动跳过
      if (isEmptySignal()) {
        emptyStreak++;
        if (emptyStreak < 2) { updateStatus('疑似空小节，复核中…'); return navLoop(gen); }
        emptyStreak = 0;
        // 播放按钮存在且页面有内容迹象时不跳（双保险）
        if (findPlayBtn()) { navActive = false; _ns = false; updateStatus('正在播放 ▶️'); clickPlay(600); return; }

        skipCount++;
        if (!skipEnabled || skipCount > MAX_SKIP) {
          navActive = false; _ns = false;
          toast(!skipEnabled ? '⚠️ 遇到空小节（已关闭自动跳过）' : '⚠️ 连续跳过 ' + MAX_SKIP + ' 个空小节，已停止', '#d97706');
          updateStatus(!skipEnabled ? '⚠️ 空小节（自动跳过已关）' : '⚠️ 已停止（疑似课程到底）');
          return;
        }
        const nb = findNext();
        if (!nb) {
          navActive = false; _ns = false;
          toast('⚠️ 找不到"下一节"按钮，已停止', '#d97706'); updateStatus('⚠️ 找不到按钮');
          return;
        }
        toast('⏭️ 空小节，自动跳过（本次第 ' + skipCount + ' 个）', '#d97706');
        updateStatus('跳过空小节 ×' + skipCount);
        log('检测到空小节，再点一次下一节');
        doNextClick(nb).then(() => {
          if (gen !== navGen || !navActive) return;
          navT0 = Date.now(); emptyStreak = 0;
          navLoop(gen);
        });
        return;
      }

      // 3) 没视频但有播放按钮 → 当作有内容
      if (findPlayBtn()) {
        navActive = false; emptyStreak = 0; _ns = false;
        updateStatus('正在播放 ▶️');
        clickPlay(600).then(() => { _lastSrc = ''; });
        return;
      }

      // 4) 还判断不出来
      emptyStreak = 0;
      if (elapsed > CFG.watchTimeout) {
        navActive = false; _ns = false;
        toast('⚠️ 新小节长时间无内容，已停止', '#d97706'); updateStatus('⚠️ 状态未知');
        return;
      }
      updateStatus('等待新小节加载…');
      return navLoop(gen);
    }, CFG.tick);
  }

  /* ---------------- 视频播完 → 下一节 ---------------- */
  function waitAndNext(v) {
    if (_ns || navActive) return;
    _ns = true;
    try { _lastSrc = v ? (v.currentSrc || v.src || '') : _lastSrc; } catch (e) {}
    toast('🎬 播放完成，' + (CFG.nextDelay / 1000) + 's 后跳下一节');
    updateStatus('视频完成，等待跳转…');
    setTimeout(() => {
      const nb = findNext();
      if (nb) { doNextClick(nb).then(() => startNav('播完跳转')); return; }
      let n = 0;
      const poll = setInterval(() => {
        n++;
        const b = findNext();
        if (b) { clearInterval(poll); doNextClick(b).then(() => startNav('播完跳转')); }
        else if (n >= 20) { clearInterval(poll); _ns = false; toast('⚠️ 未找到下一节按钮', '#d97706'); updateStatus('⚠️ 未找到按钮'); }
      }, 1000);
    }, CFG.nextDelay);
  }

  /* ---------------- 绑定视频 ---------------- */
  function bind(v) {
    if (v._cxBound) return; v._cxBound = true;
    log('绑定视频'); setRate(v);
    v.addEventListener('play', () => setRate(v));
    v.addEventListener('playing', () => setRate(v));
    v.addEventListener('ratechange', () => { if (Math.abs(v.playbackRate - CFG.rate) > 0.01) setTimeout(() => setRate(v), 200); });
    v.addEventListener('ended', () => waitAndNext(v));
    v.addEventListener('timeupdate', () => { if (!v.duration || v.paused) return; if (v.duration - v.currentTime < 1.5 && !_ns && !navActive) waitAndNext(v); });
  }

  function scan() { getDocs().forEach(d => { try { d.querySelectorAll('video').forEach(bind); } catch (e) {} }); }

  /* ---- 兜底：即使播放器不触发 ended，也能发现"播完" ---- */
  function checkComplete() {
    if (_ns || navActive) return;
    for (const d of getDocs()) {
      let vs; try { vs = d.querySelectorAll('video'); } catch (e) { continue; }
      for (const v of vs) {
        if (!visible(v)) continue;
        let src = ''; try { src = (v.currentSrc || v.src || '').trim(); } catch (e) {}
        if (src && _lastSrc && src === _lastSrc) continue;   // 上一节的残留播放器，忽略
        if (!v.duration || v.paused) continue;
        if (v.ended || (v.duration - v.currentTime) < 1.5) { waitAndNext(v); return; }
      }
    }
    // 页面出现 100% 完成标识也触发（排除目录树 / 列表里的进度，避免误判）
    for (const d of getDocs()) {
      try {
        const marks = d.querySelectorAll('[class*="percent"],[class*="progress-text"],[class*="finish"],[class*="complete"]');
        for (const m of marks) {
          if (!visible(m)) continue;
          if (m.closest && m.closest('[class*="catalog"],[class*="tree"],[class*="chapter"],[class*="menu"],[class*="sidebar"],[class*="list"]')) continue;
          const t = (m.textContent || '').trim();
          if (/^100\s*%?$/.test(t)) { waitAndNext(null); return; }
        }
      } catch (e) {}
    }
  }

  /* ---------------- 防挂机弹窗 ---------------- */
  function handlePopups() {
    const k = ['我在看', '继续观看', '我还在', '确认', '确定', '继续', '点击继续'];
    getDocs().forEach(d => {
      try { d.querySelectorAll('.layui-layer,.layui-m-layer,.modal,[class*="dialog"],[class*="popup"],[id*="modal"],[id*="dialog"]').forEach(r => { if (!visible(r)) return; r.querySelectorAll('a,button,span').forEach(e => { if (k.some(kw => (e.textContent || '').trim().includes(kw))) { e.click(); toast('🛡️ 处理弹窗'); } }); }); } catch (e) {}
    });
  }

  /* ---------------- 右上角浮窗 ---------------- */
  function createPanel() {
    if (document.getElementById('_cx_panel')) return;
    const p = document.createElement('div'); p.id = '_cx_panel';
    Object.assign(p.style, { position: 'fixed', top: '72px', right: '10px', background: '#1e1b4b', color: '#e0e7ff', padding: '12px 16px', borderRadius: '12px', fontSize: '13px', zIndex: '999998', minWidth: '168px', boxShadow: '0 6px 24px rgba(0,0,0,.45)', userSelect: 'none', cursor: 'move', border: '2px solid #7c3aed' });
    p.innerHTML = '<div style="font-weight:700;font-size:15px;margin-bottom:10px;">🎓 刷课 v7 <span style="color:#4ade80;">●</span></div>' +
      '<div style="margin-bottom:8px;">倍速：<select id="_cx_rate" style="background:#312e81;color:#fff;border:none;padding:2px 6px;border-radius:4px;"><option value="1">1x</option><option value="1.5">1.5x</option><option value="2" selected>2x</option></select></div>' +
      '<div style="margin-bottom:6px;"><label style="cursor:pointer;"><input type="checkbox" id="_cx_auto_popup" checked> 自动弹窗</label></div>' +
      '<div style="margin-bottom:6px;"><label style="cursor:pointer;"><input type="checkbox" id="_cx_skip_empty" checked> 自动跳过空小节</label></div>' +
      '<div style="margin-bottom:6px;"><button id="_cx_force" style="background:#312e81;color:#e0e7ff;border:1px solid #4f46e5;padding:3px 8px;border-radius:4px;cursor:pointer;font-size:12px;width:100%;">🔘 手动下一节</button></div>' +
      '<hr style="border-color:#3730a3;margin:8px 0;"><div id="_cx_status" style="font-size:12px;color:#a5b4fc;">状态：运行中 ✅</div>';
    document.body.appendChild(p);

    document.getElementById('_cx_rate').addEventListener('change', e => { CFG.rate = parseFloat(e.target.value); getDocs().forEach(d => { try { d.querySelectorAll('video').forEach(setRate); } catch (err) {} }); toast('倍速 ' + CFG.rate + 'x'); });
    document.getElementById('_cx_skip_empty').addEventListener('change', e => { skipEnabled = !!e.target.checked; toast(skipEnabled ? '已开启：自动跳过空小节' : '已关闭：自动跳过空小节'); });
    document.getElementById('_cx_force').addEventListener('click', () => {
      _ns = false; navActive = false; navGen++;
      const b = findNext();
      if (b) { doNextClick(b).then(() => startNav('手动')); }
      else { toast('⚠️ 没找到按钮', '#d97706'); }
    });

    let drag = false, ox = 0, oy = 0;
    p.addEventListener('mousedown', e => { if (['SELECT', 'INPUT', 'BUTTON'].includes(e.target.tagName)) return; drag = true; ox = e.clientX - p.offsetLeft; oy = e.clientY - p.offsetTop; });
    document.addEventListener('mousemove', e => { if (!drag) return; p.style.left = (e.clientX - ox) + 'px'; p.style.top = (e.clientY - oy) + 'px'; p.style.right = 'auto'; });
    document.addEventListener('mouseup', () => drag = false);
  }

  // 「自动跳过空小节」开关
  function syncSkipFlag() {
    const cb = document.getElementById('_cx_skip_empty');
    if (cb) skipEnabled = !!cb.checked;
  }

  function main() {
    if (!document.body) { setTimeout(main, 200); return; }
    log('v7 启动:', location.href);
    createPanel();
    scan();
    try { new MutationObserver(() => scan()).observe(document.body, { childList: true, subtree: true }); } catch (e) {}
    try { if (window.top.document.body !== document.body) { new MutationObserver(() => scan()).observe(window.top.document.body, { childList: true, subtree: true }); } } catch (e) {}
    setInterval(() => { const cb = document.getElementById('_cx_auto_popup'); if (!cb || cb.checked) handlePopups(); }, 1500);
    setInterval(syncSkipFlag, 2000);
    setInterval(scan, 2000);
    setInterval(checkComplete, 1000);
    toast('🎓 刷课助手 v7 已启动（2x倍速 · 空小节自动跳过）');
    updateStatus('运行中 ✅');
  }

  setTimeout(main, 100);
})();
