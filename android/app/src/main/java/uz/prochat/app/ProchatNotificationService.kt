package uz.prochat.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.os.IBinder
import android.webkit.CookieManager
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.util.Collections

class ProchatNotificationService : Service() {

    companion object {
        const val PREFS_NAME = "prochat_prefs"
        const val KEY_SERVER_URL = "server_url"
        const val KEY_AUTH_COOKIE = "auth_cookie"

        const val ACTION_START = "uz.prochat.app.action.START_SYNC"
        const val ACTION_STOP = "uz.prochat.app.action.STOP_SYNC"

        const val EXTRA_CONVERSATION_ID = "extra_conversation_id"
        const val EXTRA_CALL_ID = "extra_call_id"

        private const val CHANNEL_SERVICE = "prochat_service"
        private const val CHANNEL_MESSAGES = "prochat_messages"
        private const val CHANNEL_CALLS = "prochat_calls"
        private const val SERVICE_NOTIF_ID = 1001

        @Volatile
        var isAppInForeground: Boolean = false

        @Volatile
        var activeConversationId: String? = null

        @Volatile
        private var lastCallNotificationId: Int? = null

        fun cancelActiveCallNotification(context: Context) {
            val id = lastCallNotificationId ?: return
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.cancel(id)
            lastCallNotificationId = null
        }

        fun cancelConversationNotification(context: Context, conversationId: String) {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.cancel(msgNotifId(conversationId))
        }

        private fun msgNotifId(conversationId: String): Int {
            return 2000 + (conversationId.hashCode() and 0x000FFFFF)
        }

        private fun callNotifId(callId: String): Int {
            return 3000000 + (callId.hashCode() and 0x000FFFFF)
        }
    }

    @Volatile
    private var running = false
    private var workerThread: Thread? = null
    private var activeConn: HttpURLConnection? = null
    private val seenMessageIds = Collections.synchronizedSet(LinkedHashSet<String>())

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        ensureChannels()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        ensureChannels()
        startForegroundSafe()

        if (intent?.action == ACTION_STOP) {
            running = false
            closeActiveConnection()
            stopForegroundCompat()
            stopSelf()
            return START_NOT_STICKY
        }

        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val serverUrl = prefs.getString(KEY_SERVER_URL, null)?.trim()?.takeIf { it.isNotEmpty() }
            ?: BuildConfig.DEFAULT_SERVER_URL
        val cookie = resolveCookie(serverUrl, prefs.getString(KEY_AUTH_COOKIE, null))
        if (cookie.isNullOrEmpty()) {
            running = false
            stopForegroundCompat()
            stopSelf()
            return START_NOT_STICKY
        }

        if (workerThread?.isAlive != true) {
            running = true
            workerThread = Thread({ runStreamLoop() }, "ProchatSseThread").apply {
                isDaemon = true
                start()
            }
        } else {
            // Force immediate reconnect if server URL / cookie changed
            closeActiveConnection()
        }

