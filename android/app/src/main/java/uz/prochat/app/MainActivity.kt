package uz.prochat.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.Ringtone
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import org.json.JSONObject

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var loadingOverlay: FrameLayout
    private lateinit var errorOverlay: LinearLayout
    private lateinit var errorMessageView: TextView

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingWebPermissionRequest: PermissionRequest? = null
    private var audioFocusRequest: AudioFocusRequest? = null
    private var isCallAudioActive = false
    private var pendingConversationId: String? = null
    private var isMainPageLoaded = false
    private var activeRingtone: Ringtone? = null
    private var lastMessageToneAt = 0L

    private val prefs by lazy {
        getSharedPreferences(ProchatNotificationService.PREFS_NAME, Context.MODE_PRIVATE)
    }

    private val audioFocusListener = AudioManager.OnAudioFocusChangeListener { }

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = filePathCallback
        filePathCallback = null
        if (callback == null) return@registerForActivityResult

        if (result.resultCode != Activity.RESULT_OK || result.data == null) {
            callback.onReceiveValue(null)
            return@registerForActivityResult
        }

        val data = result.data!!
        val uris = mutableListOf<Uri>()
        val clipData = data.clipData
        if (clipData != null) {
            for (i in 0 until clipData.itemCount) {
                uris.add(clipData.getItemAt(i).uri)
            }
        } else if (data.data != null) {
            uris.add(data.data!!)
        }
        callback.onReceiveValue(if (uris.isNotEmpty()) uris.toTypedArray() else null)
    }

    private val runtimePermissionsLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        val req = pendingWebPermissionRequest
        pendingWebPermissionRequest = null
        if (req == null) return@registerForActivityResult

        val allowedResources = mutableListOf<String>()
        for (res in req.resources) {
            when (res) {
                PermissionRequest.RESOURCE_AUDIO_CAPTURE -> {
                    if (grants[Manifest.permission.RECORD_AUDIO] == true ||
                        hasPermission(Manifest.permission.RECORD_AUDIO)
                    ) {
                        allowedResources.add(res)
                    }
                }
                PermissionRequest.RESOURCE_VIDEO_CAPTURE -> {
                    if (grants[Manifest.permission.CAMERA] == true ||
                        hasPermission(Manifest.permission.CAMERA)
                    ) {
                        allowedResources.add(res)
                    }
                }
                else -> allowedResources.add(res)
            }
        }

        if (allowedResources.isNotEmpty()) {
            req.grant(allowedResources.toTypedArray())
        } else {
            req.deny()
            Toast.makeText(
                this,
                "Qo‘ng‘iroq va ovozli xabar uchun mikrofon/kamera ruxsati kerak",
                Toast.LENGTH_LONG
            ).show()
        }
    }

    inner class ProchatJsBridge {
        private fun isTrustedOrigin(): Boolean {
            val currentHost = try {
                Uri.parse(webView.url ?: "").host
            } catch (_: Exception) {
                null
            }
            val serverHost = try {
                Uri.parse(getServerUrl()).host
            } catch (_: Exception) {
                null
            }
            return !currentHost.isNullOrEmpty() && currentHost == serverHost
        }

        @JavascriptInterface
        fun setCallAudioActive(active: Boolean, preferSpeaker: Boolean) {
            runOnUiThread {
                if (!isTrustedOrigin()) return@runOnUiThread
                applyCallAudioState(active, preferSpeaker)
            }
        }

        @JavascriptInterface
        fun setActiveConversation(conversationId: String?) {
            runOnUiThread {
                if (!isTrustedOrigin()) return@runOnUiThread
                ProchatNotificationService.activeConversationId =
                    conversationId?.trim()?.takeIf { it.isNotEmpty() }
            }
        }

        @JavascriptInterface
        fun syncAuthSession() {
            runOnUiThread {
                if (!isTrustedOrigin()) return@runOnUiThread
                syncSessionAndNotificationService()
            }
        }

        @JavascriptInterface
        fun startIncomingRingtone() {
            runOnUiThread {
                if (!isTrustedOrigin()) return@runOnUiThread
                startNativeIncomingRingtone()
            }
        }

        @JavascriptInterface
        fun stopRingtone() {
            runOnUiThread {
                if (!isTrustedOrigin()) return@runOnUiThread
                stopNativeRingtone()
            }
        }

        @JavascriptInterface
        fun playMessageTone() {
            runOnUiThread {
                if (!isTrustedOrigin()) return@runOnUiThread
                playNativeMessageTone()
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val root = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#070912"))
            fitsSystemWindows = true
        }

        webView = WebView(this)
        setupWebView(webView)
        root.addView(
            webView,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )

        loadingOverlay = buildLoadingOverlay()
        errorOverlay = buildErrorOverlay()
        root.addView(loadingOverlay)
        root.addView(errorOverlay)

        setContentView(root)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    moveTaskToBack(true)
                }
            }
        })

        // Pre-request mic, camera, and notification permission (Android 13+)
        requestInitialPermissionsIfNeeded()
        handleNotificationExtras(intent)

        if (intent?.action == "uz.prochat.app.OPEN_SETTINGS") {
            loadServerUrl()
            showServerUrlDialog()
        } else {
            loadServerUrl()
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (intent.action == "uz.prochat.app.OPEN_SETTINGS") {
            showServerUrlDialog()
            return
        }
        handleNotificationExtras(intent)
        dispatchPendingConversationIfReady()
    }

    override fun onResume() {
        super.onResume()
        ProchatNotificationService.isAppInForeground = true
        ProchatNotificationService.cancelActiveCallNotification(this)
        syncSessionAndNotificationService()
    }

    override fun onPause() {
        ProchatNotificationService.isAppInForeground = false
        stopNativeRingtone()
        CookieManager.getInstance().flush()
        syncSessionAndNotificationService()
        super.onPause()
    }

    override fun onDestroy() {
        stopNativeRingtone()
        applyCallAudioState(false, false)
        super.onDestroy()
    }

    private fun handleNotificationExtras(intent: Intent?) {
        if (intent == null) return
        val convId = intent.getStringExtra(ProchatNotificationService.EXTRA_CONVERSATION_ID)
        if (!convId.isNullOrBlank()) {
            pendingConversationId = convId
            ProchatNotificationService.cancelConversationNotification(this, convId)
        }
        val callId = intent.getStringExtra(ProchatNotificationService.EXTRA_CALL_ID)
        if (!callId.isNullOrBlank()) {
            ProchatNotificationService.cancelActiveCallNotification(this)
        }
    }

    private fun dispatchPendingConversationIfReady() {
        val convId = pendingConversationId ?: return
        if (!isMainPageLoaded) return
        pendingConversationId = null
        val safeJson = JSONObject.quote(convId)
        webView.evaluateJavascript(
            "window.dispatchEvent(new CustomEvent('prochat:open-conversation',{detail:{conversationId:$safeJson}}));",
            null
        )
    }

    private fun getServerUrl(): String {
        val saved = prefs.getString(ProchatNotificationService.KEY_SERVER_URL, null)?.trim()
        return if (!saved.isNullOrEmpty()) saved else BuildConfig.DEFAULT_SERVER_URL
    }

    private fun loadServerUrl() {
        isMainPageLoaded = false
        errorOverlay.visibility = View.GONE
        loadingOverlay.visibility = View.VISIBLE
        val baseUrl = getServerUrl().trimEnd('/')
        prefs.edit().putString(ProchatNotificationService.KEY_SERVER_URL, baseUrl).apply()

        val convId = pendingConversationId
        val targetUrl = if (!convId.isNullOrBlank()) {
            pendingConversationId = null
            "$baseUrl/?convId=${Uri.encode(convId)}"
        } else {
            baseUrl
        }
        webView.loadUrl(targetUrl)
    }

    private fun syncSessionAndNotificationService() {
        try {
            val baseUrl = getServerUrl().trimEnd('/')
            val cookie = CookieManager.getInstance().getCookie(baseUrl)
            prefs.edit().putString(ProchatNotificationService.KEY_SERVER_URL, baseUrl).apply()

            if (!cookie.isNullOrBlank() && cookie.contains("prochat_sid=")) {
                val prevCookie = prefs.getString(ProchatNotificationService.KEY_AUTH_COOKIE, null)
                prefs.edit().putString(ProchatNotificationService.KEY_AUTH_COOKIE, cookie).apply()
                if (prevCookie != cookie || ProchatNotificationService.isAppInForeground) {
                    val startIntent = Intent(this, ProchatNotificationService::class.java).apply {
                        action = ProchatNotificationService.ACTION_START
                    }
                    ContextCompat.startForegroundService(this, startIntent)
                }
            } else {
                prefs.edit().remove(ProchatNotificationService.KEY_AUTH_COOKIE).apply()
                val stopIntent = Intent(this, ProchatNotificationService::class.java).apply {
                    action = ProchatNotificationService.ACTION_STOP
                }
                startService(stopIntent)
            }
        } catch (_: Exception) {
        }
    }

    private fun hasPermission(perm: String): Boolean {
        return ContextCompat.checkSelfPermission(this, perm) == PackageManager.PERMISSION_GRANTED
    }

    private fun requestInitialPermissionsIfNeeded() {
        val missing = mutableListOf<String>()
        if (!hasPermission(Manifest.permission.RECORD_AUDIO)) {
            missing.add(Manifest.permission.RECORD_AUDIO)
        }
        if (!hasPermission(Manifest.permission.CAMERA)) {
            missing.add(Manifest.permission.CAMERA)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            !hasPermission(Manifest.permission.POST_NOTIFICATIONS)
        ) {
            missing.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        if (missing.isNotEmpty()) {
            runtimePermissionsLauncher.launch(missing.toTypedArray())
        }
    }

    private fun getVibratorCompat(): Vibrator? {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val vm = getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager
                vm.defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun startNativeIncomingRingtone() {
        if (!ProchatNotificationService.isAppInForeground) return
        stopNativeRingtone()
        try {
            val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
            if (am.ringerMode == AudioManager.RINGER_MODE_NORMAL) {
                val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
                    ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
                val ringtone = RingtoneManager.getRingtone(applicationContext, uri)
                if (ringtone != null) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        ringtone.isLooping = true
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                        ringtone.audioAttributes = AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build()
                    }
                    ringtone.play()
                    activeRingtone = ringtone
                }
            }
            if (am.ringerMode != AudioManager.RINGER_MODE_SILENT) {
                val vib = getVibratorCompat()
                val pattern = longArrayOf(0, 500, 350, 500, 1000)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vib?.vibrate(VibrationEffect.createWaveform(pattern, 0))
                } else {
                    @Suppress("DEPRECATION")
                    vib?.vibrate(pattern, 0)
                }
            }
        } catch (_: Exception) {
        }
    }

    private fun stopNativeRingtone() {
        try {
            activeRingtone?.stop()
        } catch (_: Exception) {
        } finally {
            activeRingtone = null
        }
        try {
            getVibratorCompat()?.cancel()
        } catch (_: Exception) {
        }
    }

    private fun playNativeMessageTone() {
        if (!ProchatNotificationService.isAppInForeground) return
        val now = System.currentTimeMillis()
        if (now - lastMessageToneAt < 700L) return
        lastMessageToneAt = now
        try {
            val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
            if (am.ringerMode == AudioManager.RINGER_MODE_NORMAL) {
                val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
                val tone = RingtoneManager.getRingtone(applicationContext, uri)
                if (tone != null) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                        tone.audioAttributes = AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build()
                    }
                    tone.play()
                }
            } else if (am.ringerMode == AudioManager.RINGER_MODE_VIBRATE) {
                val vib = getVibratorCompat()
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vib?.vibrate(VibrationEffect.createOneShot(90, VibrationEffect.DEFAULT_AMPLITUDE))
                } else {
                    @Suppress("DEPRECATION")
                    vib?.vibrate(90)
                }
            }
        } catch (_: Exception) {
        }
    }

    private fun applyCallAudioState(active: Boolean, preferSpeaker: Boolean) {
        try {
            val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
            if (active) {
                stopNativeRingtone()
                window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                if (!isCallAudioActive) {
                    isCallAudioActive = true
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        val attrs = AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build()
                        val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                            .setAudioAttributes(attrs)
                            .setOnAudioFocusChangeListener(audioFocusListener)
                            .build()
                        audioFocusRequest = req
                        am.requestAudioFocus(req)
                    } else {
                        @Suppress("DEPRECATION")
                        am.requestAudioFocus(
                            audioFocusListener,
                            AudioManager.STREAM_VOICE_CALL,
                            AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
                        )
                    }
                }

                am.mode = AudioManager.MODE_IN_COMMUNICATION

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    val devices = am.availableCommunicationDevices
                    val externalDevice = devices.firstOrNull {
                        it.type == AudioDeviceInfo.TYPE_BLE_HEADSET ||
                            it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
                            it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
                            it.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
                            it.type == AudioDeviceInfo.TYPE_USB_HEADSET
                    }
                    val targetDevice = externalDevice ?: if (preferSpeaker) {
                        devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
                    } else {
                        devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE }
                    }
                    if (targetDevice != null) {
                        am.setCommunicationDevice(targetDevice)
                    }
                } else {
                    @Suppress("DEPRECATION")
                    val hasWiredOrBt = am.isWiredHeadsetOn || am.isBluetoothScoOn || am.isBluetoothA2dpOn
                    @Suppress("DEPRECATION")
                    am.isSpeakerphoneOn = !hasWiredOrBt && preferSpeaker
                }
            } else {
                window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                if (isCallAudioActive) {
                    isCallAudioActive = false
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                        am.clearCommunicationDevice()
                    } else {
                        @Suppress("DEPRECATION")
                        am.isSpeakerphoneOn = false
                    }
                    am.mode = AudioManager.MODE_NORMAL
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        audioFocusRequest?.let { am.abandonAudioFocusRequest(it) }
                        audioFocusRequest = null
                    } else {
                        @Suppress("DEPRECATION")
                        am.abandonAudioFocus(audioFocusListener)
                    }
                }
            }
        } catch (_: Exception) {
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView(wv: WebView) {
        wv.setBackgroundColor(Color.parseColor("#070912"))
        wv.setLayerType(View.LAYER_TYPE_HARDWARE, null)

        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(wv, true)

        wv.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = true
            allowContentAccess = true
            javaScriptCanOpenWindowsAutomatically = true
            setSupportMultipleWindows(false)
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            useWideViewPort = true
            loadWithOverviewMode = true
            cacheMode = WebSettings.LOAD_DEFAULT
        }

        wv.addJavascriptInterface(ProchatJsBridge(), "ProchatAndroid")

        wv.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val url = request?.url ?: return false
                val serverHost = Uri.parse(getServerUrl()).host
                return if (url.host == serverHost || url.scheme == "blob" || url.scheme == "data") {
                    false
                } else {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, url))
                    } catch (_: Exception) {
                    }
                    true
                }
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                isMainPageLoaded = true
                loadingOverlay.visibility = View.GONE
                CookieManager.getInstance().flush()
                syncSessionAndNotificationService()
                dispatchPendingConversationIfReady()
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                if (request?.isForMainFrame == true) {
                    loadingOverlay.visibility = View.GONE
                    val desc = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        error?.description?.toString()?.takeIf { it.isNotBlank() }
                    } else null
                    val suffix = if (desc != null) "\n($desc)" else ""
                    errorMessageView.text =
                        "Serverga ulanib bo‘lmadi (${getServerUrl()}).\nInternet yoki server ishlayotganini tekshiring.$suffix"
                    errorOverlay.visibility = View.VISIBLE
                }
            }
        }

        wv.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                runOnUiThread {
                    val neededAndroidPerms = mutableListOf<String>()
                    for (res in request.resources) {
                        if (res == PermissionRequest.RESOURCE_AUDIO_CAPTURE &&
                            !hasPermission(Manifest.permission.RECORD_AUDIO)
                        ) {
                            neededAndroidPerms.add(Manifest.permission.RECORD_AUDIO)
                        }
                        if (res == PermissionRequest.RESOURCE_VIDEO_CAPTURE &&
                            !hasPermission(Manifest.permission.CAMERA)
                        ) {
                            neededAndroidPerms.add(Manifest.permission.CAMERA)
                        }
                    }

                    if (neededAndroidPerms.isEmpty()) {
                        request.grant(request.resources)
                    } else {
                        pendingWebPermissionRequest = request
                        runtimePermissionsLauncher.launch(neededAndroidPerms.toTypedArray())
                    }
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback

                val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                }
                return try {
                    fileChooserLauncher.launch(Intent.createChooser(intent, "Fayl tanlash"))
                    true
                } catch (_: Exception) {
                    this@MainActivity.filePathCallback = null
                    false
                }
            }
        }

        wv.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            try {
                val request = DownloadManager.Request(Uri.parse(url))
                val filename = URLUtil.guessFileName(url, contentDisposition, mimeType)
                val cookies = CookieManager.getInstance().getCookie(url)
                if (!cookies.isNullOrEmpty()) {
                    request.addRequestHeader("Cookie", cookies)
                }
                request.addRequestHeader("User-Agent", userAgent)
                request.setTitle(filename)
                request.setDescription("PROCHAT orqali yuklab olinmoqda...")
                request.setNotificationVisibility(
                    DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                )
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename)
                val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                dm.enqueue(request)
                Toast.makeText(this, "Fayl yuklab olinmoqda: $filename", Toast.LENGTH_SHORT).show()
            } catch (_: Exception) {
                Toast.makeText(this, "Faylni yuklab olib bo‘lmadi", Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun showServerUrlDialog() {
        val input = EditText(this).apply {
            setText(getServerUrl())
            hint = "https://..."
            setSingleLine(true)
            setTextColor(Color.WHITE)
            setHintTextColor(Color.GRAY)
        }
        val pad = (20 * resources.displayMetrics.density).toInt()
        val container = FrameLayout(this).apply {
            setPadding(pad, pad / 2, pad, 0)
            addView(input)
        }

        AlertDialog.Builder(this)
            .setTitle("PROCHAT Server manzili")
            .setMessage("Yangi server yoki Cloudflare Tunnel havolasini kiriting:")
            .setView(container)
            .setPositiveButton("Saqlash va ulanish") { _, _ ->
                val nextUrl = input.text.toString().trim().trimEnd('/')
                if (nextUrl.startsWith("http://") || nextUrl.startsWith("https://")) {
                    prefs.edit().putString(ProchatNotificationService.KEY_SERVER_URL, nextUrl).apply()
                    loadServerUrl()
                } else {
                    Toast.makeText(
                        this,
                        "Manzil https:// yoki http:// bilan boshlanishi kerak",
                        Toast.LENGTH_SHORT
                    ).show()
                }
            }
            .setNegativeButton("Bekor qilish", null)
            .show()
    }

    private fun buildLoadingOverlay(): FrameLayout {
        val layout = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#070912"))
        }
        val inner = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
        }
        val title = TextView(this).apply {
            text = "PROCHAT"
            textSize = 26f
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
        }
        val sub = TextView(this).apply {
            text = "Ulanmoqda..."
            textSize = 14f
            setTextColor(Color.parseColor("#94A3B8"))
            gravity = Gravity.CENTER
            setPadding(0, 12, 0, 32)
        }
        val bar = ProgressBar(this)
        inner.addView(title)
        inner.addView(sub)
        inner.addView(bar)
        layout.addView(
            inner,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        return layout
    }

    private fun buildErrorOverlay(): LinearLayout {
        val pad = (28 * resources.displayMetrics.density).toInt()
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.parseColor("#070912"))
            setPadding(pad, pad, pad, pad)
            visibility = View.GONE
        }

        val title = TextView(this).apply {
            text = "Aloqa uzildi"
            textSize = 22f
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
        }
        errorMessageView = TextView(this).apply {
            text = "Serverga ulanib bo‘lmadi"
            textSize = 14f
            setTextColor(Color.parseColor("#94A3B8"))
            gravity = Gravity.CENTER
            setPadding(0, 16, 0, 32)
        }
        val retryBtn = Button(this).apply {
            text = "Qayta urinish"
            setOnClickListener { loadServerUrl() }
        }
        val changeUrlBtn = Button(this).apply {
            text = "Server manzilini o‘zgartirish"
            setOnClickListener { showServerUrlDialog() }
        }
        layout.addView(title)
        layout.addView(errorMessageView)
        layout.addView(retryBtn)
        layout.addView(changeUrlBtn)
        return layout
    }
}
