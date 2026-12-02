# Home Server for Android

The Kotlin Android app opens your server's own Home Server dashboard. Enter a
private IPv4 address for Wi-Fi access (HTTP defaults to port 8080) or the full
HTTPS dashboard address for remote access, then sign in. **Change server** takes
you back to the address screen.

The dashboard's mobile menu includes Storage, Services, Containers, Game
servers, Assistant, and Agents. Storage opens the Android document picker for
uploads. LAN HTTP downloads stream to a location you pick. HTTPS downloads run
in Android Download Manager. Game provisioning and
controls use the connected server's Pterodactyl configuration. Assistant and
Agents use the AI providers configured on that server.

Open **Voice** to test your microphone and speaker, check Gemini setup, and
start listening for **Hello**. Android voice requires Android 12 or newer with
on-device English recognition and an offline English text-to-speech voice.
Listening stops when you leave Voice or put the app in the background. The
server needs a Gemini API key and the matching dashboard and backend update.

Build with JDK 17 or newer and Android SDK 37 using
`./gradlew :app:assembleDebug` from this directory. The debug APK is written to
`app/build/outputs/apk/debug/app-debug.apk`.

Signed APKs are available in GitHub Releases. The app ID is
`com.folioo.homeserver`. Future APKs must use the same signing key to install as
updates.
