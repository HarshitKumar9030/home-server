# Home Server for Android

A native Kotlin and Jetpack Compose client for a running Home Server installation.
Open this directory in Android Studio, or run `./gradlew :app:assembleDebug`
with JDK 17 or newer and Android SDK 37 installed. The debug APK is written to
`app/build/outputs/apk/debug/app-debug.apk`.

Enter your Home Server address, then sign in with the dashboard password. A bare
private IPv4 address uses HTTP on port 8080 by default. Use private HTTP only on
trusted Wi-Fi. For remote access, enter your server's HTTPS URL. The app saves the
address and keeps credentials and session cookies in memory.

The native client shows live system metrics, browses shared folders, lists Docker
apps, and sends power controls to Pterodactyl servers with a Client API key
configured on the Home Server host. Use the web dashboard for game provisioning,
file uploads and downloads, the AI assistant, and terminal access.

Signed APKs are available in the repository's GitHub Releases. The release
package is `com.folioo.homeserver`, which installs separately from the original
`dev.homeserver.mobile` debug build. Retain the private release signing key to
sign future APKs that update this package in place.
