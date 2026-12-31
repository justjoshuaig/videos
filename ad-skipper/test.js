// Runs the script against mock players. Needs Playwright and ffmpeg.
// It proves the logic, not that each site still uses these markers.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');

const script = fs.readFileSync(path.join(__dirname, 'ad-skipper.user.js'), 'utf8');
const clip = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'adskip-')), 'clip.webm');
execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=320x180:r=10:d=60',
  '-f', 'lavfi', '-i', 'sine=d=60', '-c:v', 'libvpx', '-g', '10', '-c:a', 'libopus', clip]);
const src = 'data:video/webm;base64,' + fs.readFileSync(clip).toString('base64');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  async function open(url, overlay, cls = '') {
    const page = await browser.newPage();
    await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body:
      `<body><div id=p class="${cls}" style="position:relative;width:640px;height:360px">
       <video src="${src}" style="width:640px;height:360px"></video>
       <div id=o style="position:absolute;top:0">${overlay}</div></div>` }));
    await page.goto(url);
    await page.evaluate(() => document.querySelector('video').play());
    await page.evaluate(script);
    await sleep(900);
    return page;
  }
  const state = (p) => p.evaluate(() => {
    const v = document.querySelector('video');
    return { muted: v.muted, rate: v.playbackRate, t: v.currentTime, paused: v.paused };
  });
  async function check(name, fn) { await fn(); console.log('ok  ' + name); }

  await check('YouTube ad is jumped to its end', async () => {
    const p = await open('https://m.youtube.com/watch', '', 'html5-video-player ad-showing');
    assert((await state(p)).t > 59);
  });
  await check('YouTube video without an ad is untouched', async () => {
    const s = await state(await open('https://m.youtube.com/watch', 'Ad 1 of 2', 'html5-video-player'));
    assert(s.t < 5 && s.rate === 1 && !s.muted);
  });
  const ads = [
    ['www.netflix.com', '<b data-uia="ads-info-container">x</b>'],
    ['www.primevideo.com', '<b class="atvwebplayersdk-ad-timer">x</b>'],
    ['www.hulu.com', 'Ad 1 of 3'],
    ['www.peacocktv.com', '<div><span>Ad</span> <span>0:15</span></div>'],
    ['tubitv.com', 'Your video will resume in 20 seconds'],
  ];
  for (const [host, overlay] of ads) await check(`${host} ad is sped up, then restored`, async () => {
    const p = await open(`https://${host}/`, overlay);
    let s = await state(p);
    assert(s.muted && s.rate === 8, JSON.stringify(s));
    await p.evaluate(() => { document.querySelector('#o').textContent = ''; });
    await sleep(1100);
    s = await state(p);
    assert(!s.muted && s.rate === 1 && !s.paused && s.t < 40, JSON.stringify(s));
  });
  await check('Ad marker inside a shadow root is found', async () => {
    const p = await open('https://www.disneyplus.com/', '');
    await p.evaluate(() => { document.querySelector('#o').attachShadow({ mode: 'open' }).innerHTML = '<span>Ad 0:30</span>'; });
    await sleep(2400);
    assert.equal((await state(p)).rate, 8);
  });
  for (const text of ['Ad', 'Ad-free plan', 'Add to list', 'Adam, it is 9:15', 'Show me 2 of 3', '<i style="opacity:0">Ad 1 of 2</i>'])
    await check(`Not mistaken for an ad: ${text}`, async () => {
      const s = await state(await open('https://www.hulu.com/', text));
      assert(s.rate === 1 && !s.muted);
    });
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
