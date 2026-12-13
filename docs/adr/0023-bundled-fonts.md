# 0023. Fonts ship inside the app build, as files in the repo

- Status: Accepted
- Date: 2026-12-12
- Feature: specs/023-scoreboard-look

## Context
The Scoreboard look (023) uses Inter for body text and Barlow Condensed for page titles and times. Until now the app used the system font. Fonts can reach a React Native app three ways: loaded from the network at run time, loaded from the app's JavaScript assets at start (`useFonts`), or embedded in the native build. `expo-font` 58 is already in the build (part of `expo`; pod `ExpoFont`), and its config plugin can embed fonts.

## Decision
- The five faces the app uses (Inter Regular, SemiBold, Bold; Barlow Condensed Bold, ExtraBold) are committed under `apps/mobile/assets/fonts/`, each file named after its PostScript name (`Inter-Regular.ttf`), with each family's SIL OFL 1.1 licence and a `SOURCES.md` giving where each came from (`@expo-google-fonts/inter@0.4.3`, `@expo-google-fonts/barlow-condensed@0.4.1`, both Google Fonts builds) and its sha256.
- They are embedded by the `expo-font` config plugin in `app.config.ts`. The theme names faces by PostScript name, which is also the Android family name because the files carry that name.
- With a named face, text sets no `fontWeight` (the face carries the weight).
- No new npm dependency is added.

## Alternatives considered
- `@expo-google-fonts/*` as dependencies with `useFonts` at start: no rebuild, but the splash must wait for the fonts on every cold start and the phone tests can begin before text settles. Two packages that ship dozens of unused faces.
- The same packages as dependencies, embedded through the plugin: works, but the files' names (`Inter_400Regular`) differ from their PostScript names, so iOS and Android would need different family names in the theme.
- Network loading (Google Fonts): a request to a third party from a children's app on every start (Principle IX's spirit), and no text font offline.

## Consequences
- The first build after this change is a cold build (about 6 minutes more, once), for `scripts/verify` and for each developer's simulator dev client.
- About 1.2 MB of font files in the repo and in the app.
- A new face or weight means copying one more file, recording it in `SOURCES.md` and adding it to the plugin list.
- Looks that don't use these fonts (Calm) keep the system font; the files stay in the build.
