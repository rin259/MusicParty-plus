package site.ajdgsu.musicparty

import android.app.Activity
import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.Build
import android.os.Environment
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * 自动更新。
 *
 * 只查本倉庫的正式通道（android-v*）。有新版就交给系统 DownloadManager 下載，
 * 完成後用 FileProvider 拉起安装器；下载与安装都是系统行为，App 被杀也不中断。
 */
object Updater {

    private const val API = "https://api.github.com/repos/rin259/MusicParty-plus/releases/latest"
    private const val PREFS = "musicparty_update"
    private const val KEY_LAST_CHECK = "last_check"
    private const val KEY_SKIPPED = "skipped_version"

    data class Release(val version: String, val notes: String, val apkUrl: String, val size: Long)

    private fun prefs(context: Context) =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun lastCheck(context: Context): Long = prefs(context).getLong(KEY_LAST_CHECK, 0)

    fun skipped(context: Context): String? = prefs(context).getString(KEY_SKIPPED, null)

    fun markChecked(context: Context) {
        prefs(context).edit().putLong(KEY_LAST_CHECK, System.currentTimeMillis()).apply()
    }

    fun skip(context: Context, version: String) {
        prefs(context).edit().putString(KEY_SKIPPED, version).apply()
    }

    fun unskip(context: Context) {
        prefs(context).edit().remove(KEY_SKIPPED).apply()
    }

    /** 取最新正式版；网络或解析失败返回 null。 */
    suspend fun fetchLatest(): Release? = withContext(Dispatchers.IO) {
        runCatching {
            val conn = (URL(API).openConnection() as HttpURLConnection).apply {
                connectTimeout = 8_000
                readTimeout = 8_000
                setRequestProperty("Accept", "application/vnd.github+json")
                setRequestProperty("User-Agent", "MusicPartyAndroid/${BuildConfig.VERSION_NAME}")
            }
            if (conn.responseCode != 200) return@runCatching null
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            conn.disconnect()

            val json = JSONObject(body)
            val tag = json.optString("tag_name")
            if (!tag.startsWith("android-v")) return@runCatching null
            val asset = json.optJSONArray("assets")
                ?.let { list -> (0 until list.length()).map { list.getJSONObject(it) } }
                ?.firstOrNull { it.optString("name").endsWith(".apk") }
                ?: return@runCatching null

            Release(
                version = tag.removePrefix("android-v"),
                notes = json.optString("body"),
                apkUrl = asset.optString("browser_download_url"),
                size = asset.optLong("size")
            )
        }.getOrNull()
    }

    /** 按 "a.b.c" 逐段比大小，任一更高即视为更新。 */
    fun isNewer(candidate: String, current: String): Boolean {
        val a = candidate.split('.').mapNotNull { it.toIntOrNull() }
        val b = current.split('.').mapNotNull { it.toIntOrNull() }
        for (i in 0 until maxOf(a.size, b.size)) {
            val x = a.getOrElse(i) { 0 }
            val y = b.getOrElse(i) { 0 }
            if (x != y) return x > y
        }
        return false
    }

    /** 交给系统下载；返回下载 id，失败 -1。 */
    fun download(context: Context, release: Release): Long = runCatching {
        val name = "music-party-${release.version}.apk"
        val request = DownloadManager.Request(Uri.parse(release.apkUrl))
            .setTitle("MusicParty ${release.version}")
            .setDescription("正在下载更新")
            .setMimeType("application/vnd.android.package-archive")
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
            .setDestinationInExternalFilesDir(context, Environment.DIRECTORY_DOWNLOADS, name)
        val manager = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
        manager.enqueue(request)
    }.getOrDefault(-1L)

    /** 监听下载完成并拉起安装器。 */
    fun registerInstallReceiver(context: Context, downloadId: Long, version: String): BroadcastReceiver {
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(ctx: Context, intent: Intent) {
                if (intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1) != downloadId) return
                ctx.unregisterReceiver(this)
                install(ctx, version)
            }
        }
        if (Build.VERSION.SDK_INT >= 33) {
            context.registerReceiver(receiver, IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE), Context.RECEIVER_EXPORTED)
        } else {
            @Suppress("UnspecifiedRegisterReceiverFlag")
            context.registerReceiver(receiver, IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE))
        }
        return receiver
    }

    private fun install(context: Context, version: String) {
        val file = File(context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "music-party-$version.apk")
        if (!file.exists()) return
        val uri: Uri = FileProvider.getUriForFile(context, "${BuildConfig.APPLICATION_ID}.fileprovider", file)
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(if (context !is Activity) Intent.FLAG_ACTIVITY_NEW_TASK else 0)
        }
        runCatching { context.startActivity(intent) }
    }
}
