package com.folioo.homeserver

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.speech.ModelDownloadListener
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.webkit.WebMessage
import android.webkit.WebMessagePort
import android.webkit.WebView
import org.json.JSONObject
import java.util.Locale
import java.util.UUID

internal class VoiceBridge(
    private val context: Context,
    private val requestMicrophone: ((Boolean) -> Unit) -> Unit,
) {
    private val handler = Handler(Looper.getMainLooper())
    private var port: WebMessagePort? = null
    private var recognizer: SpeechRecognizer? = null
    private var speaker: TextToSpeech? = null
    private var speechReady = false
    private var pendingSpeech: String? = null
    private var utterance = 0
    private var generation = 0
    private var foreground = true
    private var pageGeneration = 0

    fun connect(view: WebView, origin: Uri) {
        disconnect()
        val ticket = pageGeneration
        val handshake = "hs-native-voice-" + UUID.randomUUID()
        view.evaluateJavascript("""
            (() => {
                if (window.location.origin !== new URL(${JSONObject.quote(origin.toString())}).origin) return;
                window.addEventListener('message', function receive(event) {
                    if (event.data !== ${JSONObject.quote(handshake)} || !event.ports[0]) return;
                    window.removeEventListener('message', receive);
                    window.hsVoicePort?.close();
                    window.hsVoicePort = event.ports[0];
                    window.dispatchEvent(new Event('hs-voice-ready'));
                });
            })();
        """.trimIndent()) {
            if (ticket != pageGeneration) return@evaluateJavascript
            if (view.url?.let { Uri.parse(it).let { url -> url.scheme == origin.scheme &&
                    url.host.equals(origin.host, true) && url.port == origin.port } } != true) return@evaluateJavascript
            val (native, page) = view.createWebMessageChannel()
            port = native
            native.setWebMessageCallback(object : WebMessagePort.WebMessageCallback() {
                override fun onMessage(sender: WebMessagePort, message: WebMessage) {
                    if (port !== sender || !foreground) return
                    val data = runCatching { JSONObject(message.data.orEmpty()) }.getOrNull() ?: return
                    when (data.optString("type")) {
                        "listen" -> {
                            val ticket = ++generation
                            requestMicrophone { granted ->
                                if (ticket != generation || !foreground || port !== sender) return@requestMicrophone
                                if (granted) listen() else send("error", "Microphone permission was denied.")
                            }
                        }
                        "download" -> downloadSpeechModel()
                        "stop" -> stop()
                        "speak" -> speak(data.optString("text").take(3500))
                    }
                }
            })
            view.postWebMessage(WebMessage(handshake, arrayOf(page)), origin)
        }
    }

    private fun listen() {
        recognizer?.destroy()
        recognizer = null
        if (Build.VERSION.SDK_INT < 31 || !SpeechRecognizer.isOnDeviceRecognitionAvailable(context)) {
            send("error", "On-device speech recognition is unavailable. Install or enable an offline English speech engine on Android.")
            return
        }
        val instance = runCatching { SpeechRecognizer.createOnDeviceSpeechRecognizer(context) }.getOrElse {
            send("error", "Couldn’t open the on-device speech engine.")
            return
        }
        recognizer = instance
        instance.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) { if (recognizer === instance) send("ready") }
            override fun onResults(results: Bundle?) {
                if (recognizer !== instance) return
                val text = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()
                send("result", text)
                send("end")
            }

            override fun onError(error: Int) {
                if (recognizer !== instance) return
                when (error) {
                    SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> send("end")
                    SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE, SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED ->
                        send("error", "Install offline English recognition in Android speech settings.")
                    else -> send("error", "Speech recognition stopped (Android error $error). Try the microphone again.")
                }
            }

            override fun onBeginningOfSpeech() {}
            private var lastLevel = 0L
            override fun onRmsChanged(rmsdB: Float) {
                val now = SystemClock.uptimeMillis()
                if (recognizer !== instance || !rmsdB.isFinite() || now - lastLevel < 50) return
                lastLevel = now
                send("level", ((rmsdB - 1f) / 10f).coerceIn(0f, 1f).toString())
            }
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {}
            override fun onPartialResults(partialResults: Bundle?) {}
            override fun onEvent(eventType: Int, params: Bundle?) {}
        })
        runCatching {
            instance.startListening(englishRecognition())
        }.onFailure { send("error", "Couldn’t start the microphone.") }
    }

    private fun englishRecognition() = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-US")
    }

    private fun downloadSpeechModel() {
        if (Build.VERSION.SDK_INT < 33 || !SpeechRecognizer.isOnDeviceRecognitionAvailable(context)) {
            send("setup", "Open Android speech settings to install offline English recognition.")
            return
        }
        stop()
        val instance = runCatching { SpeechRecognizer.createOnDeviceSpeechRecognizer(context) }.getOrElse {
            send("setup", "Couldn’t open Android speech setup.")
            return
        }
        recognizer = instance
        runCatching {
            if (Build.VERSION.SDK_INT >= 34) {
                instance.triggerModelDownload(englishRecognition(), context.mainExecutor, object : ModelDownloadListener {
                    override fun onProgress(percent: Int) = report("Downloading offline English… $percent%")
                    override fun onSuccess() = report("Offline English is ready. Test your microphone.")
                    override fun onScheduled() = report("Android scheduled the download. Try the microphone once it finishes.")
                    override fun onError(error: Int) = report("Android couldn’t download offline English (error $error). Check Android speech settings.")
                    private fun report(message: String) {
                        if (recognizer === instance) send("setup", message)
                    }
                })
            } else {
                instance.triggerModelDownload(englishRecognition())
                send("setup", "Android was asked to download offline English. Test your microphone once it finishes.")
            }
        }.onFailure { send("setup", "Android couldn’t start the download. Check Android speech settings.") }
    }

    private fun speak(text: String) {
        pendingSpeech = text
        if (speechReady) {
            playPending()
        } else if (speaker == null) {
            speaker = TextToSpeech(context.applicationContext) { status ->
                handler.post {
                    val engine = speaker ?: return@post
                    val voice = engine.voices.orEmpty().filter { !it.isNetworkConnectionRequired && it.locale.language == "en" }
                        .maxByOrNull { if (it.locale == Locale.US) it.quality + 1000 else it.quality }
                    if (status != TextToSpeech.SUCCESS || voice == null || engine.setVoice(voice) != TextToSpeech.SUCCESS) {
                        pendingSpeech = null
                        engine.shutdown()
                        speaker = null
                        send("speech-error", "Install an offline English text-to-speech voice in Android settings.")
                        return@post
                    }
                    speechReady = true
                    engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                        override fun onStart(id: String) {}
                        override fun onDone(id: String) { complete(id, false) }
                        @Deprecated("Android callback")
                        override fun onError(id: String) { complete(id, true) }
                        private fun complete(id: String, failed: Boolean) {
                            handler.post {
                                if (id == utterance.toString()) {
                                    if (failed) send("speech-error", "The Android speaker couldn’t play this reply.")
                                    else send("spoken")
                                }
                            }
                        }
                    })
                    playPending()
                }
            }
        }
    }

    private fun playPending() {
        val text = pendingSpeech ?: return
        pendingSpeech = null
        if (speaker?.speak(text, TextToSpeech.QUEUE_FLUSH, null, (++utterance).toString()) != TextToSpeech.SUCCESS) {
            send("speech-error", "The Android speaker couldn’t play this reply.")
        }
    }

    private fun send(type: String, text: String = "") {
        runCatching { port?.postMessage(WebMessage(JSONObject().put("type", type).put("text", text).toString())) }
    }

    private fun stop() {
        generation++
        utterance++
        val active = recognizer
        recognizer = null
        active?.destroy()
        pendingSpeech = null
        speaker?.stop()
    }

    fun setForeground(active: Boolean) {
        foreground = active
        if (!active) {
            stop()
            send("paused")
        }
    }

    fun disconnect() {
        pageGeneration++
        stop()
        port?.close()
        port = null
    }

    fun close() {
        disconnect()
        speaker?.shutdown()
        speaker = null
        speechReady = false
    }
}
