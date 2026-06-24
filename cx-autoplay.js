/**
 * 超星学习通(西电) 自动刷课脚本 v4
 * 托管于 GitHub Pages，通过书签脚本加载
 * 功能：2x倍速 | 视频完成后自动点击下一节 | 自动点击播放按钮 | 防挂机弹窗处理
 */
(function () {
  'use strict';

  if (window._cxAutoplayLoaded) {
    alert('刷课助手已在运行！');
    return;
  }
  window._cxAutoplayLoaded = true;

  /* ============================================================
   *  配置
   * ============================================================ */
  const CFG = {
    playbackRate: 2,
    nextDelay: 3500,
    scrollDelay: 800,
    popupInterval: 1500,
    scanInterval: 3000,
    progressCheck: 1000,
  };

  /* ============================================================
   *  日志 & Toast
   * ============================================================ */
  const log = (...a) => console.log('%c[刷课]', 'color:#7c3aed;font-weight:bold', ...a);

  function toast(msg, color = '#7c3aed') {
    const old = document.getElementById('_cx_toast');
    if (old) old.remove();
    const el = document.createElement('div');
    el.id = '_cx_toast';
    el.textContent = msg;
    Object.assign(el.style, {
      position: 'fixed', bottom: '24px', right: '24px',
      background: color, color: '#fff', padding: '10px 18px',
      borderRadius: '8px', fontSize: '14px', zIndex: '999999',
      boxShadow: '0 4px 12px rgba(0,0,0,.3)', transition: 'opacity .4s',
    });
    document.body.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 500); }, 3500);
  }

  function updateStatus(msg) {
    const el = document.getElementById('_cx_status');
    if (el) el.textContent = '状态：' + msg;
  }

  /* ============================================================
   *  视频倍速（防平台重置）
   * ============================================================ */
  function setRate(video) {
    try { video.playbackRate = CFG.playbackRate; } catch (e) {}
  }

  /* ============================================================
   *  查找"下一节"按钮
   * ============================================================ */
  function findNextBtn(doc) {
    const exactSelectors = [
      '.nextBtn', '#nextBtn', 'a.nextBtn', 'button.nextBtn',
      '[class*="nextBtn"]', '.next-btn', '[class*="next-btn"]',
      '.chapter-next', '.task-next', '.btn-next-chapter',
      '.ans-job-icon.notdid',
    ];
    for (const sel of exactSelectors) {
      try {
        const el = doc.querySelector(sel);
        if (el) return el;
      } catch (e) {}
    }
    const kws = ['下一节', '下一课', '下一讲', '下一章', '下一个', '继续学习'];
    const nodes = doc.querySelectorAll('a, button, span, div[onclick], li[onclick]');
    for (const el of nodes) {
      const text = el.textContent.trim();
      if (kws.includes(text) || (text.length <= 6 && kws.some(k => text.includes(k)))) {
        return el;
      }
    }
    return null;
  }

  /* ============================================================
   *  点击新视频的播放按钮
   * ============================================================ */
  function clickPlayButton() {
    return new Promise(resolve => {
      const waitTime = 3000;
      log(`等待 ${waitTime}ms 后尝试点击播放按钮…`);
      updateStatus('等待新视频加载…');

      setTimeout(() => {
        const docs = getSearchDocs();
        let clicked = false;

        const playSelectors = [
          '.vjs-big-play-button',
          '.prism-big-play-btn',
          '.xgplayer-start',
          '.play-btn',
          '.play-button',
          '[class*="big-play"]',
          '[class*="bigPlay"]',
          '[class*="play-icon"]',
          '.dplayer-play-icon',
          '.jw-display-icon-container',
        ];

        for (const doc of docs) {
          for (const sel of playSelectors) {
            try {
              const el = doc.querySelector(sel);
              if (el && el.offsetParent !== null) {
                log('找到播放按钮:', sel);
                el.click();
                clicked = true;
                break;
              }
            } catch (e) {}
          }
          if (clicked) break;
        }

        if (!clicked) {
          for (const doc of docs) {
            try {
              const videos = doc.querySelectorAll('video');
              for (const v of videos) {
                if (v.paused && v.readyState >= 2) {
                  log('兜底：直接调用 video.play()');
                  v.play().catch(() => {});
                  clicked = true;
                  break;
                }
              }
            } catch (e) {}
            if (clicked) break;
          }
        }

        if (clicked) {
          toast('▶️ 已点击播放，开始播放下一节');
          updateStatus('正在播放下一节 ▶️');
          resolve(true);
        } else {
          let tries = 0;
          const poll = setInterval(() => {
            tries++;
            const docs2 = getSearchDocs();
            let ok = false;
            for (const doc of docs2) {
              for (const sel of playSelectors) {
                try {
                  const el = doc.querySelector(sel);
                  if (el && el.offsetParent !== null) { el.click(); ok = true; break; }
                } catch (e) {}
              }
              if (!ok) {
                try {
                  for (const v of doc.querySelectorAll('video')) {
                    if (v.paused && v.readyState >= 2) { v.play().catch(() => {}); ok = true; break; }
                  }
                } catch (e) {}
              }
              if (ok) break;
            }
            if (ok || tries >= 3) {
              clearInterval(poll);
              if (ok) { toast('▶️ 已点击播放'); updateStatus('正在播放下一节 ▶️'); }
              else { toast('⚠️ 未找到播放按钮，请手动点击', '#d97706'); updateStatus('⚠️ 请手动点击播放'); }
              resolve(ok);
            }
          }, 2000);
        }
      }, waitTime);
    });
  }

  /* ============================================================
   *  scroll 到"下一节"按钮 → 点击 → 点播放
   * ============================================================ */
  function scrollAndClick(btn) {
    return new Promise(resolve => {
      log('找到"下一节"按钮，滚动到它:', btn.textContent.trim() || btn.className);
      btn.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(async () => {
        log('点击"下一节"按钮');
        btn.click();
        toast('✅ 已点击"下一节"，等待加载…');
        updateStatus('已跳转下一节，等待视频加载…');
        await clickPlayButton();
        resolve(true);
      }, CFG.scrollDelay);
    });
  }

  /* ============================================================
   *  视频结束后等待进度写入，再跳转
   * ============================================================ */
  let _nextScheduled = false;

  function waitForCompleteAndClickNext(video) {
    if (_nextScheduled) return;
    _nextScheduled = true;

    log(`视频结束，等待 ${CFG.nextDelay}ms 让平台写入100%进度…`);
    toast(`🎬 视频播完，${CFG.nextDelay / 1000}s 后自动点击下一节`);
    updateStatus('视频完成，等待跳转…');

    setTimeout(async () => {
      const docs = getSearchDocs();
      for (const doc of docs) {
        const btn = findNextBtn(doc);
        if (btn) {
          await scrollAndClick(btn);
          _nextScheduled = false;
          return;
        }
      }
      let tries = 0;
      const poll = setInterval(async () => {
        tries++;
        for (const doc of docs) {
          const btn = findNextBtn(doc);
          if (btn) {
            clearInterval(poll);
            await scrollAndClick(btn);
            _nextScheduled = false;
            return;
          }
        }
        if (tries >= 15) {
          clearInterval(poll);
          toast('⚠️ 未找到"下一节"按钮，请手动点击', '#d97706');
          updateStatus('⚠️ 未找到按钮');
          _nextScheduled = false;
        }
      }, CFG.progressCheck);
    }, CFG.nextDelay);
  }

  /* ============================================================
   *  获取所有可访问的 document（含 iframe）
   * ============================================================ */
  function getSearchDocs() {
    const result = [];
    try { result.push(window.top.document); } catch (e) {}
    if (!result.includes(document)) result.push(document);
    const scanDoc = (doc) => {
      try {
        doc.querySelectorAll('iframe').forEach(f => {
          try {
            const d = f.contentDocument;
            if (d && !result.includes(d)) { result.push(d); scanDoc(d); }
          } catch (e) {}
        });
      } catch (e) {}
    };
    result.forEach(scanDoc);
    return result;
  }

  /* ============================================================
   *  绑定单个 video 元素
   * ============================================================ */
  function bindVideo(video) {
    if (video._cxBound) return;
    video._cxBound = true;
    log('绑定视频:', video.src || video.currentSrc || '(src 待加载)');
    setRate(video);
    video.addEventListener('play', () => setRate(video));
    video.addEventListener('ratechange', () => {
      if (Math.abs(video.playbackRate - CFG.playbackRate) > 0.01) {
        setTimeout(() => setRate(video), 200);
      }
    });
    video.addEventListener('ended', () => {
      log('video ended 事件');
      waitForCompleteAndClickNext(video);
    });
    video.addEventListener('timeupdate', () => {
      if (!video.duration || video.paused) return;
      const remaining = video.duration - video.currentTime;
      if (remaining < 1.5 && !_nextScheduled) {
        log('timeupdate: 视频即将结束（剩余 < 1.5s）');
        waitForCompleteAndClickNext(video);
      }
    });
  }

  /* ============================================================
   *  扫描所有 video 元素
   * ============================================================ */
  function scanVideos() {
    getSearchDocs().forEach(doc => {
      try { doc.querySelectorAll('video').forEach(bindVideo); } catch (e) {}
    });
  }

  /* ============================================================
   *  防挂机弹窗处理
   * ============================================================ */
  function handlePopups() {
    const kws = ['我在看', '继续观看', '我还在', '确认', '确定', '继续', '点击继续'];
    getSearchDocs().forEach(doc => {
      try {
        doc.querySelectorAll(
          '.layui-layer, .layui-m-layer, .modal, [class*="dialog"], [class*="popup"], [id*="modal"], [id*="dialog"]'
        ).forEach(root => {
          if (root.offsetParent === null) return;
          root.querySelectorAll('a, button, span').forEach(el => {
            if (kws.some(k => el.textContent.trim().includes(k))) {
              log('自动处理弹窗:', el.textContent.trim());
              el.click();
              toast('🛡️ 已处理防挂机弹窗');
            }
          });
        });
      } catch (e) {}
    });
  }

  /* ============================================================
   *  MutationObserver 监听动态加载
   * ============================================================ */
  function startObserver() {
    const cb = () => scanVideos();
    try { new MutationObserver(cb).observe(document.body, { childList: true, subtree: true }); } catch (e) {}
    try {
      if (window.top.document.body !== document.body) {
        new MutationObserver(cb).observe(window.top.document.body, { childList: true, subtree: true });
      }
    } catch (e) {}
  }

  /* ============================================================
   *  悬浮控制面板
   * ============================================================ */
  function createPanel() {
    if (document.getElementById('_cx_panel')) return;
    const p = document.createElement('div');
    p.id = '_cx_panel';
    Object.assign(p.style, {
      position: 'fixed', top: '72px', right: '10px',
      background: '#1e1b4b', color: '#e0e7ff',
      padding: '12px 16px', borderRadius: '12px',
      fontSize: '13px', zIndex: '999998', minWidth: '160px',
      boxShadow: '0 6px 24px rgba(0,0,0,.45)', userSelect: 'none', cursor: 'move',
    });
    p.innerHTML = `
      <div style="font-weight:700;font-size:15px;margin-bottom:10px;">🎓 刷课助手 v4</div>
      <div style="margin-bottom:8px;">
        倍速：
        <select id="_cx_rate" style="background:#312e81;color:#fff;border:none;padding:2px 6px;border-radius:4px;cursor:pointer;">
          <option value="1">1x</option>
          <option value="1.5">1.5x</option>
          <option value="2" selected>2x</option>
        </select>
      </div>
      <div style="margin-bottom:6px;"><label style="cursor:pointer;"><input type="checkbox" id="_cx_auto_next" checked> 自动下一节</label></div>
      <div style="margin-bottom:6px;"><label style="cursor:pointer;"><input type="checkbox" id="_cx_auto_popup" checked> 自动处理弹窗</label></div>
      <div style="margin-bottom:6px;">
        <button id="_cx_force_next" style="background:#312e81;color:#e0e7ff;border:1px solid #4f46e5;padding:3px 8px;border-radius:4px;cursor:pointer;font-size:12px;width:100%;">
          🔘 手动触发下一节
        </button>
      </div>
      <hr style="border-color:#3730a3;margin:8px 0;">
      <div id="_cx_status" style="font-size:12px;color:#a5b4fc;">状态：运行中 ✅</div>
    `;
    document.body.appendChild(p);

    document.getElementById('_cx_rate').addEventListener('change', e => {
      CFG.playbackRate = parseFloat(e.target.value);
      document.querySelectorAll('video').forEach(v => setRate(v));
      toast('倍速已调整为 ' + CFG.playbackRate + 'x');
    });

    document.getElementById('_cx_force_next').addEventListener('click', () => {
      _nextScheduled = false;
      const docs = getSearchDocs();
      for (const doc of docs) {
        const btn = findNextBtn(doc);
        if (btn) { scrollAndClick(btn); return; }
      }
      toast('⚠️ 没找到下一节按钮', '#d97706');
    });

    let drag = false, ox = 0, oy = 0;
    p.addEventListener('mousedown', e => {
      if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT' || e.target.tagName === 'BUTTON') return;
      drag = true; ox = e.clientX - p.offsetLeft; oy = e.clientY - p.offsetTop;
    });
    document.addEventListener('mousemove', e => {
      if (!drag) return;
      p.style.left = (e.clientX - ox) + 'px';
      p.style.top = (e.clientY - oy) + 'px';
      p.style.right = 'auto';
    });
    document.addEventListener('mouseup', () => drag = false);
  }

  /* ============================================================
   *  主入口
   * ============================================================ */
  function main() {
    log('v4 启动，页面:', location.href);
    createPanel();
    scanVideos();
    startObserver();
    setInterval(() => {
      const ok = document.getElementById('_cx_auto_popup');
      if (!ok || ok.checked) handlePopups();
    }, CFG.popupInterval);
    setInterval(scanVideos, CFG.scanInterval);
    toast('🎓 刷课助手 v4 已启动（2x倍速）');
    updateStatus('运行中 ✅');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', main);
  } else {
    main();
  }
})();
