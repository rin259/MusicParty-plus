package site.ajdgsu.musicparty

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Handler
import android.os.Looper
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import androidx.core.app.NotificationCompat
import androidx.media.app.NotificationCompat.MediaStyle
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.Future

/** The WebView owns playback. Android mirrors its state and routes system controls back to it. */
object MediaSessionManager {
    const val NOTIF_ID = 1
    private const val CHANNEL_ID = "media_session"
    private const val MAX_ART_BYTES = 4 * 1024 * 1024
    private const val ART_SIZE = 512

    internal data class State(
        val title: String, val artist: String, val cover: String, val duration: Long, val position: Long,
        val playback: Int, val canPlay: Boolean, val canPause: Boolean, val canNext: Boolean,
    ) {
        val speed: Float get() = if (playback == PlaybackStateCompat.STATE_PLAYING) 1f else 0f

        companion object {
            fun parse(json: JSONObject): State? {
                if (json.optBoolean("idle")) return null
                val title = json.optString("title").takeIf { it.isNotBlank() } ?: return null
                val duration = json.optLong("duration").coerceIn(0, 86_400)
                val paused = json.optBoolean("paused")
                val playback = when {
                    paused || json.optBoolean("stalled") -> PlaybackStateCompat.STATE_PAUSED
                    json.optBoolean("buffering") -> PlaybackStateCompat.STATE_BUFFERING
                    else -> PlaybackStateCompat.STATE_PLAYING
                }
                return State(title, json.optString("artist"), json.optString("coverUrl"), duration * 1000,
                    json.optLong("position").coerceIn(0, if (duration > 0) duration else 86_400) * 1000,
                    playback, json.optBoolean("canPlay", paused), json.optBoolean("canPause", !paused),
                    json.optBoolean("canNext", true))
            }
        }
    }

    private val handler = Handler(Looper.getMainLooper())
    private val artworkExecutor = Executors.newSingleThreadExecutor()
    private var artworkJob: Future<*>? = null
    private var artworkGeneration = 0
    private var artwork: Bitmap? = null
    private var context: Context? = null
    private var session: MediaSessionCompat? = null
    private var state: State? = null
    private var notification: Notification? = null
    private var foreground = false
    var onControl: ((String) -> Unit)? = null

