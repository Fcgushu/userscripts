// ==UserScript==
// @name         万卷清读-猹王
// @namespace    http://tampermonkey.net/
// @version      1.0.8
// @description  通用型清爽阅读：把任意网站的正文压成一列居中白卡，清除导航/侧栏/广告/推荐/评论，行距优化，点图放大。按域名独立开关、默认全部关闭，在油猴菜单或页面内管理面板里单独开启。不显示阅读进度条。
// @author       猹王
// @match        *://*/*
// @updateURL    https://raw.githubusercontent.com/Fcgushu/userscripts/main/universal-clean-reader.user.js
// @downloadURL  https://raw.githubusercontent.com/Fcgushu/userscripts/main/universal-clean-reader.user.js
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_listValues
// @run-at       document-idle
// @noframes
// ==/UserScript==

(function () {
  'use strict';

  // ==================== 站点开关：按域名独立记忆，默认关闭 ====================
  var PFX = 'wjqd_site_';            // GM 存储键前缀
  var PANEL_ID = 'cr-panel';         // 管理面板（cr- 前缀，引擎清理时会自动排除）
  var STYLE_ID = 'cr-style';
  var MENU_TOGGLE = null, MENU_PANEL = null;

  function host() { return location.hostname || 'unknown'; }
  function skey(h) { return PFX + (h || host()); }
  function isOn(h) { try { return !!GM_getValue(skey(h), false); } catch (e) { return false; } }
  function setOn(h, v) { try { GM_setValue(skey(h), !!v); } catch (e) {} }

  // ==================== 引擎参数区（通用，勿按单站写死类名）====================
  var CFG = {
    WIDTH: 620,             // 白卡【总宽度】固定 620px（含左右内边距）
    PAD: 34,
    BG: '#f4f5f7',
    CARD_BG: '#ffffff',
    RADIUS: 14,
    FONT_RATIO: 1,          // 保持站点原字号
    LINE_HEIGHT: 1.9,       // 正文行高倍数
    PARA_GAP: 20,           // 正文段落间距
    IMG_GAP: 32,            // 正文图片上下留白
    PAD_Y: 44,              // 白卡上下内边距
    IMG_SHRINK: 0,          // 0=不缩图
    IMG_ZOOM: true,         // 点图放大
    PROGRESS: false,        // 固定要求：不显示进度条
    LONG: 100,              // 判定正文的字数门槛
    DEBUG_PARAM: 'cleanread',
    // 通用杂项字样：汇集常见推荐/评论/App 引导
    JUNK_WORDS: '相关推荐|相关阅读|推荐阅读|热门推荐|为你推荐|猜你喜欢|查看更多|热门评论|全部评论|发表评论|条评论|人参与|去首页|扫码下载|扫码关注|继续阅读|展开全文|延伸阅读|相关新闻|相关报道|最新消息|阅读更多|读更多|长按识别|微信扫一扫|打开APP|下载APP|打开App|下载App|声明：|版权声明|免责声明',
    // 通用广告/浮层选择器（各站通用，不写死正文容器）
    SITE_HIDE: 'astro-island[component-url*="Advertisement"],.catfish-google-ads,.dfp-ad,.dfp-ad-prestitial,.google-auto-placed,ins.adsbygoogle,iframe[src*="googlesyndication"],#MyPageOverlay,#postitial_holder'
  };
  // ================================================================

  // 已知站点的精确规则：content=正文容器（优先命中，避免几何法误判），hide=站点专属干扰块
  // 未列出的网站走通用几何法，所以脚本仍然是"通用型"，这里只是给已验证站点加保险
  var SITE_RULES = {
    'www.appinn.com': {
      content: '.entry-content, article.article .entry-content',
      hide: '.shareit,#sidebar,.appinn-article-like'
    },
    'pkmer.cn': {
      content: 'article#article, article.content, #article',
      hide: 'details.toc-mobile-container,.toc-toggle,.toc-mobile-header,ul.toc-root,#right-sidebar,#left-sidebar,astro-island[component-url*="TableOfContents"],.sidebar'
    },
    'mp.weixin.qq.com': {
      content: '#js_content',
      hide: ''
    },
    'www.ifanr.com': {
      content: '#entry-content, .article-content',
      hide: ''
    }
  };
  function siteRule() {
    var h = host();
    if (SITE_RULES[h]) return SITE_RULES[h];
    for (var k in SITE_RULES) {
      if (SITE_RULES.hasOwnProperty(k) && h.indexOf(k) >= 0) return SITE_RULES[k];
    }
    return null;
  }

  // 站点宽度例外：仅微信文章 600px，其余站点沿用 CFG.WIDTH（620px）
  var SITE_WIDTH = { 'mp.weixin.qq.com': 600 };

  // 仅居中站点：只把主容器压到指定宽度并居中，保持站点原样式（不加白卡/不清理/不改字号）
  var CENTER_ONLY = { 'www.v2ex.com': 620 };
  function centerOnlyWidth() {
    var h = host();
    if (CENTER_ONLY[h]) return CENTER_ONLY[h];
    for (var k in CENTER_ONLY) {
      if (CENTER_ONLY.hasOwnProperty(k) && h.indexOf(k) >= 0) return CENTER_ONLY[k];
    }
    return 0;
  }
  function siteCard() {
    var h = host();
    if (SITE_WIDTH[h]) return SITE_WIDTH[h];
    for (var k in SITE_WIDTH) {
      if (SITE_WIDTH.hasOwnProperty(k) && h.indexOf(k) >= 0) return SITE_WIDTH[k];
    }
    return CFG.WIDTH;
  }
  var CARD = siteCard(), PAD = CFG.PAD, W = CARD - PAD * 2;  // 卡片总宽（微信 600 / 其他 620），正文可用宽 = 总宽-68
  var LONG = CFG.LONG, TEXT_MIN = 20;

  function vw() { return document.documentElement.clientWidth; }
  function nText(el) { return (el.innerText || '').replace(/\s+/g, ''); }
  function textLen(el) { return nText(el).length; }
  function hide(el) {
    if (!el || el.nodeType !== 1 || el.hasAttribute('data-cr-hide')) return 0;
    el.setAttribute('data-cr-hide', ''); return 1;
  }
  function junkRe() { return new RegExp(CFG.JUNK_WORDS); }

  // 置顶/置底类工具白名单：这类按钮是 position:fixed 浮层，不能被当成干扰层隐藏
  var STICKY_RE = /置顶|置底|back\s*to\s*top|scroll\s*to\s*top|go\s*to\s*top|back\s*to\s*bottom|scroll\s*to\s*bottom/i;
  function isStickyTool(el) {
    if (!el || el.nodeType !== 1) return false;
    function hit(n) {
      var t = (n.getAttribute('title') || '') + ' ' + (n.getAttribute('aria-label') || '');
      return STICKY_RE.test(t);
    }
    if (hit(el)) return true;
    var c = el.querySelectorAll('button,a,[title],[aria-label]');
    for (var i = 0; i < c.length; i++) if (hit(c[i])) return true;
    return false;
  }
  function restoreStickyTools() {
    var sel = '[title*="置顶"],[title*="置底"],[aria-label*="置顶"],[aria-label*="置底"]';
    var cands = document.querySelectorAll('[data-cr-hide] ' + sel + ',[data-cr-hide]' + sel);
    for (var i = 0; i < cands.length; i++) {
      if (!STICKY_RE.test((cands[i].getAttribute('title') || '') + ' ' + (cands[i].getAttribute('aria-label') || ''))) continue;
      var p = cands[i];
      while (p && p !== document.body) {
        if (p.hasAttribute && p.hasAttribute('data-cr-hide')) p.removeAttribute('data-cr-hide');
        p = p.parentElement;
      }
    }
  }

  // 记录改过的行内样式，关闭开关时逐条还原
  var TOUCHED = [];
  function sp(el, prop, val) {
    if (!el || !el.style) return;
    el.style.setProperty(prop, val, 'important');
    for (var i = 0; i < TOUCHED.length; i++) {
      if (TOUCHED[i].el === el) {
        if (TOUCHED[i].props.indexOf(prop) < 0) TOUCHED[i].props.push(prop);
        return;
      }
    }
    TOUCHED.push({ el: el, props: [prop] });
  }

  var CSS = [
    'html[data-cr-read] body{background:' + CFG.BG + '!important;margin:0!important;padding:0!important;}',
    '[data-cr-col]{box-sizing:border-box!important;width:min(' + CARD + 'px,96vw)!important;',
    'max-width:min(' + CARD + 'px,96vw)!important;margin-left:auto!important;margin-right:auto!important;',
    'margin-top:24px!important;margin-bottom:48px!important;padding:' + CFG.PAD_Y + 'px ' + PAD + 'px!important;',
    'background:' + CFG.CARD_BG + '!important;border-radius:' + CFG.RADIUS + 'px!important;',
    'box-shadow:0 1px 2px rgba(0,0,0,.04),0 10px 30px rgba(0,0,0,.06)!important;}',
    '[data-cr-col] img{max-width:100%!important;height:auto!important;border-radius:6px;}',
    '[data-cr-col] video,[data-cr-col] table,[data-cr-col] iframe,[data-cr-col] embed,[data-cr-col] object{max-width:100%!important;}',
    // 视频型文章（如小众软件）的内嵌播放器/固定宽块不得撑破卡片
    '[data-cr-col] iframe,[data-cr-col] video{max-width:100%!important;width:100%!important;height:auto!important;}',
    '[data-cr-col] div,[data-cr-col] section,[data-cr-col] figure{max-width:100%!important;box-sizing:border-box!important;}',
    '[data-cr]{width:min(' + W + 'px,92vw)!important;max-width:min(' + W + 'px,92vw)!important;',
    'margin-left:auto!important;margin-right:auto!important;box-sizing:border-box!important;}',
    '[data-cr-hide]{display:none!important;}',
    'img[data-cr-img]{cursor:zoom-in!important;}',
    '#cr-mask{position:fixed;left:0;top:0;right:0;bottom:0;background:rgba(0,0,0,.88);z-index:2147483646;',
    'display:flex;align-items:center;justify-content:center;cursor:zoom-out;}',
    '#cr-mask img{max-width:92vw;max-height:92vh;border-radius:4px;}',
    '#cr-badge{position:fixed;left:8px;bottom:8px;z-index:2147483645;background:rgba(0,0,0,.82);color:#fff;',
    'font:11px/1.45 monospace;padding:4px 6px;border-radius:4px;pointer-events:none;white-space:pre;',
    'max-width:96vw;max-height:60vh;overflow:hidden;}'
  ].join('');

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID; s.textContent = CSS;
    (document.head || document.documentElement).appendChild(s);
  }

  // ---------- 找正文（纯几何/语义，不写死类名）----------
  function isLeaf(el) {
    return !el.querySelector('div,p,section,article,ul,ol,li,figure,table,h1,h2,h3,h4,h5,h6,blockquote');
  }
  function isJunk(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.tagName === 'VIDEO') return true;
    if (el.querySelector('video')) return true;
    var t = nText(el);
    if (t.length >= 150) return false;
    if (el.querySelector('p')) return false;
    var links = el.querySelectorAll('a[href*="/video/"],a[href*="/article/"],a[href*="/post/"],a[href*="/news/"],a[href*="/p/"]');
    if (links.length >= 2) return true;
    if (/\d+\s*万?\s*(次)?播放|播放\s*\d+|评论\s*\d+/.test(t) && t.length < 120) return true;
    if (junkRe().test(t) && t.length < 80) return true;
    return false;
  }
  function longBlocks(min) {
    var out = [];
    var nodes = document.body.querySelectorAll('p,div,li,h1,h2,h3,h4,h5,h6,blockquote,span,section,article,figcaption');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.closest('[data-cr-hide]')) continue;
      if (!isLeaf(el)) continue;
      if (el.getBoundingClientRect().width < 150) continue;
      if (textLen(el) < min) continue;
      if (isJunk(el)) continue;
      out.push(el);
    }
    return out;
  }
  function lca(list) {
    if (!list.length) return null;
    if (list.length === 1) return list[0].parentElement || null;
    var a = list[0];
    for (var i = 1; i < list.length; i++) {
      var b = list[i];
      while (a && !a.contains(b)) a = a.parentElement;
      if (!a) return null;
    }
    return a;
  }
  function findHost() {
    // 已知站点：正文容器用精确选择器锁定，避免几何法在视频型/复杂布局页漏判
    var rule = siteRule();
    if (rule && rule.content) {
      var exact = document.querySelectorAll(rule.content);
      var best = null, bestLen = 0;
      for (var e = 0; e < exact.length; e++) {
        var el = exact[e];
        var len = textLen(el);
        if (len > bestLen) { bestLen = len; best = el; }
      }
      if (best && bestLen >= 20) return best;
    }
    var blocks = longBlocks(LONG);
    if (!blocks.length) blocks = longBlocks(40);
    if (!blocks.length) blocks = longBlocks(TEXT_MIN);
    if (!blocks.length) return null;
    var host = lca(blocks);
    if (!host) return null;
    if (blocks.length > 1) {
      var longLen = 0;
      for (var i = 0; i < blocks.length; i++) longLen += textLen(blocks[i]);
      if (textLen(host) > longLen * 2.2 + 400) {
        blocks.sort(function (a, b) { return textLen(b) - textLen(a); });
        host = blocks[0].parentElement || host;
      }
    }
    return host;
  }
  function hasSideCol(parent, main) {
    var kids = parent.children;
    for (var i = 0; i < kids.length; i++) {
      if (kids[i] === main || kids[i].contains(main)) continue;
      var r = kids[i].getBoundingClientRect();
      if (r.width >= 120 && r.height >= 120) return true;
    }
    return false;
  }
  function findCol(host) {
    var hw = host.getBoundingClientRect().width || 700;
    var limit = Math.min(1150, Math.max(hw + 100, 720));
    var col = host, el = host;
    while (el && el !== document.body) {
      var w = el.getBoundingClientRect().width;
      if (w > limit) break;
      col = el; el = el.parentElement;
    }
    return col;
  }

  // ---------- 清理 ----------
  function hideJunk(col) {
    var n = 0;
    var nodes = col.querySelectorAll('div,section,ul,ol,li,figure,aside');
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].closest('[data-cr-hide]')) continue;
      if (!isJunk(nodes[i])) continue;
      n += hide(nodes[i]);
    }
    return n;
  }
  function hideSite(col) {
    var sels = CFG.SITE_HIDE ? [CFG.SITE_HIDE] : [];
    var rule = siteRule();
    if (rule && rule.hide) sels.push(rule.hide);
    if (!sels.length) return 0;
    var n = 0;
    var nodes = document.querySelectorAll(sels.join(','));
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el === col || el.contains(col)) continue;  // 别把正文容器自己藏了
      n += hide(el);
    }
    return n;
  }
  function hideChrome(col) {
    var n = 0, i, el, r;
    var cr = col.getBoundingClientRect();
    var tags = document.querySelectorAll('header,nav,footer,aside');
    for (i = 0; i < tags.length; i++) {
      el = tags[i];
      if (el.contains(col) || col.contains(el)) continue;
      r = el.getBoundingClientRect();
      if (r.width < 40 || r.height < 10) continue;
      n += hide(el);
    }
    // fixed/sticky 浮层：排除脚本自建的 cr-* 元素（面板/遮罩/角标）
    var all = document.body.getElementsByTagName('*');
    for (i = 0; i < all.length; i++) {
      el = all[i];
      if (el.hasAttribute('data-cr-hide')) continue;
      if (el.contains(col) || col.contains(el)) continue;
      if (el.id && el.id.indexOf('cr-') === 0) continue;
      if (isStickyTool(el)) continue;  // 置顶/置底工具白名单，保持可见可用
      var cs;
      try { cs = getComputedStyle(el); } catch (e) { continue; }
      if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
      r = el.getBoundingClientRect();
      if (r.width < 30 || r.height < 12) continue;
      n += hide(el);
    }
    // 贴顶导航条
    var tops = document.body.querySelectorAll('div,section,ul');
    for (i = 0; i < tops.length; i++) {
      el = tops[i];
      if (el.hasAttribute('data-cr-hide') || el.contains(col) || col.contains(el)) continue;
      if (el.id && el.id.indexOf('cr-') === 0) continue;
      if (isStickyTool(el)) continue;  // 置顶/置底工具白名单
      r = el.getBoundingClientRect();
      if (r.top > 4 || r.height > 150 || r.width < 300) continue;
      if (r.top + r.height > cr.top) continue;
      if (el.querySelectorAll('a').length >= 2 || el.querySelector('input,button')) n += hide(el);
    }
    // 正文左右侧栏
    var sides = document.body.querySelectorAll('div,aside,section');
    for (i = 0; i < sides.length; i++) {
      el = sides[i];
      if (el.hasAttribute('data-cr-hide') || el.contains(col) || col.contains(el)) continue;
      if (el.id && el.id.indexOf('cr-') === 0) continue;
      if (isStickyTool(el)) continue;  // 置顶/置底工具白名单
      r = el.getBoundingClientRect();
      if (r.width < 120 || r.height < 60) continue;
      if (r.right <= cr.left + 8 || r.left >= cr.right - 8) n += hide(el);
    }
    return n;
  }
  function keepAsContent(el) {
    var blocks = el.querySelectorAll('p,div');
    for (var i = 0; i < blocks.length; i++) {
      if (isLeaf(blocks[i]) && textLen(blocks[i]) >= LONG) return true;
    }
    return false;
  }
  function cutBelow(host, col) {
    var n = 0, cur = host;
    while (cur && cur.parentElement && cur !== col.parentElement) {
      var p = cur.parentElement;
      var kids = [].slice.call(p.children);
      var after = false;
      for (var k = 0; k < kids.length; k++) {
        var sib = kids[k];
        if (sib === cur) { after = true; continue; }
        if (!after || sib.hasAttribute('data-cr-hide')) continue;
        if (isStickyTool(sib)) continue;  // 置顶/置底工具白名单
        if (keepAsContent(sib)) continue;
        n += hide(sib);
      }
      cur = p;
    }
    return n;
  }

  // ---------- 版式 ----------
  function layout(col, host) {
    var el = host;
    while (el && el !== col) {
      sp(el, 'width', '100%'); sp(el, 'max-width', '100%');
      sp(el, 'margin-left', '0'); sp(el, 'margin-right', '0');
      sp(el, 'box-sizing', 'border-box');
      el = el.parentElement;
    }
    el = col.parentElement;
    while (el && el !== document.documentElement) {
      var cs = getComputedStyle(el);
      if (cs.position !== 'fixed' && cs.position !== 'sticky') {
        sp(el, 'display', 'block'); sp(el, 'width', '100%'); sp(el, 'max-width', 'none');
        sp(el, 'margin-left', '0'); sp(el, 'margin-right', '0');
        sp(el, 'padding-left', '0'); sp(el, 'padding-right', '0'); sp(el, 'transform', 'none');
      }
      el = el.parentElement;
    }
  }
  function centerCol(col) {
    col.style.removeProperty('left');
    var r = col.getBoundingClientRect();
    var dx = Math.round((vw() - r.width) / 2 - r.left);
    if (Math.abs(dx) <= 1) return 0;
    sp(col, 'position', 'relative'); sp(col, 'left', dx + 'px');
    r = col.getBoundingClientRect();
    var err = Math.round(r.left - (vw() - r.width) / 2);
    if (Math.abs(err) > 2) {
      col.style.removeProperty('left');
      r = col.getBoundingClientRect();
      sp(col, 'margin-left', Math.round((vw() - r.width) / 2) + 'px');
      sp(col, 'margin-right', '0');
      r = col.getBoundingClientRect();
      err = Math.round(r.left - (vw() - r.width) / 2);
    }
    return err;
  }
  function tidyText(host) {
    var n = 0;
    var nodes = host.querySelectorAll('p,li,blockquote,div,span,h1,h2,h3,h4,h5,h6');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (!isLeaf(el)) continue;
      var txt = nText(el), len = txt.length;
      if (len < 6 || (el.getBoundingClientRect().width || 0) < 150) continue;
      if (/^[\-—=*~_·.]{4,}$/.test(txt)) {
        sp(el, 'font-size', '12px'); sp(el, 'line-height', '18px');
        sp(el, 'margin-top', '14px'); sp(el, 'margin-bottom', '14px'); sp(el, 'color', '#b9b9b9');
        continue;
      }
      if (!el.hasAttribute('data-cr-fs')) {
        var cs = getComputedStyle(el);
        var fs = parseFloat(cs.fontSize), lh = parseFloat(cs.lineHeight);
        if (!fs) continue;
        el.setAttribute('data-cr-fs', fs); el.setAttribute('data-cr-lh', lh || '');
      }
      var f = parseFloat(el.getAttribute('data-cr-fs'));
      var l = parseFloat(el.getAttribute('data-cr-lh'));
      if (!f) continue;
      var nf = f * CFG.FONT_RATIO;
      var isHead = /^h[1-6]$/i.test(el.tagName) ||
        /^[一二三四五六七八九十百]+[、.．]\s*\S/.test(txt) ||
        /^\d{1,2}[、.．]\s*\S/.test(txt) ||
        /^（[一二三四五六七八九十\d]+）/.test(txt);
      if (isHead && len <= 40) {
        sp(el, 'font-size', Math.round(nf) + 'px'); sp(el, 'line-height', Math.round(nf * 1.5) + 'px');
        sp(el, 'font-weight', '700'); sp(el, 'margin-top', '16px'); sp(el, 'margin-bottom', '6px');
        n++; continue;
      }
      sp(el, 'font-size', nf.toFixed(1) + 'px');
      var want = Math.round(nf * CFG.LINE_HEIGHT);
      var keep = l ? Math.round(l * CFG.FONT_RATIO) : 0;
      sp(el, 'line-height', Math.max(want, keep) + 'px');
      n++;
      if (CFG.PARA_GAP) sp(el, 'margin-bottom', CFG.PARA_GAP + 'px');
    }
    return n;
  }
  function markImages(col) {
    var imgs = col.querySelectorAll('img');
    var target = Math.round(Math.min(col.getBoundingClientRect().width || W, W) * (CFG.IMG_SHRINK || 1));
    for (var i = 0; i < imgs.length; i++) {
      var img = imgs[i];
      if (img.closest('[data-cr-hide]')) continue;
      var r = img.getBoundingClientRect();
      if (r.width < 180 || r.height < 80) continue;
      img.setAttribute('data-cr-img', '');
      if (CFG.IMG_GAP) {
        sp(img, 'display', 'block');
        sp(img, 'margin-top', CFG.IMG_GAP + 'px'); sp(img, 'margin-bottom', CFG.IMG_GAP + 'px');
        sp(img, 'margin-left', 'auto'); sp(img, 'margin-right', 'auto');
      }
      if (CFG.IMG_SHRINK && img.naturalWidth > target && r.width > target) {
        sp(img, 'width', target + 'px'); sp(img, 'max-width', target + 'px'); sp(img, 'height', 'auto');
        sp(img, 'display', 'block'); sp(img, 'margin-left', 'auto'); sp(img, 'margin-right', 'auto');
      }
    }
  }

  // ---------- 主流程 ----------
  // host/col 一次认定就锁住，避免每轮重跑一层层往上飘
  var CACHE = { href: '', host: null, col: null };
  function resolve() {
    if (CACHE.href === location.pathname && CACHE.col && CACHE.col.isConnected && CACHE.host && CACHE.host.isConnected) return CACHE;
    var h = findHost();
    if (!h) return null;
    CACHE = { href: location.pathname, host: h, col: findCol(h) };
    return CACHE;
  }
  function applyRead() {
    var got = resolve();
    if (!got || !got.col) return null;
    var host = got.host, col = got.col;
    col.setAttribute('data-cr-col', '');
    document.documentElement.setAttribute('data-cr-read', '');
    var hidden = 0;
    hidden += hideJunk(col); hidden += hideSite(col); hidden += hideChrome(col); hidden += cutBelow(host, col);
    layout(col, host);
    var cw = Math.min(CARD, Math.round(vw() * 0.96));
    sp(col, 'width', cw + 'px'); sp(col, 'max-width', cw + 'px');
    sp(col, 'min-width', '0'); sp(col, 'display', 'block');
    var lined = tidyText(host);
    markImages(col);
    var err = centerCol(col);
    var r = col.getBoundingClientRect();
    return '万卷清读 | ' + hostName() + ' | vw ' + vw() +
      ' | 卡 ' + Math.round(r.width) + ' L' + Math.round(r.left) + ' 偏移' + err +
      ' | 藏 ' + hidden + ' | 版式 ' + lined;
  }
  // ---------- 仅居中模式（V2EX 等）：只改宽度+居中，其他样式一律不碰 ----------
  function findCenterTarget() {
    // V2EX 首页/主题页的主容器都是 #Wrapper（内部 #Main 为其子元素）；直接压 #Wrapper 即可整站生效
    var sels = ['#Wrapper', 'main', '#main', '.main', '#Main'];
    for (var s = 0; s < sels.length; s++) {
      var nodes = document.querySelectorAll(sels[s]);
      var best = null, bestW = 0;
      for (var i = 0; i < nodes.length; i++) {
        var w = nodes[i].getBoundingClientRect().width;
        if (w > bestW) { bestW = w; best = nodes[i]; }
      }
      if (best && bestW >= vw() * 0.45) return best;
    }
    // 兜底：取 body 下最宽、且包含大部分文本的直接子元素
    var kids = document.body.children, pick = null, pickW = 0;
    for (var k = 0; k < kids.length; k++) {
      if (kids[k].id && kids[k].id.indexOf('cr-') === 0) continue;
      var r = kids[k].getBoundingClientRect();
      if (r.width > pickW && r.height > 100) { pickW = r.width; pick = kids[k]; }
    }
    return pick;
  }
  function applyCenterOnly(w) {
    // 仅当检测到旧版本套的白卡残留时，清理一次（避免每轮清理导致闪烁）
    if (document.querySelector('[data-cr-col]')) resetAll();
    var t = findCenterTarget();
    if (!t) return null;
    // 外层撑满，主体限宽居中；不动任何字体/颜色/背景/圆角/内边距
    var p = t.parentElement;
    if (p && p !== document.body) {
      sp(p, 'width', '100%'); sp(p, 'max-width', 'none');
      sp(p, 'margin-left', '0'); sp(p, 'margin-right', '0');
      sp(p, 'padding-left', '0'); sp(p, 'padding-right', '0');
    }
    sp(t, 'width', w + 'px'); sp(t, 'max-width', '96vw');
    sp(t, 'margin-left', 'auto'); sp(t, 'margin-right', 'auto');
    sp(t, 'float', 'none'); sp(t, 'box-sizing', 'border-box');
    t.setAttribute('data-cr-cw', '');
    var r = t.getBoundingClientRect();
    var dx = Math.round((vw() - r.width) / 2 - r.left);
    if (Math.abs(dx) > 2) {
      sp(t, 'position', 'relative'); sp(t, 'left', dx + 'px');
    }
    r = t.getBoundingClientRect();
    return '万卷清读 | ' + hostName() + ' | 仅居中 ' + Math.round(r.width) + 'px L' + Math.round(r.left);
  }

  function hostName() { return host().slice(0, 22); }
  function badge(msg) {
    if (location.href.indexOf(CFG.DEBUG_PARAM) < 0) {
      var old = document.getElementById('cr-badge');
      if (old) old.textContent = '';
      return;
    }
    var b = document.getElementById('cr-badge');
    if (!b) { b = document.createElement('div'); b.id = 'cr-badge'; document.body.appendChild(b); }
    b.textContent = msg;
    if (document.title.indexOf('cleanread|') !== 0) document.title = 'cleanread| ' + msg;
  }
  function apply() {
    if (!isOn() || !document.body) return;
    ensureStyle();
    restoreStickyTools();  // 解除旧版本可能误加的置顶/置底隐藏标记
    // 进度条防复活：清掉历史遗留节点
    var oldBar = document.getElementById('cr-progress');
    if (!CFG.PROGRESS && oldBar && oldBar.parentNode) oldBar.parentNode.removeChild(oldBar);
    var msg;
    var only = centerOnlyWidth();
    try { msg = only ? applyCenterOnly(only) : applyRead(); }
    catch (e) { msg = '万卷清读 | 出错 ' + e.message; }
    badge(msg || (only ? '万卷清读 | 未找到主容器' : '万卷清读 | 未找到正文（此页可能不是文章页）'));
  }

  // ---------- 点图放大 ----------
  function closeMask() {
    var m = document.getElementById('cr-mask');
    if (!m) return;
    m.style.display = 'none'; m.innerHTML = '';
  }
  function getMask() {
    var m = document.getElementById('cr-mask');
    if (m) return m;
    m = document.createElement('div'); m.id = 'cr-mask';
    m.style.display = 'none'; m.addEventListener('click', closeMask);
    document.body.appendChild(m);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeMask(); });
    return m;
  }
  document.addEventListener('click', function (e) {
    if (!isOn()) return;
    var t = e.target;
    if (!t || !t.closest) return;
    var img = t.closest('img[data-cr-img]');
    if (!img) return;
    e.preventDefault(); e.stopPropagation();
    var m = getMask();
    var big = document.createElement('img');
    big.src = img.currentSrc || img.src;
    m.innerHTML = ''; m.appendChild(big); m.style.display = 'flex';
  }, true);

  // ---------- 还原 ----------
  function resetAll() {
    var i, nodes;
    nodes = document.querySelectorAll('[data-cr],[data-cr-col]');
    for (i = 0; i < nodes.length; i++) {
      nodes[i].removeAttribute('data-cr'); nodes[i].removeAttribute('data-cr-col');
    }
    nodes = document.querySelectorAll('[data-cr-hide],[data-cr-rail],[data-cr-cw]');
    for (i = 0; i < nodes.length; i++) {
      nodes[i].removeAttribute('data-cr-hide'); nodes[i].removeAttribute('data-cr-rail');
      nodes[i].removeAttribute('data-cr-cw');
    }
    nodes = document.querySelectorAll('[data-cr-fs]');
    for (i = 0; i < nodes.length; i++) {
      nodes[i].removeAttribute('data-cr-fs'); nodes[i].removeAttribute('data-cr-lh');
    }
    nodes = document.querySelectorAll('[data-cr-img]');
    for (i = 0; i < nodes.length; i++) nodes[i].removeAttribute('data-cr-img');
    for (i = 0; i < TOUCHED.length; i++) {
      var t = TOUCHED[i];
      if (!t.el || !t.el.style) continue;
      for (var j = 0; j < t.props.length; j++) t.el.style.removeProperty(t.props[j]);
    }
    TOUCHED = [];
    CACHE = { href: '', host: null, col: null };
    document.documentElement.removeAttribute('data-cr-read');
    var old = document.getElementById('cr-badge');
    if (old) old.textContent = '';
  }

  // ---------- 调度 ----------
  var lastRun = 0;
  function run() { lastRun = Date.now(); try { apply(); } catch (err) {} }
  var pending = 0;
  function schedule(delay) {
    if (pending) clearTimeout(pending);
    pending = setTimeout(function () { pending = 0; run(); }, delay || 260);
  }
  var lastHref = location.href;
  function watchUrl() {
    if (location.href === lastHref) return;
    lastHref = location.href;
    resetAll(); setTimeout(run, 500); setTimeout(run, 1400);
  }
  var lastVW = vw(), lastDPR = window.devicePixelRatio || 1;
  function checkViewport() {
    var w = vw(), d = window.devicePixelRatio || 1;
    if (w === lastVW && d === lastDPR) return;
    lastVW = w; lastDPR = d; schedule(60);
  }
  function startWatch() {
    if (startWatch.done) return;
    startWatch.done = true;
    new MutationObserver(function () {
      if (Date.now() - lastRun < 700) return;
      schedule(400);
    }).observe(document.body, { childList: true, subtree: true });
    setInterval(watchUrl, 800);
    setInterval(checkViewport, 300);
    window.addEventListener('resize', function () {
      lastVW = vw(); lastDPR = window.devicePixelRatio || 1; schedule(60);
    });
    if (window.ResizeObserver) new ResizeObserver(checkViewport).observe(document.documentElement);
  }

  // ==================== 菜单 + 管理面板 ====================
  function toggleSite(h) {
    h = h || host();
    var v = !isOn(h);
    setOn(h, v);
    if (h === host()) {
      if (v) { ensureStyle(); startWatch(); run(); setTimeout(run, 900); setTimeout(run, 2400); }
      else { resetAll(); }
    }
    updateMenu(); renderPanel();
  }

  function updateMenu() {
    try {
      if (MENU_TOGGLE != null) GM_unregisterMenuCommand(MENU_TOGGLE);
      if (MENU_PANEL != null) GM_unregisterMenuCommand(MENU_PANEL);
    } catch (e) {}
    var on = isOn();
    MENU_TOGGLE = GM_registerMenuCommand(
      (on ? '✅' : '❌') + ' [' + host() + '] 清读' + (on ? '已开启（点击关闭）' : '未开启（点击开启）'),
      function () { toggleSite(); }
    );
    MENU_PANEL = GM_registerMenuCommand('⚙️ 打开站点管理面板', function () { openPanel(); });
  }

  function enabledSites() {
    var out = [];
    try {
      var vals = GM_listValues();
      for (var i = 0; i < vals.length; i++) {
        if (vals[i].indexOf(PFX) === 0 && GM_getValue(vals[i], false)) out.push(vals[i].slice(PFX.length));
      }
    } catch (e) {}
    return out.sort();
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function openPanel() {
    var p = document.getElementById(PANEL_ID);
    if (p) { p.style.display = p.style.display === 'none' ? 'block' : 'none'; if (p.style.display === 'block') renderPanel(); return; }
    p = document.createElement('div');
    p.id = PANEL_ID;
    p.style.cssText = 'position:fixed;right:16px;top:16px;z-index:2147483647;width:320px;max-height:80vh;overflow:auto;' +
      'background:#fff;color:#222;border-radius:12px;box-shadow:0 8px 32px rgba(0,0,0,.22);' +
      'font:13px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;';
    document.body.appendChild(p);
    renderPanel();
  }
  function renderPanel() {
    var p = document.getElementById(PANEL_ID);
    if (!p) return;
    var on = isOn();
    var sites = enabledSites();
    var html = '<div style="padding:14px 16px;border-bottom:1px solid #eee;display:flex;align-items:center;justify-content:space-between;">' +
      '<b style="font-size:14px;">📖 万卷清读 · 站点管理</b>' +
      '<button data-a="close" style="border:0;background:none;font-size:18px;cursor:pointer;color:#888;">×</button></div>' +
      '<div style="padding:12px 16px;">' +
      '<div style="color:#666;margin-bottom:8px;">当前站点</div>' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;background:#f7f8fa;border-radius:8px;">' +
      '<span style="word-break:break-all;">' + esc(host()) + '</span>' +
      '<button data-a="toggle" data-h="' + esc(host()) + '" style="flex:none;border:0;border-radius:6px;padding:5px 10px;cursor:pointer;color:#fff;background:' + (on ? '#e5484d' : '#2f9e44') + ';">' + (on ? '已开启·关闭' : '未开启·启用') + '</button></div>' +
      '<div style="color:#666;margin:14px 0 8px;">已启用站点（' + sites.length + '）</div>';
    if (!sites.length) {
      html += '<div style="color:#999;font-size:12px;padding:6px 0;">暂无。默认全部关闭，需逐个站点开启。</div>';
    } else {
      html += '<div style="max-height:220px;overflow:auto;">';
      for (var i = 0; i < sites.length; i++) {
        html += '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 0;border-bottom:1px dashed #eee;">' +
          '<span style="word-break:break-all;font-size:12px;">' + esc(sites[i]) + '</span>' +
          '<button data-a="toggle" data-h="' + esc(sites[i]) + '" style="flex:none;border:0;background:none;color:#e5484d;cursor:pointer;font-size:12px;">关闭</button></div>';
      }
      html += '</div>';
    }
    html += '<div style="margin-top:14px;color:#999;font-size:11px;line-height:1.5;">设置按域名分别记忆。开启后正文自动变为 ' + CARD + 'px 居中白卡并清除干扰（微信 600px）；V2EX 仅居中 620px、不改其他样式；关闭即恢复原样。</div></div>';
    p.innerHTML = html;
  }
  document.addEventListener('click', function (e) {
    var p = document.getElementById(PANEL_ID);
    if (!p || !e.target || !e.target.closest) return;
    var btn = e.target.closest('button[data-a]');
    if (!btn || !p.contains(btn)) return;
    e.preventDefault(); e.stopPropagation();
    var a = btn.getAttribute('data-a');
    if (a === 'close') { p.style.display = 'none'; }
    else if (a === 'toggle') { toggleSite(btn.getAttribute('data-h')); }
  }, true);

  // ---------- 初始化 ----------
  function init() {
    updateMenu();
    if (isOn()) {
      ensureStyle(); startWatch();
      run(); setTimeout(run, 900); setTimeout(run, 2400);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();// ==UserScript==
// @name         万卷清读-猹王
// @namespace    http://tampermonkey.net/
// @version      1.0.5
// @description  通用型清爽阅读：把任意网站的正文压成一列居中白卡，清除导航/侧栏/广告/推荐/评论，行距优化，点图放大。按域名独立开关、默认全部关闭，在油猴菜单或页面内管理面板里单独开启。不显示阅读进度条。
// @author       猹王
// @match        *://*/*
// @updateURL    https://raw.githubusercontent.com/Fcgushu/userscripts/main/universal-clean-reader.user.js
// @downloadURL  https://raw.githubusercontent.com/Fcgushu/userscripts/main/universal-clean-reader.user.js
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_listValues
// @run-at       document-idle
// @noframes
// ==/UserScript==

(function () {
  'use strict';

  // ==================== 站点开关：按域名独立记忆，默认关闭 ====================
  var PFX = 'wjqd_site_';            // GM 存储键前缀
  var PANEL_ID = 'cr-panel';         // 管理面板（cr- 前缀，引擎清理时会自动排除）
  var STYLE_ID = 'cr-style';
  var MENU_TOGGLE = null, MENU_PANEL = null;

  function host() { return location.hostname || 'unknown'; }
  function skey(h) { return PFX + (h || host()); }
  function isOn(h) { try { return !!GM_getValue(skey(h), false); } catch (e) { return false; } }
  function setOn(h, v) { try { GM_setValue(skey(h), !!v); } catch (e) {} }

  // ==================== 引擎参数区（通用，勿按单站写死类名）====================
  var CFG = {
    WIDTH: 620,             // 白卡【总宽度】固定 620px（含左右内边距）
    PAD: 34,
    BG: '#f4f5f7',
    CARD_BG: '#ffffff',
    RADIUS: 14,
    FONT_RATIO: 1,          // 保持站点原字号
    LINE_HEIGHT: 1.9,       // 正文行高倍数
    PARA_GAP: 20,           // 正文段落间距
    IMG_GAP: 32,            // 正文图片上下留白
    PAD_Y: 44,              // 白卡上下内边距
    IMG_SHRINK: 0,          // 0=不缩图
    IMG_ZOOM: true,         // 点图放大
    PROGRESS: false,        // 固定要求：不显示进度条
    LONG: 100,              // 判定正文的字数门槛
    DEBUG_PARAM: 'cleanread',
    // 通用杂项字样：汇集常见推荐/评论/App 引导
    JUNK_WORDS: '相关推荐|相关阅读|推荐阅读|热门推荐|为你推荐|猜你喜欢|查看更多|热门评论|全部评论|发表评论|条评论|人参与|去首页|扫码下载|扫码关注|继续阅读|展开全文|延伸阅读|相关新闻|相关报道|最新消息|阅读更多|读更多|长按识别|微信扫一扫|打开APP|下载APP|打开App|下载App|声明：|版权声明|免责声明',
    // 通用广告/浮层选择器（各站通用，不写死正文容器）
    SITE_HIDE: 'astro-island[component-url*="Advertisement"],.catfish-google-ads,.dfp-ad,.dfp-ad-prestitial,.google-auto-placed,ins.adsbygoogle,iframe[src*="googlesyndication"],#MyPageOverlay,#postitial_holder'
  };
  // ================================================================

  // 已知站点的精确规则：content=正文容器（优先命中，避免几何法误判），hide=站点专属干扰块
  // 未列出的网站走通用几何法，所以脚本仍然是"通用型"，这里只是给已验证站点加保险
  var SITE_RULES = {
    'www.appinn.com': {
      content: '.entry-content, article.article .entry-content',
      hide: '.shareit,#sidebar,.appinn-article-like'
    },
    'pkmer.cn': {
      content: 'article#article, article.content, #article',
      hide: 'details.toc-mobile-container,.toc-toggle,.toc-mobile-header,ul.toc-root,#right-sidebar,#left-sidebar,astro-island[component-url*="TableOfContents"],.sidebar'
    },
    'mp.weixin.qq.com': {
      content: '#js_content',
      hide: ''
    },
    'www.ifanr.com': {
      content: '#entry-content, .article-content',
      hide: ''
    }
  };
  function siteRule() {
    var h = host();
    if (SITE_RULES[h]) return SITE_RULES[h];
    for (var k in SITE_RULES) {
      if (SITE_RULES.hasOwnProperty(k) && h.indexOf(k) >= 0) return SITE_RULES[k];
    }
    return null;
  }

  // 站点宽度例外：微信文章 600px，其余站点沿用 CFG.WIDTH（620px）
  var SITE_WIDTH = { 'mp.weixin.qq.com': 600 };
  function siteCard() {
    var h = host();
    if (SITE_WIDTH[h]) return SITE_WIDTH[h];
    for (var k in SITE_WIDTH) {
      if (SITE_WIDTH.hasOwnProperty(k) && h.indexOf(k) >= 0) return SITE_WIDTH[k];
    }
    return CFG.WIDTH;
  }
  var CARD = siteCard(), PAD = CFG.PAD, W = CARD - PAD * 2;  // 卡片总宽（微信 600，其他 620），正文可用宽 = 总宽-68
  var LONG = CFG.LONG, TEXT_MIN = 20;

  function vw() { return document.documentElement.clientWidth; }
  function nText(el) { return (el.innerText || '').replace(/\s+/g, ''); }
  function textLen(el) { return nText(el).length; }
  function hide(el) {
    if (!el || el.nodeType !== 1 || el.hasAttribute('data-cr-hide')) return 0;
    el.setAttribute('data-cr-hide', ''); return 1;
  }
  function junkRe() { return new RegExp(CFG.JUNK_WORDS); }

  // 记录改过的行内样式，关闭开关时逐条还原
  var TOUCHED = [];
  function sp(el, prop, val) {
    if (!el || !el.style) return;
    el.style.setProperty(prop, val, 'important');
    for (var i = 0; i < TOUCHED.length; i++) {
      if (TOUCHED[i].el === el) {
        if (TOUCHED[i].props.indexOf(prop) < 0) TOUCHED[i].props.push(prop);
        return;
      }
    }
    TOUCHED.push({ el: el, props: [prop] });
  }

  var CSS = [
    'html[data-cr-read] body{background:' + CFG.BG + '!important;margin:0!important;padding:0!important;}',
    '[data-cr-col]{box-sizing:border-box!important;width:min(' + CARD + 'px,96vw)!important;',
    'max-width:min(' + CARD + 'px,96vw)!important;margin-left:auto!important;margin-right:auto!important;',
    'margin-top:24px!important;margin-bottom:48px!important;padding:' + CFG.PAD_Y + 'px ' + PAD + 'px!important;',
    'background:' + CFG.CARD_BG + '!important;border-radius:' + CFG.RADIUS + 'px!important;',
    'box-shadow:0 1px 2px rgba(0,0,0,.04),0 10px 30px rgba(0,0,0,.06)!important;}',
    '[data-cr-col] img{max-width:100%!important;height:auto!important;border-radius:6px;}',
    '[data-cr-col] video,[data-cr-col] table,[data-cr-col] iframe,[data-cr-col] embed,[data-cr-col] object{max-width:100%!important;}',
    // 视频型文章（如小众软件）的内嵌播放器/固定宽块不得撑破卡片
    '[data-cr-col] iframe,[data-cr-col] video{max-width:100%!important;width:100%!important;height:auto!important;}',
    '[data-cr-col] div,[data-cr-col] section,[data-cr-col] figure{max-width:100%!important;box-sizing:border-box!important;}',
    '[data-cr]{width:min(' + W + 'px,92vw)!important;max-width:min(' + W + 'px,92vw)!important;',
    'margin-left:auto!important;margin-right:auto!important;box-sizing:border-box!important;}',
    '[data-cr-hide]{display:none!important;}',
    'img[data-cr-img]{cursor:zoom-in!important;}',
    '#cr-mask{position:fixed;left:0;top:0;right:0;bottom:0;background:rgba(0,0,0,.88);z-index:2147483646;',
    'display:flex;align-items:center;justify-content:center;cursor:zoom-out;}',
    '#cr-mask img{max-width:92vw;max-height:92vh;border-radius:4px;}',
    '#cr-badge{position:fixed;left:8px;bottom:8px;z-index:2147483645;background:rgba(0,0,0,.82);color:#fff;',
    'font:11px/1.45 monospace;padding:4px 6px;border-radius:4px;pointer-events:none;white-space:pre;',
    'max-width:96vw;max-height:60vh;overflow:hidden;}'
  ].join('');

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID; s.textContent = CSS;
    (document.head || document.documentElement).appendChild(s);
  }

  // ---------- 找正文（纯几何/语义，不写死类名）----------
  function isLeaf(el) {
    return !el.querySelector('div,p,section,article,ul,ol,li,figure,table,h1,h2,h3,h4,h5,h6,blockquote');
  }
  function isJunk(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.tagName === 'VIDEO') return true;
    if (el.querySelector('video')) return true;
    var t = nText(el);
    if (t.length >= 150) return false;
    if (el.querySelector('p')) return false;
    var links = el.querySelectorAll('a[href*="/video/"],a[href*="/article/"],a[href*="/post/"],a[href*="/news/"],a[href*="/p/"]');
    if (links.length >= 2) return true;
    if (/\d+\s*万?\s*(次)?播放|播放\s*\d+|评论\s*\d+/.test(t) && t.length < 120) return true;
    if (junkRe().test(t) && t.length < 80) return true;
    return false;
  }
  function longBlocks(min) {
    var out = [];
    var nodes = document.body.querySelectorAll('p,div,li,h1,h2,h3,h4,h5,h6,blockquote,span,section,article,figcaption');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.closest('[data-cr-hide]')) continue;
      if (!isLeaf(el)) continue;
      if (el.getBoundingClientRect().width < 150) continue;
      if (textLen(el) < min) continue;
      if (isJunk(el)) continue;
      out.push(el);
    }
    return out;
  }
  function lca(list) {
    if (!list.length) return null;
    if (list.length === 1) return list[0].parentElement || null;
    var a = list[0];
    for (var i = 1; i < list.length; i++) {
      var b = list[i];
      while (a && !a.contains(b)) a = a.parentElement;
      if (!a) return null;
    }
    return a;
  }
  function findHost() {
    // 已知站点：正文容器用精确选择器锁定，避免几何法在视频型/复杂布局页漏判
    var rule = siteRule();
    if (rule && rule.content) {
      var exact = document.querySelectorAll(rule.content);
      var best = null, bestLen = 0;
      for (var e = 0; e < exact.length; e++) {
        var el = exact[e];
        var len = textLen(el);
        if (len > bestLen) { bestLen = len; best = el; }
      }
      if (best && bestLen >= 20) return best;
    }
    var blocks = longBlocks(LONG);
    if (!blocks.length) blocks = longBlocks(40);
    if (!blocks.length) blocks = longBlocks(TEXT_MIN);
    if (!blocks.length) return null;
    var host = lca(blocks);
    if (!host) return null;
    if (blocks.length > 1) {
      var longLen = 0;
      for (var i = 0; i < blocks.length; i++) longLen += textLen(blocks[i]);
      if (textLen(host) > longLen * 2.2 + 400) {
        blocks.sort(function (a, b) { return textLen(b) - textLen(a); });
        host = blocks[0].parentElement || host;
      }
    }
    return host;
  }
  function hasSideCol(parent, main) {
    var kids = parent.children;
    for (var i = 0; i < kids.length; i++) {
      if (kids[i] === main || kids[i].contains(main)) continue;
      var r = kids[i].getBoundingClientRect();
      if (r.width >= 120 && r.height >= 120) return true;
    }
    return false;
  }
  function findCol(host) {
    var hw = host.getBoundingClientRect().width || 700;
    var limit = Math.min(1150, Math.max(hw + 100, 720));
    var col = host, el = host;
    while (el && el !== document.body) {
      var w = el.getBoundingClientRect().width;
      if (w > limit) break;
      col = el; el = el.parentElement;
    }
    return col;
  }

  // ---------- 清理 ----------
  function hideJunk(col) {
    var n = 0;
    var nodes = col.querySelectorAll('div,section,ul,ol,li,figure,aside');
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].closest('[data-cr-hide]')) continue;
      if (!isJunk(nodes[i])) continue;
      n += hide(nodes[i]);
    }
    return n;
  }
  function hideSite(col) {
    var sels = CFG.SITE_HIDE ? [CFG.SITE_HIDE] : [];
    var rule = siteRule();
    if (rule && rule.hide) sels.push(rule.hide);
    if (!sels.length) return 0;
    var n = 0;
    var nodes = document.querySelectorAll(sels.join(','));
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el === col || el.contains(col)) continue;  // 别把正文容器自己藏了
      n += hide(el);
    }
    return n;
  }
  function hideChrome(col) {
    var n = 0, i, el, r;
    var cr = col.getBoundingClientRect();
    var tags = document.querySelectorAll('header,nav,footer,aside');
    for (i = 0; i < tags.length; i++) {
      el = tags[i];
      if (el.contains(col) || col.contains(el)) continue;
      r = el.getBoundingClientRect();
      if (r.width < 40 || r.height < 10) continue;
      n += hide(el);
    }
    // fixed/sticky 浮层：排除脚本自建的 cr-* 元素（面板/遮罩/角标）
    var all = document.body.getElementsByTagName('*');
    for (i = 0; i < all.length; i++) {
      el = all[i];
      if (el.hasAttribute('data-cr-hide')) continue;
      if (el.contains(col) || col.contains(el)) continue;
      if (el.id && el.id.indexOf('cr-') === 0) continue;
      var cs;
      try { cs = getComputedStyle(el); } catch (e) { continue; }
      if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
      r = el.getBoundingClientRect();
      if (r.width < 30 || r.height < 12) continue;
      n += hide(el);
    }
    // 贴顶导航条
    var tops = document.body.querySelectorAll('div,section,ul');
    for (i = 0; i < tops.length; i++) {
      el = tops[i];
      if (el.hasAttribute('data-cr-hide') || el.contains(col) || col.contains(el)) continue;
      if (el.id && el.id.indexOf('cr-') === 0) continue;
      r = el.getBoundingClientRect();
      if (r.top > 4 || r.height > 150 || r.width < 300) continue;
      if (r.top + r.height > cr.top) continue;
      if (el.querySelectorAll('a').length >= 2 || el.querySelector('input,button')) n += hide(el);
    }
    // 正文左右侧栏
    var sides = document.body.querySelectorAll('div,aside,section');
    for (i = 0; i < sides.length; i++) {
      el = sides[i];
      if (el.hasAttribute('data-cr-hide') || el.contains(col) || col.contains(el)) continue;
      if (el.id && el.id.indexOf('cr-') === 0) continue;
      r = el.getBoundingClientRect();
      if (r.width < 120 || r.height < 60) continue;
      if (r.right <= cr.left + 8 || r.left >= cr.right - 8) n += hide(el);
    }
    return n;
  }
  function keepAsContent(el) {
    var blocks = el.querySelectorAll('p,div');
    for (var i = 0; i < blocks.length; i++) {
      if (isLeaf(blocks[i]) && textLen(blocks[i]) >= LONG) return true;
    }
    return false;
  }
  function cutBelow(host, col) {
    var n = 0, cur = host;
    while (cur && cur.parentElement && cur !== col.parentElement) {
      var p = cur.parentElement;
      var kids = [].slice.call(p.children);
      var after = false;
      for (var k = 0; k < kids.length; k++) {
        var sib = kids[k];
        if (sib === cur) { after = true; continue; }
        if (!after || sib.hasAttribute('data-cr-hide')) continue;
        if (keepAsContent(sib)) continue;
        n += hide(sib);
      }
      cur = p;
    }
    return n;
  }

  // ---------- 版式 ----------
  function layout(col, host) {
    var el = host;
    while (el && el !== col) {
      sp(el, 'width', '100%'); sp(el, 'max-width', '100%');
      sp(el, 'margin-left', '0'); sp(el, 'margin-right', '0');
      sp(el, 'box-sizing', 'border-box');
      el = el.parentElement;
    }
    el = col.parentElement;
    while (el && el !== document.documentElement) {
      var cs = getComputedStyle(el);
      if (cs.position !== 'fixed' && cs.position !== 'sticky') {
        sp(el, 'display', 'block'); sp(el, 'width', '100%'); sp(el, 'max-width', 'none');
        sp(el, 'margin-left', '0'); sp(el, 'margin-right', '0');
        sp(el, 'padding-left', '0'); sp(el, 'padding-right', '0'); sp(el, 'transform', 'none');
      }
      el = el.parentElement;
    }
  }
  function centerCol(col) {
    col.style.removeProperty('left');
    var r = col.getBoundingClientRect();
    var dx = Math.round((vw() - r.width) / 2 - r.left);
    if (Math.abs(dx) <= 1) return 0;
    sp(col, 'position', 'relative'); sp(col, 'left', dx + 'px');
    r = col.getBoundingClientRect();
    var err = Math.round(r.left - (vw() - r.width) / 2);
    if (Math.abs(err) > 2) {
      col.style.removeProperty('left');
      r = col.getBoundingClientRect();
      sp(col, 'margin-left', Math.round((vw() - r.width) / 2) + 'px');
      sp(col, 'margin-right', '0');
      r = col.getBoundingClientRect();
      err = Math.round(r.left - (vw() - r.width) / 2);
    }
    return err;
  }
  function tidyText(host) {
    var n = 0;
    var nodes = host.querySelectorAll('p,li,blockquote,div,span,h1,h2,h3,h4,h5,h6');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (!isLeaf(el)) continue;
      var txt = nText(el), len = txt.length;
      if (len < 6 || (el.getBoundingClientRect().width || 0) < 150) continue;
      if (/^[\-—=*~_·.]{4,}$/.test(txt)) {
        sp(el, 'font-size', '12px'); sp(el, 'line-height', '18px');
        sp(el, 'margin-top', '14px'); sp(el, 'margin-bottom', '14px'); sp(el, 'color', '#b9b9b9');
        continue;
      }
      if (!el.hasAttribute('data-cr-fs')) {
        var cs = getComputedStyle(el);
        var fs = parseFloat(cs.fontSize), lh = parseFloat(cs.lineHeight);
        if (!fs) continue;
        el.setAttribute('data-cr-fs', fs); el.setAttribute('data-cr-lh', lh || '');
      }
      var f = parseFloat(el.getAttribute('data-cr-fs'));
      var l = parseFloat(el.getAttribute('data-cr-lh'));
      if (!f) continue;
      var nf = f * CFG.FONT_RATIO;
      var isHead = /^h[1-6]$/i.test(el.tagName) ||
        /^[一二三四五六七八九十百]+[、.．]\s*\S/.test(txt) ||
        /^\d{1,2}[、.．]\s*\S/.test(txt) ||
        /^（[一二三四五六七八九十\d]+）/.test(txt);
      if (isHead && len <= 40) {
        sp(el, 'font-size', Math.round(nf) + 'px'); sp(el, 'line-height', Math.round(nf * 1.5) + 'px');
        sp(el, 'font-weight', '700'); sp(el, 'margin-top', '16px'); sp(el, 'margin-bottom', '6px');
        n++; continue;
      }
      sp(el, 'font-size', nf.toFixed(1) + 'px');
      var want = Math.round(nf * CFG.LINE_HEIGHT);
      var keep = l ? Math.round(l * CFG.FONT_RATIO) : 0;
      sp(el, 'line-height', Math.max(want, keep) + 'px');
      n++;
      if (CFG.PARA_GAP) sp(el, 'margin-bottom', CFG.PARA_GAP + 'px');
    }
    return n;
  }
  function markImages(col) {
    var imgs = col.querySelectorAll('img');
    var target = Math.round(Math.min(col.getBoundingClientRect().width || W, W) * (CFG.IMG_SHRINK || 1));
    for (var i = 0; i < imgs.length; i++) {
      var img = imgs[i];
      if (img.closest('[data-cr-hide]')) continue;
      var r = img.getBoundingClientRect();
      if (r.width < 180 || r.height < 80) continue;
      img.setAttribute('data-cr-img', '');
      if (CFG.IMG_GAP) {
        sp(img, 'display', 'block');
        sp(img, 'margin-top', CFG.IMG_GAP + 'px'); sp(img, 'margin-bottom', CFG.IMG_GAP + 'px');
        sp(img, 'margin-left', 'auto'); sp(img, 'margin-right', 'auto');
      }
      if (CFG.IMG_SHRINK && img.naturalWidth > target && r.width > target) {
        sp(img, 'width', target + 'px'); sp(img, 'max-width', target + 'px'); sp(img, 'height', 'auto');
        sp(img, 'display', 'block'); sp(img, 'margin-left', 'auto'); sp(img, 'margin-right', 'auto');
      }
    }
  }

  // ---------- 主流程 ----------
  // host/col 一次认定就锁住，避免每轮重跑一层层往上飘
  var CACHE = { href: '', host: null, col: null };
  function resolve() {
    if (CACHE.href === location.pathname && CACHE.col && CACHE.col.isConnected && CACHE.host && CACHE.host.isConnected) return CACHE;
    var h = findHost();
    if (!h) return null;
    CACHE = { href: location.pathname, host: h, col: findCol(h) };
    return CACHE;
  }
  function applyRead() {
    var got = resolve();
    if (!got || !got.col) return null;
    var host = got.host, col = got.col;
    col.setAttribute('data-cr-col', '');
    document.documentElement.setAttribute('data-cr-read', '');
    var hidden = 0;
    hidden += hideJunk(col); hidden += hideSite(col); hidden += hideChrome(col); hidden += cutBelow(host, col);
    layout(col, host);
    var cw = Math.min(CARD, Math.round(vw() * 0.96));
    sp(col, 'width', cw + 'px'); sp(col, 'max-width', cw + 'px');
    sp(col, 'min-width', '0'); sp(col, 'display', 'block');
    var lined = tidyText(host);
    markImages(col);
    var err = centerCol(col);
    var r = col.getBoundingClientRect();
    return '万卷清读 | ' + hostName() + ' | vw ' + vw() +
      ' | 卡 ' + Math.round(r.width) + ' L' + Math.round(r.left) + ' 偏移' + err +
      ' | 藏 ' + hidden + ' | 版式 ' + lined;
  }
  function hostName() { return host().slice(0, 22); }
  function badge(msg) {
    if (location.href.indexOf(CFG.DEBUG_PARAM) < 0) {
      var old = document.getElementById('cr-badge');
      if (old) old.textContent = '';
      return;
    }
    var b = document.getElementById('cr-badge');
    if (!b) { b = document.createElement('div'); b.id = 'cr-badge'; document.body.appendChild(b); }
    b.textContent = msg;
    if (document.title.indexOf('cleanread|') !== 0) document.title = 'cleanread| ' + msg;
  }
  function apply() {
    if (!isOn() || !document.body) return;
    ensureStyle();
    // 进度条防复活：清掉历史遗留节点
    var oldBar = document.getElementById('cr-progress');
    if (!CFG.PROGRESS && oldBar && oldBar.parentNode) oldBar.parentNode.removeChild(oldBar);
    var msg;
    try { msg = applyRead(); } catch (e) { msg = '万卷清读 | 出错 ' + e.message; }
    badge(msg || '万卷清读 | 未找到正文（此页可能不是文章页）');
  }

  // ---------- 点图放大 ----------
  function closeMask() {
    var m = document.getElementById('cr-mask');
    if (!m) return;
    m.style.display = 'none'; m.innerHTML = '';
  }
  function getMask() {
    var m = document.getElementById('cr-mask');
    if (m) return m;
    m = document.createElement('div'); m.id = 'cr-mask';
    m.style.display = 'none'; m.addEventListener('click', closeMask);
    document.body.appendChild(m);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeMask(); });
    return m;
  }
  document.addEventListener('click', function (e) {
    if (!isOn()) return;
    var t = e.target;
    if (!t || !t.closest) return;
    var img = t.closest('img[data-cr-img]');
    if (!img) return;
    e.preventDefault(); e.stopPropagation();
    var m = getMask();
    var big = document.createElement('img');
    big.src = img.currentSrc || img.src;
    m.innerHTML = ''; m.appendChild(big); m.style.display = 'flex';
  }, true);

  // ---------- 还原 ----------
  function resetAll() {
    var i, nodes;
    nodes = document.querySelectorAll('[data-cr],[data-cr-col]');
    for (i = 0; i < nodes.length; i++) {
      nodes[i].removeAttribute('data-cr'); nodes[i].removeAttribute('data-cr-col');
    }
    nodes = document.querySelectorAll('[data-cr-hide],[data-cr-rail]');
    for (i = 0; i < nodes.length; i++) {
      nodes[i].removeAttribute('data-cr-hide'); nodes[i].removeAttribute('data-cr-rail');
    }
    nodes = document.querySelectorAll('[data-cr-fs]');
    for (i = 0; i < nodes.length; i++) {
      nodes[i].removeAttribute('data-cr-fs'); nodes[i].removeAttribute('data-cr-lh');
    }
    nodes = document.querySelectorAll('[data-cr-img]');
    for (i = 0; i < nodes.length; i++) nodes[i].removeAttribute('data-cr-img');
    for (i = 0; i < TOUCHED.length; i++) {
      var t = TOUCHED[i];
      if (!t.el || !t.el.style) continue;
      for (var j = 0; j < t.props.length; j++) t.el.style.removeProperty(t.props[j]);
    }
    TOUCHED = [];
    CACHE = { href: '', host: null, col: null };
    document.documentElement.removeAttribute('data-cr-read');
    var old = document.getElementById('cr-badge');
    if (old) old.textContent = '';
  }

  // ---------- 调度 ----------
  var lastRun = 0;
  function run() { lastRun = Date.now(); try { apply(); } catch (err) {} }
  var pending = 0;
  function schedule(delay) {
    if (pending) clearTimeout(pending);
    pending = setTimeout(function () { pending = 0; run(); }, delay || 260);
  }
  var lastHref = location.href;
  function watchUrl() {
    if (location.href === lastHref) return;
    lastHref = location.href;
    resetAll(); setTimeout(run, 500); setTimeout(run, 1400);
  }
  var lastVW = vw(), lastDPR = window.devicePixelRatio || 1;
  function checkViewport() {
    var w = vw(), d = window.devicePixelRatio || 1;
    if (w === lastVW && d === lastDPR) return;
    lastVW = w; lastDPR = d; schedule(60);
  }
  function startWatch() {
    if (startWatch.done) return;
    startWatch.done = true;
    new MutationObserver(function () {
      if (Date.now() - lastRun < 700) return;
      schedule(400);
    }).observe(document.body, { childList: true, subtree: true });
    setInterval(watchUrl, 800);
    setInterval(checkViewport, 300);
    window.addEventListener('resize', function () {
      lastVW = vw(); lastDPR = window.devicePixelRatio || 1; schedule(60);
    });
    if (window.ResizeObserver) new ResizeObserver(checkViewport).observe(document.documentElement);
  }

  // ==================== 菜单 + 管理面板 ====================
  function toggleSite(h) {
    h = h || host();
    var v = !isOn(h);
    setOn(h, v);
    if (h === host()) {
      if (v) { ensureStyle(); startWatch(); run(); setTimeout(run, 900); setTimeout(run, 2400); }
      else { resetAll(); }
    }
    updateMenu(); renderPanel();
  }

  function updateMenu() {
    try {
      if (MENU_TOGGLE != null) GM_unregisterMenuCommand(MENU_TOGGLE);
      if (MENU_PANEL != null) GM_unregisterMenuCommand(MENU_PANEL);
    } catch (e) {}
    var on = isOn();
    MENU_TOGGLE = GM_registerMenuCommand(
      (on ? '✅' : '❌') + ' [' + host() + '] 清读' + (on ? '已开启（点击关闭）' : '未开启（点击开启）'),
      function () { toggleSite(); }
    );
    MENU_PANEL = GM_registerMenuCommand('⚙️ 打开站点管理面板', function () { openPanel(); });
  }

  function enabledSites() {
    var out = [];
    try {
      var vals = GM_listValues();
      for (var i = 0; i < vals.length; i++) {
        if (vals[i].indexOf(PFX) === 0 && GM_getValue(vals[i], false)) out.push(vals[i].slice(PFX.length));
      }
    } catch (e) {}
    return out.sort();
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function openPanel() {
    var p = document.getElementById(PANEL_ID);
    if (p) { p.style.display = p.style.display === 'none' ? 'block' : 'none'; if (p.style.display === 'block') renderPanel(); return; }
    p = document.createElement('div');
    p.id = PANEL_ID;
    p.style.cssText = 'position:fixed;right:16px;top:16px;z-index:2147483647;width:320px;max-height:80vh;overflow:auto;' +
      'background:#fff;color:#222;border-radius:12px;box-shadow:0 8px 32px rgba(0,0,0,.22);' +
      'font:13px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;';
    document.body.appendChild(p);
    renderPanel();
  }
  function renderPanel() {
    var p = document.getElementById(PANEL_ID);
    if (!p) return;
    var on = isOn();
    var sites = enabledSites();
    var html = '<div style="padding:14px 16px;border-bottom:1px solid #eee;display:flex;align-items:center;justify-content:space-between;">' +
      '<b style="font-size:14px;">📖 万卷清读 · 站点管理</b>' +
      '<button data-a="close" style="border:0;background:none;font-size:18px;cursor:pointer;color:#888;">×</button></div>' +
      '<div style="padding:12px 16px;">' +
      '<div style="color:#666;margin-bottom:8px;">当前站点</div>' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;background:#f7f8fa;border-radius:8px;">' +
      '<span style="word-break:break-all;">' + esc(host()) + '</span>' +
      '<button data-a="toggle" data-h="' + esc(host()) + '" style="flex:none;border:0;border-radius:6px;padding:5px 10px;cursor:pointer;color:#fff;background:' + (on ? '#e5484d' : '#2f9e44') + ';">' + (on ? '已开启·关闭' : '未开启·启用') + '</button></div>' +
      '<div style="color:#666;margin:14px 0 8px;">已启用站点（' + sites.length + '）</div>';
    if (!sites.length) {
      html += '<div style="color:#999;font-size:12px;padding:6px 0;">暂无。默认全部关闭，需逐个站点开启。</div>';
    } else {
      html += '<div style="max-height:220px;overflow:auto;">';
      for (var i = 0; i < sites.length; i++) {
        html += '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 0;border-bottom:1px dashed #eee;">' +
          '<span style="word-break:break-all;font-size:12px;">' + esc(sites[i]) + '</span>' +
          '<button data-a="toggle" data-h="' + esc(sites[i]) + '" style="flex:none;border:0;background:none;color:#e5484d;cursor:pointer;font-size:12px;">关闭</button></div>';
      }
      html += '</div>';
    }
    html += '<div style="margin-top:14px;color:#999;font-size:11px;line-height:1.5;">设置按域名分别记忆。开启后正文自动变为 ' + CARD + 'px 居中白卡并清除干扰（微信为 600px）；关闭即恢复原样。</div></div>';
    p.innerHTML = html;
  }
  document.addEventListener('click', function (e) {
    var p = document.getElementById(PANEL_ID);
    if (!p || !e.target || !e.target.closest) return;
    var btn = e.target.closest('button[data-a]');
    if (!btn || !p.contains(btn)) return;
    e.preventDefault(); e.stopPropagation();
    var a = btn.getAttribute('data-a');
    if (a === 'close') { p.style.display = 'none'; }
    else if (a === 'toggle') { toggleSite(btn.getAttribute('data-h')); }
  }, true);

  // ---------- 初始化 ----------
  function init() {
    updateMenu();
    if (isOn()) {
      ensureStyle(); startWatch();
      run(); setTimeout(run, 900); setTimeout(run, 2400);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
