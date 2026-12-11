<img src="assets/icon-source.png" width="96" alt="">

# BTC Rex

A small desktop app for Bitcoin, kept by a toy T. rex. Two pages:

- **On-chain status**: price, block height, blocks to the next halving, hashrate, difficulty and the next retarget, fee rates, and the latest block.
- **Market watch**: live prices from Binance, Coinbase and Bitfinex with 24 h change and volume; a candlestick chart for each exchange (24H / 7D / 30D / 1Y); VIX; the Crypto Fear & Greed Index; and where the price sits in its 24 h range.

The window can stay on top of other windows and switch pages by itself.

**On macOS it lives in the notch.** The price sits to the left of the notch and the 24 h change to the right. Rest the cursor there and the whole app drops down; move away and it folds back up. On a screen without a notch (an external display, an older Mac) it draws one. A little green toy dinosaur with an orange pill lives in it, and in a lane under the notch when the panel is open. When the price ticks up it hops and breathes fire; when it ticks down it drops the pill. There is no Dock icon: use **QUIT** in the open panel to close it. On Windows and Linux it is an ordinary window.

![BTC Rex open under the MacBook notch: the on-chain page, then the market page, with the dinosaur walking above](docs/demo.gif)

It needs no account and no API key, and it keeps nothing about you. The only thing it stores is your window settings, on your own machine.

## Install

macOS 12 or later; Windows 10 or later; current Linux desktops.

Download the installer for your system from [Releases](../../releases):

| System | File |
|---|---|
| macOS (Apple Silicon) | `BTC.Rex_x.y.z_aarch64.dmg` |
| macOS (Intel) | `BTC.Rex_x.y.z_x64.dmg` |
| Windows | `BTC.Rex_x.y.z_x64-setup.exe` or `.msi` |
| Linux | `.AppImage`, `.deb` or `.rpm` |

The builds are not code-signed, so the first launch shows a warning:

- **macOS**: "Apple could not verify "BTC Rex.app" is free of malware…". Click **Done** (not *Move to Trash*). Open **System Settings → Privacy & Security**, scroll down to *Security*, and next to *"BTC Rex" was blocked…* click **Open Anyway**, then confirm with your password or Touch ID. You only do this once.
  If macOS says the app *is damaged* (builds before 0.1.2), or to skip all this, run in Terminal: `xattr -cr "/Applications/BTC Rex.app"`, then open it as usual.
- **Windows**: SmartScreen says "Windows protected your PC". Click **More info**, then **Run anyway**.

## Use

| Action | Mouse | Key |
|---|---|---|
| Switch page | ON-CHAIN / MARKET buttons | `←` `→` or `1` `2` |
| Switch pages every 20 s | AUTO | `A` |
| Keep the window on top (macOS: keep the notch open) | PIN | `P` |
| Quit (macOS) | QUIT | |
| Chart another exchange | click its price card, or the buttons on the chart | |
| Change chart range | 24H / 7D / 30D / 1Y | |
| Read one candle | hover over the chart | |

Resize the window freely. The layout scales and keeps its shape.

## Data sources

All are public, read-only and free. Prices refresh every 15 s, chain data every 60 s, VIX every 5 min and Fear & Greed every hour.

| Data | Source |
|---|---|
| Binance price, volume, candles (BTC-USDT) | `api.binance.com` |
| Coinbase price, volume, candles (BTC-USD) | `api.exchange.coinbase.com` |
| Bitfinex price, volume, candles (BTC-USD) | `api-pub.bitfinex.com` |
| Chain data and fees | `mempool.space` |
| VIX (about 15 min delayed) | Yahoo Finance |
| Fear & Greed Index | `alternative.me` |

The app may contact only these addresses. The list is enforced in [`src-tauri/capabilities/default.json`](src-tauri/capabilities/default.json).

Some networks block some of these sites. For example, Binance refuses connections from the United States, and some school or office networks block Coinbase. A blocked source shows a dash and a dimmed card; the rest keeps working. On the on-chain page, the price comes from Coinbase if it answers, otherwise from Bitfinex, then from Binance (the page says which).

Volume is shown in BTC on every exchange, so the three numbers can be compared. Binance trades against USDT, not USD, so its price can differ slightly from the other two.

This is a viewer, not advice. Prices can be delayed or wrong; check before you trade.

## Build from source

You need [Node.js](https://nodejs.org) 18+ and [Rust](https://rustup.rs), plus the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system (on Linux: `libwebkit2gtk-4.1-dev` and friends).

```sh
npm install
npm run dev      # run with live reload
npm run build    # installers land in src-tauri/target/release/bundle/
```

To try the page without building, serve `src/` with any static server and open it in a browser (`python3 -m http.server -d src`). In a browser, VIX stays empty because Yahoo blocks cross-origin requests; the app is not affected. You can preview a given state with URL parameters, e.g. `?page=1&ex=coinbase&range=1y`. Add `notch=real` or `notch=fake` (and `&open`, or `&mood=happy|sad|sleepy`) to preview the macOS notch.

Releases are built by GitHub Actions when a `v*` tag is pushed ([`.github/workflows/release.yml`](.github/workflows/release.yml)).

## Project layout

```
src/                 the whole interface: plain HTML, CSS and JavaScript, no framework
  js/api.js          every data source, normalised
  js/market.js       market page and the candlestick chart
  js/bitcoin.js      Bitcoin status page
  js/app.js          pages, auto-switch, pin, saved settings
  js/fit.js          scales the 800×480 layout to the window
  js/notch.js        macOS notch mode and the dinosaur
  css/style.css      layout and look
  css/notch.css      notch shape, open/close animation, the dinosaur
src-tauri/           the desktop shell (Tauri 2): window, HTTP permissions, icons
  src/notch.rs       macOS: places the window on the notch, opens it on hover
assets/icon-source.png   the 1024×1024 source of the app icons (`npx tauri icon`)
```

## Credits

- Built with [Tauri](https://tauri.app).

## License

[MIT](LICENSE).