    fun init(owner: Context) {
        if (session != null) return
        val app = owner.applicationContext
        context = app
        app.getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL_ID, app.getString(R.string.notif_channel_media), NotificationManager.IMPORTANCE_LOW),
        )
        session = MediaSessionCompat(app, "MusicPartySession").apply {
            setSessionActivity(openAppIntent(app))
            setCallback(object : MediaSessionCompat.Callback() {
                override fun onPlay() = control("play")
                override fun onPause() = control("pause")
                override fun onSkipToNext() = control("next")
            })
        }
    }

    fun control(action: String) {
        val current = state ?: return
        val allowed = when (action) {
            "play" -> current.canPlay
            "pause" -> current.canPause
            "next" -> current.canNext
            else -> false
        }
        if (allowed) onControl?.invoke(action)
    }

    fun setForeground(active: Boolean) { foreground = active }
    fun hasTrack(): Boolean = state != null
    fun currentNotification(): Notification = notification ?: buildNotification()

    fun update(json: String) {
        val payload = runCatching { JSONObject(json) }.getOrNull() ?: return
        if (payload.optBoolean("idle")) { clear(); return }
        val next = State.parse(payload) ?: return
        val active = session ?: return
        val previous = state
        if (next == previous) return
        state = next
        if (previous?.cover != next.cover) {
            artwork = null
            loadArtwork(next.cover)
        }
        val metadataChanged = previous == null || previous.title != next.title || previous.artist != next.artist ||
            previous.duration != next.duration || previous.cover != next.cover
        if (metadataChanged) updateMetadata(next)

        var actions = 0L
        if (next.canPlay) actions = actions or PlaybackStateCompat.ACTION_PLAY or PlaybackStateCompat.ACTION_PLAY_PAUSE
        if (next.canPause) actions = actions or PlaybackStateCompat.ACTION_PAUSE or PlaybackStateCompat.ACTION_PLAY_PAUSE
        if (next.canNext) actions = actions or PlaybackStateCompat.ACTION_SKIP_TO_NEXT
        active.setPlaybackState(PlaybackStateCompat.Builder().setActions(actions)
            .setState(next.playback, next.position, next.speed).build())
        active.isActive = true
        if (metadataChanged || previous.canPlay != next.canPlay || previous.canPause != next.canPause || previous.canNext != next.canNext) {
            refreshNotification()
        }
    }

    fun clear() {
        if (state == null) return
        state = null
        notification = null
        artwork = null
        artworkGeneration++
        artworkJob?.cancel(true)
        artworkJob = null
        session?.isActive = false
        session?.setMetadata(null)
        session?.setPlaybackState(null)
    }

    fun destroy() {
        clear()
        onControl = null
        session?.release()
        session = null
        context = null
        foreground = false
    }

    private fun loadArtwork(cover: String) {
        val generation = ++artworkGeneration
        artworkJob?.cancel(true)
        artworkJob = null
        if (cover.isBlank()) return
        artworkJob = artworkExecutor.submit {
            val bitmap = runCatching { fetchArtwork(cover) }.getOrNull() ?: return@submit
            handler.post {
                val current = state ?: return@post
                if (generation != artworkGeneration) return@post
                artwork = bitmap
                updateMetadata(current)
                refreshNotification()
            }
        }
    }

    private fun fetchArtwork(cover: String): Bitmap? {
        val url = URL(cover)
        if (url.protocol != "http" && url.protocol != "https") return null
        val connection = url.openConnection() as HttpURLConnection
        val bytes = try {
            connection.connectTimeout = 5000
            connection.readTimeout = 5000
            connection.setRequestProperty("User-Agent", "Mozilla/5.0")
            if (url.host.endsWith(".126.net") || url.host.endsWith(".163.com")) {
                connection.setRequestProperty("Referer", "https://music.163.com/")
            }
            connection.inputStream.use { input ->
                val output = ByteArrayOutputStream()
                val buffer = ByteArray(8192)
                while (!Thread.currentThread().isInterrupted) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    if (output.size() + count > MAX_ART_BYTES) return null
                    output.write(buffer, 0, count)
                }
                if (Thread.currentThread().isInterrupted) return null
                output.toByteArray()
            }
        } finally { connection.disconnect() }
        val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
        if (options.outWidth <= 0 || options.outHeight <= 0) return null
        options.inSampleSize = 1
        while (maxOf(options.outWidth, options.outHeight) / options.inSampleSize > ART_SIZE) options.inSampleSize *= 2
        options.inJustDecodeBounds = false
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
    }

    private fun updateMetadata(current: State) {
        session?.setMetadata(MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, current.title)
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, current.artist)
            .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, current.duration)
            .apply { artwork?.let { putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, it) } }
            .build())
    }

    private fun refreshNotification() {
        val app = context ?: return
        val updated = buildNotification()
        notification = updated
        if (foreground) {
            runCatching { app.getSystemService(NotificationManager::class.java).notify(NOTIF_ID, updated) }
        }
    }

    private fun buildNotification(): Notification {
        val app = checkNotNull(context)
        val current = state
        val style = MediaStyle().setMediaSession(session?.sessionToken)
        val builder = NotificationCompat.Builder(app, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notif_mark)
            .setContentTitle(current?.title ?: app.getString(R.string.notif_unknown_track))
            .setContentText(current?.artist)
            .setContentIntent(openAppIntent(app))
            .setOnlyAlertOnce(true)
            .setOngoing(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setLargeIcon(artwork)
            .setStyle(style)
        val actions = buildList {
            if (current?.canPlay == true) add(mediaAction(app, "play", R.drawable.ic_play, R.string.notif_action_play))
            if (current?.canPause == true) add(mediaAction(app, "pause", R.drawable.ic_pause, R.string.notif_action_pause))
            if (current?.canNext == true) add(mediaAction(app, "next", R.drawable.ic_next, R.string.notif_action_next))
        }
        actions.forEach { builder.addAction(it) }
        if (actions.isNotEmpty()) style.setShowActionsInCompactView(*actions.indices.toList().toIntArray())
        return builder.build()
    }

    private fun openAppIntent(app: Context): PendingIntent = PendingIntent.getActivity(app, 0,
        Intent(app, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

    private fun mediaAction(app: Context, action: String, icon: Int, title: Int): NotificationCompat.Action {
        val intent = Intent(app, MediaPlaybackService::class.java).setAction(action)
        val pending = PendingIntent.getService(app, 0, intent, PendingIntent.FLAG_IMMUTABLE)
        return NotificationCompat.Action(icon, app.getString(title), pending)
    }
}
