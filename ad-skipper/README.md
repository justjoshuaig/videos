# Ad Skipper for iPhone (Safari)

- **YouTube:** jumps to the end of video ads and hides ads in the feed.
- **Other sites:** mutes ads and plays them at up to 8x, then restores normal sound and speed.

It only works on websites in Safari. iPhones don't let anything skip ads inside the streaming apps.

## Install

1. Install the free **Userscripts** app from the App Store and open it once.
2. Go to Settings > Apps > Safari > Extensions > Userscripts, turn it on, and allow it on all websites (or just the streaming ones).
3. Open the raw `ad-skipper.user.js` link in Safari, open Userscripts from Safari's page menu, and tap to install.
4. Open youtube.com in Safari and play a video. "Ad Skipper is on" shows briefly at the top.

If a link opens the app instead, hold the link and choose Open in Safari / Open in New Tab.

## Limits

- Some services may refuse to play in iPhone Safari and send you to their app. The script can't help there.
- Live channels are only muted: there is nothing ahead to speed into.
- An ad that isn't recognized plays normally. Sites change their players, so markers may need updating.
- Skipping ads may be against a service's terms.

## Test

`node ad-skipper/test.js` (needs Playwright and ffmpeg). It uses mock players, not the real sites.
