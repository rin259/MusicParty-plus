package site.ajdgsu.musicparty

import android.content.Context
import android.content.SharedPreferences

/**
 * 地址存储。
 *
 * 分成三类，语义不同：
 *  - 当前地址（单个）：进程存活期间乃至跨次启动的「上次进入的服务器」。
 *  - 最近使用（有序）：登录成功才写入，最多 5 条，连接页可删可清空。
 *  - 待确认地址：连接页校验失败时留下，回来预填，免得重打。
 */
object ServerStore {

    private const val PREFS = "musicparty"
    private const val KEY_CURRENT = "current_url"
    private const val KEY_PENDING = "pending_url"
    private const val KEY_RECENT = "recent_urls"
    private const val MAX_RECENT = 5

    private fun prefs(context: Context): SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun current(context: Context): String? =
        prefs(context).getString(KEY_CURRENT, null)

    fun setCurrent(context: Context, url: String) {
        prefs(context).edit().putString(KEY_CURRENT, url).apply()
    }

    fun pending(context: Context): String? =
        prefs(context).getString(KEY_PENDING, null)

    fun setPending(context: Context, url: String?) {
        prefs(context).edit().putString(KEY_PENDING, url).apply()
    }

    fun recent(context: Context): List<String> {
        val raw = prefs(context).getString(KEY_RECENT, "") ?: return emptyList()
        return raw.split('\n').filter { it.isNotBlank() }
    }

    /** 登录成功才调用；同一个地址提到最前。 */
    fun touchRecent(context: Context, url: String) {
        val next = (listOf(url) + recent(context).filter { it != url }).take(MAX_RECENT)
        prefs(context).edit().putString(KEY_RECENT, next.joinToString("\n")).apply()
    }

    fun forget(context: Context, url: String) {
        val next = recent(context).filter { it != url }
        prefs(context).edit().putString(KEY_RECENT, next.joinToString("\n")).apply()
    }


    fun roomPassword(context: Context, roomId: String): String? =
        prefs(context).getString("pw_$roomId", null)

    fun setRoomPassword(context: Context, roomId: String, password: String) {
        prefs(context).edit().putString("pw_$roomId", password).apply()
    }

    /** 浏览器同款 token：一个安装一个，改名后也认得出是同一人。 */
    fun deviceId(context: Context): String = prefs(context).getString("device_id", null)
        ?: java.util.UUID.randomUUID().toString().also {
            prefs(context).edit().putString("device_id", it).apply()
        }

    fun userName(context: Context): String = prefs(context).getString("user_name", null) ?: "手机"

    fun clearRecent(context: Context) {
        prefs(context).edit().remove(KEY_RECENT).apply()
    }
}
