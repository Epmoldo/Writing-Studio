# Writing Studio

A standalone writing workspace extracted from Lexio.

## Requirements

- Node.js 20 or newer
- npm

## Run in the browser

```bash
npm install
npm run dev
```

Create a production web build with `npm run build`.

## Build the Linux desktop AppImage

1. Download the Writing Studio icon PNG and place it at `build/icon.png` in the project.
2. Install dependencies and build the AppImage:

```bash
npm install
npm run dist:linux
```

The packaged application will be created in the `release/` directory. The AppImage is portable and can be moved elsewhere; make it executable if your file manager does not do so automatically:

```bash
chmod +x release/Writing-Studio-0.1.0-x86_64.AppImage
```

Run it with:

```bash
./release/Writing-Studio-0.1.0-x86_64.AppImage
```

The Linux AppImage build is intended to be run on Linux. On some distributions, launching AppImages requires FUSE 2 compatibility libraries.

## Notes

The Electron desktop build loads the production Vite app locally. It does not require a development server or an internet connection to open the writing workspace. Online features inside the app, such as translation, still require internet access.
