# HomeScreen

A TV-style home screen for your favourite sites. It shows a grid of big tiles you can drive with a keyboard or a TV remote. Pick a tile and the site opens fullscreen in **Brave**, with **Brave Shields** blocking ads and trackers.

It is a small static web app (plain HTML, CSS and JS modules, no build step). It runs:

- on a **desktop or Raspberry Pi**, in Brave's kiosk mode, so there's no URL bar, tabs or menus, and
- on a **phone**, inside the Brave app.

## Why Brave instead of Electron

The original plan was an Electron app with its own ad blocker. That was dropped because:

- **It works on your phone too.** Electron is desktop-only. A web page runs anywhere Brave does.
- **Better blocking with no upkeep.** Shields is built on the same filter engine and lists as uBlock Origin (EasyList, EasyPrivacy, uBO lists). It is updated with every Brave release and also handles YouTube ads and cookie banners. A self-built blocker using only EasyList and EasyPrivacy would block less, and keeping it working would be your job.
- **DRM works.** Brave on Windows, macOS and x64 Linux can play Widevine content (Netflix, Disney+ and similar). Stock Electron can't.

What you give up is covered under [Limitations](#limitations).

## Design

The look follows Apple's Human Interface Guidelines, applied with the [apple-design-skill](https://github.com/dickwu/apple-design-skill):

- **TV home screen layout.** A full-screen wallpaper with the top of the screen left clear. Favourites sit in a glass dock, and every other site goes in a 6-column grid of 5:3 tiles below it. When you move focus into the grid, the wallpaper blurs and dims, and the name appears only under the selected tile. On touch screens, names are always shown.
- **Your own wallpaper.** Go to Settings → Wallpaper → *Upload Photo…*. Photos are resized to at most 2560 px and stored on that device in the browser's IndexedDB. Pick between your photos and four built-in gradients, and use *Blur* and *Dim* to set how much the wallpaper softens behind the grid.
- **Two layers.** Controls (search, settings, clock) float on dark-tinted glass so they stay readable on any photo. The tiles are the content layer.
- **Show Categories** (Settings) turns category sections back on if you prefer grouped rows.
- **Focus by depth, like a TV.** The focused tile lifts and scales up. With a mouse it also tilts toward the pointer and shows a soft sheen, instead of drawing a ring. With reduced motion turned on, a plain accent ring is used instead.
- **System everything.** It uses the system font stack, Apple's iOS type scale in `rem` (scaled up on big screens), semantic color names, and follows the system light or dark setting. Settings and Add Site are sheets with inset grouped lists.
- **Checked contrast.** Every text color reaches at least 4.5:1 against its background in both light and dark mode. Every control has at least a 44 px hit area. Icons are simple inline SVG strokes; no SF Symbols, which aren't licensed for the web.

## Files

```
index.html             the home screen
launcher.css           styles (TV-sized, phone-friendly)
js/main.js             start-up, search, keyboard and remote handling, clock
js/grid.js             tiles and category sections
js/nav.js              arrow-key (D-pad) spatial navigation
js/dialogs.js          "Add site" and Settings dialogs
js/icons.js            favicon lookup with fallbacks and caching
js/wallpaper.js        wallpaper upload, storage and blur/dim
js/sync.js             owner editing: commits sites.json through the GitHub API
js/titles.js           movie & show lookup and links
js/store.js            site list storage and validation
sites.json             default site list (first run only)
manifest.webmanifest   makes it installable as an app
sw.js                  offline cache for the launcher's own files
icons/                 app icons
scripts/serve.py       tiny local web server (localhost only)
scripts/launch-brave.sh / .ps1   open in Brave kiosk mode
scripts/homescreen.service       systemd unit for boot-to-launcher
```

## Run it on your desktop

You need **Brave** and **Python 3**. Python is preinstalled on macOS and Linux. On Windows, install it from python.org. It only serves the files on `localhost`. Browsers won't run JS modules from `file://`, which is why a server is needed.

**Linux / macOS**

```bash
cd homescreen
bash scripts/launch-brave.sh --setup   # first time: set up Shields (see below), then close Brave
bash scripts/launch-brave.sh           # fullscreen kiosk, no browser UI
```

**Windows (PowerShell)**

```powershell
cd homescreen
powershell -ExecutionPolicy Bypass -File scripts\launch-brave.ps1 -Setup
powershell -ExecutionPolicy Bypass -File scripts\launch-brave.ps1
```

The scripts use a **separate Brave profile**, `~/.config/homescreen-brave` (on Windows `%LOCALAPPDATA%\HomeScreen\BraveProfile`). This has two benefits: kiosk mode works even when your normal Brave window is open, and your everyday profile isn't touched. Settings you change in `--setup` mode also apply in kiosk mode, because both use the same profile.

### Keys

| On the home screen | |
|---|---|
| Arrow keys / D-pad | move between tiles (works across sections) |
| Enter or Space | open the site |
| Any letter | start searching |
| Escape | clear search |
| Up from the top row | go to search |

| Inside a site (kiosk mode) | |
|---|---|
| **Alt + Left** (Mac: Cmd + [ ) | back; repeat to return to HomeScreen |
| **Alt + Home** (Mac: Cmd + Shift + H) | jump straight to HomeScreen (after you set it as the home page, see below) |
| F5 / Ctrl + R | reload |
| Ctrl + W | close a tab a site opened |
| Alt + F4 (Mac: Cmd + Q) | quit kiosk mode |

To make **Alt + Home** work, open `brave://settings/appearance` in setup mode, turn on *Show home button*, and set the address to `http://localhost:8787/`.

## Ad blocking: recommended Brave settings

Change these once in **setup mode**, and once more on your phone in the Brave app.

1. **`brave://settings/shields`**
   - *Trackers & ads blocking*: **Aggressive**. This blocks first-party ads too, YouTube included.
   - *Upgrade connections to HTTPS*: Strict
   - *Block fingerprinting*: on (the default)
   - *Block cookies*: cross-site only (the default; anything stricter breaks logins)
2. **`brave://settings/shields/filters`** (Content filtering). EasyList, EasyPrivacy and uBlock Origin's lists are on by default. Also turn on:
   - *EasyList Cookie* (cookie banners)
   - *Fanboy's Annoyances* / *uBlock Origin Annoyances* (pop-ups, "use our app" banners, newsletter boxes)
   - your regional list, e.g. *EasyList Germany*
   - Under *Add custom filter lists* you can paste any list URL, e.g. one from [filterlists.com](https://filterlists.com).
3. **If a site breaks**, click the lion icon in the address bar (setup mode) and lower Shields for that site only. Brave remembers this per site. This replaces the planned per-site `"blockAds": false` setting.

No blocker catches 100% of ads. Ad networks change constantly. With these settings Brave is about as complete as browser blocking gets.

## Your phone (iPhone)

The launcher needs to be online over https for your phone to reach it. The easiest free options:

- **GitHub Pages**: push this folder to a GitHub repo and turn on *Settings → Pages*. Free for public repos. Your site list is stored in each browser, not in the repo, so only the defaults in `sites.json` are public.
- **Netlify Drop** (app.netlify.com/drop) or **Cloudflare Pages**: drag the folder onto the page.

Then on the iPhone:

- **Recommended: use it inside Brave.** Open the URL in the Brave app and bookmark it, or add it to Favorites so it shows on the new-tab page. Shields blocks ads on every site you open from it. Set the same Shields options in Brave's settings on the phone.
- **"Add to Home Screen"** gives you a real app icon. However, on iOS, home-screen web apps always open in **Safari's engine, not Brave**, so Brave Shields can't block anything there. If you want the icon anyway, install a Safari content blocker (e.g. AdGuard or Wipr) and turn it on in *Settings → Apps → Safari → Extensions*.

On a desktop, the hosted copy also works: `HOMESCREEN_URL=https://you.github.io/homescreen/ bash scripts/launch-brave.sh`.

## Editing your sites

The easiest way is from the launcher. Use the **＋ Add site** tile to add one. The **⚙ Settings** dialog lets you reorder or remove sites, export or import `sites.json`, and reset to the defaults.

**Movies & shows.** Type two or more letters in Search and a dropdown lists matching movies and shows (from IMDb, or TVmaze and Wikidata if IMDb is blocked). Pick a title and it opens straight away on your *Open With* site (Settings → *Title Search*; give its search address with `{query}` where the title goes). With no Open With site set, it opens JustWatch, which shows where it streams in your country. Tap **⋯** on a row for IMDb, Rotten Tomatoes and the other options. Arrow keys move through the dropdown; Right picks ⋯. The first dropdown row, *Search “…”*, and pressing Enter both search exactly what you typed.

If no titles appear, the dropdown says which lookup failed and why (for example a blocker or a timeout).

**Picture logos.** In the add/edit sheet, *Upload Picture…* sets a tile's logo from an image: *Fill* covers the tile, *Fit* centres it on a colour you choose. On shared sites (owner) the picture is uploaded to the repo under `logos/` so everyone sees it; in My Content it stays on the device.

**Wallpaper for everyone (owner).** On an unlocked device, pick or upload a wallpaper and press Settings → *Use This Wallpaper for Everyone*. Photos are uploaded to the repo as `wallpaper.jpg`; blur and dim go with it. Visitors see it unless they choose their own (it appears first in their picker as *For Everyone*).

**Top Shelf.** Like a TV, the first screen is your wallpaper with a frosted glass bar at the bottom holding up to 6 tiles; the rest of the tiles follow below, and the wallpaper blurs as you scroll or move down. Pick what goes in the bar in Settings → *Choose Top Shelf* (any shared site or My Content item), or right-click a tile on a computer. The choice is per device. As owner, *Use This Top Shelf for Everyone* publishes your bar as the default; visitors can customise theirs and go back with *Use the Default Top Shelf*.

**My Content.** Anyone using the page can open the My Content manager with the **+** tile (or Settings → *Manage My Content*). Search for a show or movie and press *Add*: it appears as a landscape tile with its backdrop or poster, or a generated title card when there is no artwork. Shows open on your *Open With* site; give one its own link with the pencil. *Add Website…* adds a site instead. From the search dropdown, **⋯** → *Add to My Content* also works. My Content stays on that device.

**Custom logos.** In the add/edit sheet turn on *Custom Text Logo* to set the text, font, size, background and text colour, with a live preview. This works for My Content and, for the owner, for the shared sites (Settings → Sites → pencil). *Generate Apple-Style Tile* makes a clean wordmark tile (system font, deep system colour with 4.5:1 contrast, soft top light); press it again for another colour.

**Updating.** Brave on iPhone has no service worker, so `scripts/bump-version.py N` stamps `?v=N` on every file to get past GitHub Pages' 10-minute cache. Run it before each deploy.

**Favourites.** Star a site in Settings, or on a computer right-click its tile (or press the remote's Menu key / Shift+F10). Favourites get their own row at the top.

**Sorting.** Settings → *Sort Tiles* offers **Custom** (the order you set with the arrows), **A–Z**, **Recent** and **Most Used**. Sorting changes the order of tiles inside each section. The sections themselves keep their order, and Favourites always come first. Usage counts stay in the browser on each device.

**Paste Sites.** Settings → *Paste Sites…* adds many sites at once. Put one per line, in any of these formats: a bare address (`example.com`), `Name | https://example.com | Category`, or a Markdown link `[Name](https://example.com)`. You can pick a category for the whole batch. Addresses that are already on the home screen are skipped.

Where things are stored:

- `sites.json` in this folder holds the **defaults**, used only on first run or after *Reset to defaults*.
- After that, your list lives in the browser (localStorage) on each device. To copy a list between devices, use **Export** on one and **Import** on the other.

Format (comments are explanation only, JSON doesn't allow them):

```jsonc
{
  "sites": [
    {
      "id": "example",                     // optional, unique; made from the name if missing
      "name": "Example",                   // shown under the tile
      "url": "https://example.com",        // http(s) only
      "category": "Movies",                // optional; groups tiles into sections
      "icon": "icons/example.png",         // optional; a URL or a file in this folder
      "favorite": true                     // optional; shows it in Favourites
    }
  ]
}
```

Icons are tried in this order: `icon`, then the site's `apple-touch-icon.png` (sharp at TV size), then Google's favicon service at 256px, then `/favicon.ico`. If none load, the tile shows a letter. The source that worked is remembered, so missing icons aren't requested again.

## Your published list (everyone sees it, only you edit)

The site list lives in `sites.json` in this repo, and GitHub Pages serves it. **Everyone** who opens the launcher sees that list, including your favourites and sort order, and can't change it: there's no Add tile and no editing in Settings. Only devices that have **your access key** can edit, and their changes are committed straight to `sites.json`. GitHub Pages republishes in about a minute. Wallpapers are personal to each device.

Unlock editing on a device:

1. Create an access key (once): GitHub → Settings → Developer settings → **Fine-grained personal access tokens** → *Generate new token* (github.com/settings/personal-access-tokens/new).
   - *Repository access*: **Only select repositories** → this repo (`Homescreen`)
   - *Permissions → Repository permissions → Contents*: **Read and write**. Nothing else is needed.
   - Copy the key and keep it in your password manager. GitHub only shows it once.
2. In the launcher, open Settings → **Owner**. The repo is filled in for you on GitHub Pages. Paste the key and press *Unlock Editing on This Device*.
3. Repeat on each device you edit from. *Disconnect This Device* returns it to the read-only view. Revoking the key on GitHub locks every device at once.

The key is stored only in that browser and only sent to `api.github.com`. Anyone with the key can edit the list, so don't share it. Note that the list is public: anyone can read `sites.json` in the repo.

## Raspberry Pi: boot straight into HomeScreen

Target setup: **Raspberry Pi 4 or 5 with 64-bit Raspberry Pi OS (Bookworm or newer, desktop)**. Brave only ships 64-bit ARM builds.

1. Install Brave. Follow the Linux steps at https://brave.com/linux/; the apt repository includes arm64.
2. Copy this folder to `~/homescreen`.
3. Enable auto-login to the desktop: `sudo raspi-config` → *System Options → Boot / Auto Login → Desktop Autologin*.
4. Run `bash ~/homescreen/scripts/launch-brave.sh --setup` once and apply the Shields settings above.
5. Install the service:

   ```bash
   mkdir -p ~/.config/systemd/user
   cp ~/homescreen/scripts/homescreen.service ~/.config/systemd/user/
   systemctl --user daemon-reload
   systemctl --user enable --now homescreen.service
   ```

   It starts with the desktop session and restarts Brave if it is closed or crashes. To leave kiosk mode for good, run `systemctl --user stop homescreen` (from SSH or a terminal). Check it with `systemctl --user status homescreen` and `journalctl --user -u homescreen`.

**If it doesn't start at boot:** some desktops, including older labwc setups, don't activate `graphical-session.target`. In that case, use the compositor's autostart instead:

```bash
echo "bash $HOME/homescreen/scripts/launch-brave.sh &" >> ~/.config/labwc/autostart
```

A remote: most USB/Bluetooth TV remotes and HDMI-CEC (via `cec-client` key mapping) send arrow keys, Enter and Back. Map *Back* to **Alt+Left**.

## Limitations

- **No "Escape returns home" and no hover overlay strip.** A web page can't take over browser keys or draw on top of other sites. Use Alt+Left / Alt+Home instead. This was the main trade-off of dropping Electron.
- **No per-site user agent or zoom setting.** Brave remembers zoom (Ctrl + / −) per site by itself. Per-site ad blocking is the Shields lion icon.
- **Links that open a new tab** (`target=_blank`) open a hidden tab in kiosk mode. Ctrl+W closes it and brings you back. Brave blocks most pop-ups on its own.
- **DRM** (Netflix etc.) works in Brave on desktop after you accept the Widevine prompt. It is usually **not available on Raspberry Pi / Linux ARM**.
- **iPhone home-screen icon = Safari**, not Brave (see above).
- **Sites detect and fight ad blockers.** Some show "disable your ad blocker" walls. Lower Shields for that site or skip it.
- **Favicons**: a few sites have no good icon and get a letter tile. You can set `icon` yourself.

## Privacy

The launcher makes no network requests besides fetching tile icons (from each site and Google's favicon service), the sites you open, title lookups to IMDb's suggestion feed while you search, and `api.github.com` on devices where you unlocked editing. There is no analytics. Everything is stored in your browser on your device.

## How to verify it works

1. **Launch:** run `bash scripts/launch-brave.sh`. Brave opens fullscreen with no URL bar or tabs, showing the grid, the clock and the gear.
2. **Remote/keyboard:** arrow keys move a glowing highlight between tiles, including down into the next section. Up from the top row reaches the search box.
3. **Search:** type "arch". Only Classic Films and Internet Archive remain. Escape clears it.
4. **Add a site:** go to ＋ Add site and enter `Wikipedia`, `wikipedia.org`, `Library`. The tile appears in the Library section with focus on it. Close and relaunch: it's still there.
5. **Open it:** press Enter. The site fills the screen with no browser UI.
6. **Ads are filtered:** open an ad-heavy page such as a news site, or test at `https://adblock-tester.com` or `https://d3ward.github.io/toolz/adblock`. In setup mode, the lion icon shows a count of blocked items.
7. **Return home:** Alt+Left returns to the grid with the last tile still focused. From deeper in the site, Alt+Home goes straight home.
8. **Favourites and sorting:** right-click a tile. A "Added to Favourites" message appears and the tile moves to a Favourites row at the top. In Settings, switch Sort Tiles to A–Z and the tiles reorder within each section.
9. **Paste Sites:** in Settings → Paste Sites…, paste three addresses on separate lines. Three new tiles appear.
10. **Wallpaper:** in Settings → Upload Photo…, pick a picture. It fills the screen right away. Move down into the grid and it blurs. The Blur and Dim sliders change that live.
11. **Phone:** open the hosted URL in Brave on your iPhone. The tiles reflow into two columns and tapping one opens the site with Shields on.
