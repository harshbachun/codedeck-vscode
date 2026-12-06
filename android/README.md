# Tablet Companion Android app

> [Home](../Home.md) · [README](../README.md) · [Changelog](../docs/CHANGELOG.md)

A thin WebView app that shows the dashboard served by the VS Code extension. Plain Java, no AndroidX, no Gradle.
It has a native start screen (laptop address, remembered), then loads `http://<address>/` full screen.
Only the same host and port may be navigated to; the only permission is INTERNET.

## Build

Requires the Android SDK build-tools 36.0.0, platform android-35 and Android Studio's bundled JDK
(absolute paths are set at the top of `build.ps1`). Nothing is downloaded.

    powershell -ExecutionPolicy Bypass -File android\build.ps1

Output: `android/build/tablet-companion-0.1.0.apk` (signed with the debug keystore, then verified).

## Install

    adb install -r android\build\tablet-companion-0.1.0.apk

Over wireless debugging, run `adb reverse tcp:47615 tcp:47615` and use `127.0.0.1:47615`.
On home Wi-Fi use the laptop's address, e.g. `192.168.1.20:47615`.
