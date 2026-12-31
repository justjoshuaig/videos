// ==UserScript==
// @name         Ad Skipper
// @description  Skips YouTube ads; mutes and speeds through ads on other streaming sites.
// @version      1.0.0
// @match        *://*.youtube.com/*
// @match        *://*.netflix.com/*
// @match        *://*.disneyplus.com/*
// @match        *://*.max.com/*
// @match        *://*.hbomax.com/*
// @match        *://*.hulu.com/*
// @match        *://*.primevideo.com/*
// @match        *://*.amazon.com/*
// @match        *://*.peacocktv.com/*
// @match        *://*.tubitv.com/*
// @match        *://*.pluto.tv/*
// @match        *://therokuchannel.roku.com/*
// @run-at       document-end
// @inject-into  content
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  const TICK_MS = 200;
  // Higher is faster, but overshoots further into the show when the ad ends.
  const AD_SPEEDS = [8, 4, 2];
  // How long the ad marker must be gone before normal playback is restored.
  const AD_END_MS = 500;
  // Longest YouTube ad we will jump to the end of. Longer ones are sped up.
  const MAX_SEEK_SECONDS = 180;

  const host = location.hostname;
  const isSite = (d) => host === d || host.endsWith('.' + d);
  const isYouTube = isSite('youtube.com');

  // Known ad markers. Sites rename these, so AD_TEXT below is the fallback.
  const AD_SELECTORS = {
    'netflix.com': '[data-uia="ads-info-container"], [data-uia="ads-info-count"], [data-uia="ads-info-time"]',
    'primevideo.com': '.atvwebplayersdk-ad-timer, .atvwebplayersdk-ad-timer-text, .atvwebplayersdk-ad-timer-remaining-time',
    'amazon.com': '.atvwebplayersdk-ad-timer, .atvwebplayersdk-ad-timer-text, .atvwebplayersdk-ad-timer-remaining-time',
  };
  const siteSelector = Object.entries(AD_SELECTORS).find(([d]) => isSite(d))?.[1];

  // Requires a count or a countdown: the bare word "Ad" is too easy to
  // confuse with subtitles or a menu label.
  const AD_TEXT = new RegExp([
    '^ad(vertisement)?\\s*[:·•|-]?\\s*\\(?\\d+\\s*(of|/)\\s*\\d+\\)?',
    '^ad(vertisement)?\\s*[:·•|-]?\\s*\\(?\\d*:\\d{2}\\)?$',
    '^ad(vertisement)?\\s*[:·•|-]?\\s*\\(?\\d+\\s*s(ec(onds?)?)?\\)?$',
    '^(your )?(ad|video|show|movie|program|content)\\b.{0,20}\\b(resumes?|ends?|begins?|continues?) in\\b.{0,12}\\d',
  ].join('|'), 'i');

  const YT_SKIP = '.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-ad-skip-button-container button';

  let roots = [document];
  let rootsAt = 0;

  // Some players (Disney+, for one) keep their controls in shadow roots.
  function refreshRoots() {
    if (Date.now() - rootsAt < 2000) return;
    rootsAt = Date.now();
    const found = [document];
    for (let i = 0; i < found.length; i++) {
      for (const el of found[i].querySelectorAll('*')) {
        if (el.shadowRoot) found.push(el.shadowRoot);
      }
    }
    roots = found;
  }

  const queryAll = (sel) => roots.flatMap((r) => [...r.querySelectorAll(sel)]);

  function isVisible(el) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    for (let n = el; n; n = n.parentElement || n.getRootNode().host) {
      const s = getComputedStyle(n);
      if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false;
    }
    return true;
  }

  function overlaps(el, rects) {
    const a = el.getBoundingClientRect();
    return rects.some((b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top);
  }

  function activeVideos() {
    return queryAll('video').filter((v) => {
      const r = v.getBoundingClientRect();
      return !v.ended && v.readyState > 0 && r.width > 150 && r.height > 80;
    });
  }

  function adTextOver(videos) {
    const rects = videos.map((v) => v.getBoundingClientRect());
    for (const root of roots) {
      const walker = document.createTreeWalker(root === document ? document.body : root, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const parent = walker.currentNode.parentElement;
        if (!parent || !/^\s*(ad|your|video|show|movie|program|content)/i.test(walker.currentNode.data)) continue;
        // Countdowns are often split up: "Ad" <span>0:15</span>
        const candidates = [walker.currentNode.data, parent.textContent, parent.parentElement?.textContent || ''];
        const hit = candidates.some((t) => t.length < 80 && AD_TEXT.test(t.replace(/\s+/g, ' ').trim()));
        if (hit && overlaps(parent, rects) && isVisible(parent)) return true;
      }
    }
    return false;
  }

  function adIsShowing(videos) {
    if (isYouTube) return !!document.querySelector('.html5-video-player.ad-showing, .html5-video-player.ad-interrupting');
    if (siteSelector && queryAll(siteSelector).some(isVisible)) return true;
    return adTextOver(videos);
  }

  // --- Changing and restoring playback ---

  const saved = new Map(); // video -> settings from before the ad

  function speedThrough(video) {
    if (!saved.has(video)) saved.set(video, { muted: video.muted, rate: video.playbackRate });
    if (!video.muted) video.muted = true;
    if (!Number.isFinite(video.duration)) return; // live: nothing ahead to speed into
    if (video.playbackRate >= AD_SPEEDS[AD_SPEEDS.length - 1]) return;
    for (const rate of AD_SPEEDS) {
      try {
        video.playbackRate = rate;
        if (video.playbackRate === rate) return;
      } catch { /* speed not supported, try a slower one */ }
    }
  }

  function restoreAll() {
    for (const [video, before] of saved) {
      const wasPlaying = !video.paused;
      video.playbackRate = AD_SPEEDS.includes(before.rate) ? 1 : before.rate;
      video.muted = before.muted;
      // iOS can pause a video that a script unmutes. Carry on, muted if need be.
      if (wasPlaying && !before.muted) {
        setTimeout(() => {
          if (!video.paused) return;
          video.play().catch(() => {
            video.muted = true;
            video.play().catch(() => {});
            badge('Tap the speaker for sound', 5000);
          });
        }, 150);
      }
    }
    saved.clear();
  }

  let ytTicks = 0;

  function skipYouTubeAd() {
    document.querySelectorAll(YT_SKIP).forEach((b) => b.click());
    // Wait one tick so we never seek the real video as the player switches over.
    if (++ytTicks < 2) return;
    const video = document.querySelector('.html5-video-player.ad-showing video, .html5-video-player.ad-interrupting video');
    if (video && video.duration > 0 && video.duration <= MAX_SEEK_SECONDS && video.currentTime < video.duration - 0.3) {
      video.currentTime = video.duration - 0.1;
    }
  }

  // --- On-screen badge, so you can tell the script is running ---

  let badgeEl;
  let badgeTimer;

  function badge(text, ms) {
    if (!badgeEl) {
      badgeEl = document.createElement('div');
      badgeEl.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;' +
        'padding:6px 12px;border-radius:16px;background:#000c;color:#fff;font:600 13px -apple-system,sans-serif;pointer-events:none';
    }
    badgeEl.textContent = text;
    document.body.append(badgeEl);
    clearTimeout(badgeTimer);
    badgeTimer = setTimeout(() => badgeEl.remove(), ms);
  }

  // --- Main loop ---

  let lastAdAt = 0;
  let announced = false;

  function tick() {
    refreshRoots();
    const videos = activeVideos();
    if (videos.length && !announced) {
      announced = true;
      badge('Ad Skipper is on', 2000);
    }
    if (videos.length && adIsShowing(videos)) {
      lastAdAt = Date.now();
      videos.forEach(speedThrough);
      if (isYouTube) skipYouTubeAd();
      badge('Skipping ad…', 800);
      return;
    }
    ytTicks = 0;
    // YouTube's marker is exact, so restore at once there.
    if (saved.size && (isYouTube || Date.now() - lastAdAt > AD_END_MS)) restoreAll();
  }

  if (isYouTube) {
    const style = document.createElement('style');
    style.textContent = 'ad-slot-renderer, ytm-promoted-sparkles-web-renderer, ytm-companion-ad-renderer, ' +
      'ytd-ad-slot-renderer, ytd-promoted-sparkles-web-renderer, #masthead-ad { display: none !important; }';
    document.head.append(style);
  }

  setInterval(() => {
    try { tick(); } catch (e) { console.warn('[Ad Skipper]', e); }
  }, TICK_MS);
})();
