# Quick Edit

A desktop app for Windows and Mac with three tools in one window:

- **Image converter**: convert between PNG, JPG, WebP, AVIF, GIF, BMP, ICO, TIFF and SVG. It also reads HEIC photos from iPhones. You can resize and set the quality, and convert many images at once.
- **File converter**: turn documents into each other (Word, PDF, Markdown, HTML, plain text) and spreadsheets into each other (Excel, CSV, TSV, JSON). It can also merge PDFs, split a PDF into pages, turn PDF pages into images, and combine images into one PDF.
- **Photo editor**: crop, rotate and flip photos, adjust the light and colour, and apply looks. You can add text, shapes, arrows, speech bubbles, drawings and other pictures as layers. It also removes backgrounds, cleans up watermarks and blemishes with the heal and clone brushes, and exports to any image format.

Everything happens on your computer. Files are never uploaded anywhere, and the app works without an internet connection.

## Download

Go to the [Releases](../../releases/latest) page and download the file for your computer:

| Computer | File |
| --- | --- |
| Windows 10 or 11 | `Quick-Edit-Setup-x.y.z.exe` |
| Mac with Apple silicon (M1 and later) | `Quick-Edit-x.y.z-arm64.dmg` |
| Mac with an Intel processor | `Quick-Edit-x.y.z-x64.dmg` |

### First launch

The app isn't signed with a paid Microsoft or Apple developer certificate, so both systems show a warning the first time you open it.

**Windows.** If SmartScreen says "Windows protected your PC", click **More info** and then **Run anyway**.

**Mac.** Open the `.dmg` and drag Quick Edit into Applications. The first time you open it, macOS says it can't check the app for malicious software.

- On macOS 15 (Sequoia) and later: click **Done**. Then go to **System Settings → Privacy & Security**, scroll down to the message about Quick Edit and click **Open Anyway**.
- On older versions: right-click (Control-click) the app in Applications and choose **Open**.

If macOS says the app "is damaged and can't be opened", run this once in Terminal:

```sh
xattr -cr "/Applications/Quick Edit.app"
```

## Build it yourself

You need [Node.js](https://nodejs.org) 22 or newer.

```sh
npm install
npm start          # run the app
npm run smoke      # self-test: bundled libraries, fonts, saving, editor, converter
npm run dist:win   # Windows installer, written to dist/
npm run dist:mac   # Mac disk images (build this on a Mac)
```

`npm run vendor` copies the third-party libraries and fonts from `node_modules` into `app/vendor`. Every start and build command runs it for you.

On Windows, keep the project in a folder with a short path, such as `C:\code\quick-edit`. The installer tool can't handle very long paths.

## Releasing a new version

1. Change `version` in `package.json`.
2. Commit, then tag and push:
   ```sh
   git tag v1.0.1
   git push origin main --tags
   ```
3. The **Release** workflow builds the Windows and Mac installers and attaches them to a GitHub Release for that tag.

## How it's put together

| Path | What it is |
| --- | --- |
| `app/index.html` | The interface, plus the image converter |
| `app/editor.js` | The photo editor |
| `app/filec.js` | The file converter |
| `main.js`, `main-ipc.js`, `preload.js` | Electron window and the Save dialog |
| `scripts/copy-vendor.js` | Bundles the libraries and fonts for offline use |
| `scripts/make-icon.js` | Draws `build/icon.png` |
| `scripts/smoke.js` | Self-test that runs in a hidden window |

The same `app/` folder also runs in a web browser. When it runs outside the desktop app, it loads the libraries from public CDNs.

## Third-party software

Quick Edit bundles these libraries: JSZip, SheetJS, pdf-lib, PDF.js, mammoth, marked, Turndown, jsPDF, heic2any, pako and UTIF. It also bundles fonts from Fontsource under the SIL Open Font License. Their licence files are copied to `app/vendor/licenses` in every build.
