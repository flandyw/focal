# Focal Branding

## The Mark: Study Grid

Four rounded tiles (three filled study blocks and one checked off) represent planned study getting completed.

- `focal-icon.svg`: blue tile used as the primary app icon (desktop, PWA, Apple touch, and notifications).
- `focal-mark-light.svg`: pale blue tile for light external backgrounds.

Inside the app, `src/components/focal-mark.tsx` renders the mark using `currentColor` and `--card`, automatically adapting to the active accent colour, sidebar tint, and light/dark theme.

In `public/`:

- `public/focal-icon.svg` mirrors the main app icon.
- `public/favicon.svg` bundles both variants and switches via `prefers-color-scheme`.
- `public/apple-touch-icon.svg` is the full-bleed variant for iOS and maskable PWA icons.

## Palette

| Role | Hex | Usage |
| --- | --- | --- |
| Blue | `#2A5FC4` | Default accent (light `--primary`) and app icon tile |
| Deep blue | `#173A85` | Bottom of the app icon tile gradient (icon only) |
| Sky | `#AFC6EE` | Secondary tiles |
| Mist | `#E1E9F8` | Light icon tile |
| White | `#FFFFFF` | Tiles and check mark on blue |

The app interface itself stays flat; only the app icon tile uses a gradient.

## Wordmark

Lowercase `focal` set in the heading font (`font-heading`, semibold), paired with the Study Grid mark on the left (see `src/components/app-navigation.tsx`).

## Regenerating Icons

```sh
bun run tauri icon branding/focal-icon.svg -o src-tauri/icons
mv src-tauri/icons/icon.icns src-tauri/icons/focal.icns
rm -rf src-tauri/icons/android
bunx tauri icon public/focal-icon.svg -o /tmp/a --png 192,512          # public/icon-*.png
bunx tauri icon public/apple-touch-icon.svg -o /tmp/m --png 180,192,512 # apple-touch-icon.png, icon-maskable-*.png
```

`public/badge-96.png` is a white grid on a transparent background because Android reads only the alpha channel for notification badges. Bump `CACHE` in `public/sw.js` after regenerating PWA icons.

## macOS Icon Wiring and Cache Reset

`src-tauri/tauri.conf.json` bundles `icons/focal.icns`, and Tauri sets `CFBundleIconFile` in `Contents/Info.plist` to point at it (`WidgetInfo.plist` only adds URL schemes). Dock, Finder, and Launchpad read this bundle icon rather than the sidebar SVG. Naming the file `focal.icns` ensures icon updates change the plist reference, so keep the rename step above.

`scripts/build-macos-widget.ts` copies `focal.icns` into the widget extension's `Contents/Resources` and sets `CFBundleIconFile` before signing. The publisher helper has no app bundle, and widgets use SF Symbols for illustrations.

There is no Xcode project or `Assets.xcassets`; macOS reads the bundled ICNS (16 to 1024 px including Retina) directly. If an old icon persists after installing an update, verify the installed bundle first:

```sh
/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' /Applications/Focal.app/Contents/Info.plist
/usr/libexec/PlistBuddy -c 'Print :CFBundleIconFile' /Applications/Focal.app/Contents/Info.plist
open /Applications/Focal.app/Contents/Resources/focal.icns
```

If `focal.icns` is correct, refresh LaunchServices, Dock, and Finder:

```sh
touch /Applications/Focal.app
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f /Applications/Focal.app
killall Dock
killall Finder
```

If macOS still displays a cached icon, clear IconServices caches, re-register, and restart your Mac (Dock preferences and Launchpad layout are preserved):

```sh
sudo rm -rf /Library/Caches/com.apple.iconservices.store
find "$(getconf DARWIN_USER_CACHE_DIR)" -name 'com.apple.iconservices*' -exec rm -rf {} +
find "$(getconf DARWIN_USER_CACHE_DIR)" -name 'com.apple.dock.iconcache' -delete
touch /Applications/Focal.app
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f /Applications/Focal.app
killall iconservicesagent 2>/dev/null || true
killall Dock
killall Finder
```

If the Dock still launches an older copy, remove that Dock item, open `/Applications/Focal.app` directly, and re-pin it.