        return START_STICKY
    }

    override fun onDestroy() {
        running = false
        closeActiveConnection()
        super.onDestroy()
    }

    private fun closeActiveConnection() {
        try {
            activeConn?.disconnect()
        } catch (_: Exception) {
        } finally {
            activeConn = null
        }
    }

    private fun stopForegroundCompat() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
    }

    private fun startForegroundSafe() {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pi = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notif = NotificationCompat.Builder(this, CHANNEL_SERVICE)
            .setSmallIcon(R.drawable.ic_stat_prochat)
            .setContentTitle("PROCHAT")
            .setContentText("Xabar va qo‘ng‘iroqlar uchun fon aloqasi faol")
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setOngoing(true)
            .setSilent(true)
            .setShowWhen(false)
            .setContentIntent(pi)
            .build()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                SERVICE_NOTIF_ID,
                notif,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            )
        } else {
            startForeground(SERVICE_NOTIF_ID, notif)
        }
    }

    private fun ensureChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        val serviceChannel = NotificationChannel(
            CHANNEL_SERVICE,
            "PROCHAT fon xizmati",
            NotificationManager.IMPORTANCE_MIN
        ).apply {
            description = "Ilova yopilganda ham xabar va qo‘ng‘iroqlarni qabul qilish xizmati"
            setShowBadge(false)
            enableLights(false)
            enableVibration(false)
            setSound(null, null)
        }

        val msgSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        val msgAudioAttr = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
        val msgChannel = NotificationChannel(
            CHANNEL_MESSAGES,
            "Yangi xabarlar",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Kelayotgan xabarlar haqida bildirishnoma"
            enableLights(true)
            lightColor = Color.parseColor("#7C3AED")
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 200, 100, 200)
            setSound(msgSound, msgAudioAttr)
            lockscreenVisibility = NotificationCompat.VISIBILITY_PUBLIC
        }

        val callSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
        val callAudioAttr = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
        val callChannel = NotificationChannel(
            CHANNEL_CALLS,
            "Kiruvchi qo‘ng‘iroqlar",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Audio va video qo‘ng‘iroqlar uchun tezkor signal"
            enableLights(true)
            lightColor = Color.parseColor("#10B981")
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 600, 350, 600, 350, 600)
            setSound(callSound, callAudioAttr)
            lockscreenVisibility = NotificationCompat.VISIBILITY_PUBLIC
        }

        nm.createNotificationChannel(serviceChannel)
        nm.createNotificationChannel(msgChannel)
        nm.createNotificationChannel(callChannel)
    }

    private fun resolveCookie(serverUrl: String, fallbackCookie: String?): String? {
        try {
            val webCookie = CookieManager.getInstance().getCookie(serverUrl)
            if (!webCookie.isNullOrBlank()) {
                getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                    .edit()
                    .putString(KEY_AUTH_COOKIE, webCookie)
                    .apply()
                return webCookie
            }
        } catch (_: Exception) {
        }
        return fallbackCookie?.takeIf { it.isNotBlank() }
    }

    private fun runStreamLoop() {
        var backoffMs = 2_000L

        while (running) {
            val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val serverUrl = (prefs.getString(KEY_SERVER_URL, null)?.trim()?.takeIf { it.isNotEmpty() }
                ?: BuildConfig.DEFAULT_SERVER_URL).trimEnd('/')
            val cookie = resolveCookie(serverUrl, prefs.getString(KEY_AUTH_COOKIE, null))

            if (cookie.isNullOrEmpty()) {
                break
            }

            var conn: HttpURLConnection? = null
            try {
                val url = URL("$serverUrl/api/notifications/stream")
                conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 15_000
                    readTimeout = 45_000
                    setRequestProperty("Cookie", cookie)
                    setRequestProperty("Accept", "text/event-stream")
                    setRequestProperty("Cache-Control", "no-cache")
                }
                activeConn = conn

                val code = conn.responseCode
                if (code == 401 || code == 403) {
                    // Session expired or logged out
                    prefs.edit().remove(KEY_AUTH_COOKIE).apply()
                    running = false
                    break
                }

                if (code in 200..299) {
                    backoffMs = 2_000L
                    BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8)).use { reader ->
                        var currentEvent = "message"
                        val dataBuilder = StringBuilder()

                        while (running) {
                            val line = reader.readLine() ?: break
                            when {
                                line.isEmpty() -> {
                                    if (dataBuilder.isNotEmpty()) {
                                        handleSseEvent(currentEvent, dataBuilder.toString())
                                        dataBuilder.setLength(0)
                                    }
                                    currentEvent = "message"
                                }
                                line.startsWith(":") -> {
                                    // Keepalive comment
                                }
                                line.startsWith("event:") -> {
                                    currentEvent = line.substring(6).trim()
                                }
                                line.startsWith("data:") -> {
                                    if (dataBuilder.isNotEmpty()) dataBuilder.append('\n')
                                    dataBuilder.append(line.substring(5).trim())
                                }
                            }
                        }
                    }
                }
            } catch (_: Exception) {
                // Network transient error; reconnect after backoff
            } finally {
                try {
                    conn?.disconnect()
                } catch (_: Exception) {
                }
                activeConn = null
            }

            if (!running) break
            try {
                Thread.sleep(backoffMs)
            } catch (_: InterruptedException) {
                break
            }
            backoffMs = (backoffMs * 2).coerceAtMost(25_000L)
        }

        stopForegroundCompat()
        stopSelf()
    }

    private fun handleSseEvent(eventName: String, rawData: String) {
        try {
            val json = JSONObject(rawData)
            when (eventName) {
                "message" -> {
                    val msgId = json.optString("id")
                    val convId = json.optString("conversationId")
                    val title = json.optString("title", "PROCHAT")
                    val body = json.optString("body", "Yangi xabar")

                    if (msgId.isNotEmpty()) {
                        if (seenMessageIds.contains(msgId)) return
                        if (seenMessageIds.size > 80) {
                            seenMessageIds.clear()
                        }
                        seenMessageIds.add(msgId)
                    }

                    if (isAppInForeground) return
                    showMessageNotification(convId, title, body)
                }

                "call" -> {
                    val callId = json.optString("callId")
                    val type = json.optString("type", "AUDIO")
                    val callerName = json.optString("callerName", "Foydalanuvchi")
                    val callerUsername = json.optString("callerUsername", "")
                    if (callId.isEmpty() || isAppInForeground) return
                    showIncomingCallNotification(callId, type, callerName, callerUsername)
                }

                "call_stop" -> {
                    val callId = json.optString("callId")
                    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                    if (callId.isNotEmpty()) {
                        nm.cancel(callNotifId(callId))
                    }
                    lastCallNotificationId = null
                }
            }
        } catch (_: Exception) {
        }
    }

    private fun showMessageNotification(conversationId: String, title: String, body: String) {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            if (conversationId.isNotEmpty()) {
                putExtra(EXTRA_CONVERSATION_ID, conversationId)
            }
        }
        val pi = PendingIntent.getActivity(
            this,
            msgNotifId(conversationId),
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notif = NotificationCompat.Builder(this, CHANNEL_MESSAGES)
            .setSmallIcon(R.drawable.ic_stat_prochat)
            .setColor(Color.parseColor("#7C3AED"))
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setContentIntent(pi)
            .build()

        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(msgNotifId(conversationId), notif)
    }

    private fun showIncomingCallNotification(
        callId: String,
        type: String,
        callerName: String,
        callerUsername: String
    ) {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_SINGLE_TOP or
                Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(EXTRA_CALL_ID, callId)
        }
        val notifId = callNotifId(callId)
        lastCallNotificationId = notifId

        val pi = PendingIntent.getActivity(
            this,
            notifId,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val callLabel = if (type == "VIDEO") "Kiruvchi video qo‘ng‘iroq" else "Kiruvchi audio qo‘ng‘iroq"
        val sub = if (callerUsername.isNotEmpty()) {
            "$callerName (@$callerUsername) qo‘ng‘iroq qilmoqda"
        } else {
            "$callerName qo‘ng‘iroq qilmoqda"
        }

        val notif = NotificationCompat.Builder(this, CHANNEL_CALLS)
            .setSmallIcon(R.drawable.ic_stat_prochat)
            .setColor(Color.parseColor("#10B981"))
            .setContentTitle(callLabel)
            .setContentText(sub)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE))
            .setVibrate(longArrayOf(0, 650, 350, 650, 350))
            .setOngoing(true)
            .setAutoCancel(true)
            .setFullScreenIntent(pi, true)
            .setContentIntent(pi)
            .addAction(android.R.drawable.sym_action_call, "Ochish", pi)
            .build()
        notif.flags = notif.flags or Notification.FLAG_INSISTENT

        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(notifId, notif)
    }
}
