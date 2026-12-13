# Suhedoor TV for iPhone 1.0.0

Suhedoor TV that runs entirely in Safari on your iPhone. **No PC needed.**
Your lists, favourites, Xtream logins and opening photo are stored only on the phone.

## Put it online (once, from the PC, about 10 minutes)

The app needs a free website address. GitHub Pages is free and secure (https), which iPhone needs.

1. Sign up at **github.com** (free).
2. Click **+** (top right) › **New repository**. Name it `suhedoor`, choose **Public**, then **Create repository**.
3. Click **uploading an existing file**. Drag in **everything inside this folder**:
   `index.html`, `app.js`, `app.css`, `manifest.webmanifest`, `README.md`, and the `img` and `vendor` folders.
   Then click **Commit changes**.
4. Go to **Settings** › **Pages**. Under *Branch*, choose **main** and **/(root)**, then **Save**.
5. After a minute or two the page shows your address, like `https://yourname.github.io/suhedoor/`.

The code is public, but nothing personal is in it. Don't upload the PC version's `data` folder or any photos.

## On the iPhone

1. Open your address in **Safari**.
2. Tap **Share**, then **Add to Home Screen**. It now opens full screen like an app.
3. Turn the phone sideways while watching for a full-screen picture. In that view, ☰ opens the channel list.

## What works without the PC

| Works | Needs the PC version |
|---|---|
| Free channel lists (UK TV and others from iptv-org) | Channels on plain **http** links |
| Your Xtream login, if the provider has a secure (https) address | Channels that need special settings (referrer and similar) |
| M3U links on https, and M3U files saved on the phone | MPEG-TS-only streams |
| Favourites, search, Continue watching | TV guide, and which channel shows each match |
| Switching to a backup copy when a channel fails | The PC's pre-loading (Safari's own player buffers instead) |
| Live sports scores and kick-off times | |

Channels that need the PC are hidden. **Settings › Show channels that need the PC** shows them greyed out.

## Xtream logins

Settings › **Xtream login**. You can paste the provider's whole message
("Server: … Username: … Password: …") into the first box and it fills in the rest.

iPhone web apps can only connect to **secure (https)** addresses. If your provider gives an `http://` address,
the app automatically tries the same server's secure address. If the provider has none, it tells you, and that
login only works in the PC version. Ask the provider whether they have an https address.

Switching channels closes the old connection first, so one-connection accounts don't get "connection in use" errors.

## Updating

Upload the changed files to the same repository again (same names), then **Commit changes**.
On the iPhone, close the app and open it again. If it still shows the old version, remove the Home Screen icon and add it again.

## Good to know

- On mobile data a channel uses roughly 1–2 GB an hour.
- Away from home, your TV licence covers live TV on the phone while it runs on battery, not while it's plugged into the mains.
- Paid channels (Sky Sports, TNT, beIN, DAZN and similar) are always left out of the free lists.
- Only use Xtream subscriptions from licensed providers. In the UK, watching paid channels through an unlicensed IPTV service is an offence.
- Logins are saved in the phone's browser storage for this app. Removing the Home Screen app, or clearing Safari's website data, deletes them.

## Files

| File | What it is |
|---|---|
| `index.html`, `app.js`, `app.css` | The app |
| `manifest.webmanifest`, `img/` | Home Screen name and icons |
| `vendor/hls.min.js` | HLS player for browsers without built-in HLS (Apache-2.0) |
| `vendor/shaka-player.compiled.js` | DASH player, used for `.mpd` channels on iOS 17.1 or newer (Apache-2.0) |
| `vendor/anton.woff2` | Anton font for the opening screen (SIL Open Font Licence) |
