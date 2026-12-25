# Android setup

- Open `android/` in Android Studio, or build from CLI:
  `cd android && .\gradlew.bat assembleDebug`
  APK: `android/app/build/outputs/apk/debug/app-debug.apk`
- Requires Android SDK platform 36 and JDK 17+ (Android Studio's bundled JBR is fine).
- Min SDK 29 (Android 10). Target/compile SDK 36.
- Install on the phone, then use the in-app Permissions tab:
  screen-share consent is requested per session via Android's dialog;
  notification access / accessibility are opened in system Settings by you.
- USB development: enable Developer options → USB debugging on the phone.
