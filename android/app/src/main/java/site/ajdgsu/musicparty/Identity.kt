package site.ajdgsu.musicparty

import android.content.Context
import android.content.SharedPreferences

/**
 * 本机身份档案。
 *
 * 网页把设备 id 存在它自己的 localStorage 里，系统一清或换 WebView 就没了，
 * 而设备 id 就是服务端认房主的凭据。所以这里由原生长期保存一份：
 *  - 设备 id：一个安装一个，删 App 前不变；
 *  - 昵称、各房间密码：跟随身份一起带走。
 *
 * 用 commit() 同步落盘 —— 这些值丢了要重开房，宁可慢一点也要真正写下。
 */
object Identity {

    private const val PREFS = "musicparty_identity"
    private const val KEY_DEVICE_ID = "device_id"
    private const val KEY_NAME = "user_name"
    private const val KEY_PASSWORD_PREFIX = "pw_"

    private fun prefs(context: Context): SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** 读不到时才生成，生成后立刻落盘。 */
    fun deviceId(context: Context): String {
        prefs(context).getString(KEY_DEVICE_ID, null)?.let { return it }
        val fresh = java.util.UUID.randomUUID().toString()
        prefs(context).edit().putString(KEY_DEVICE_ID, fresh).commit()
        return fresh
    }

    fun name(context: Context): String =
        prefs(context).getString(KEY_NAME, null) ?: "手机"

    fun setName(context: Context, value: String) {
        prefs(context).edit().putString(KEY_NAME, value).commit()
    }

    fun roomPassword(context: Context, roomId: String): String? =
        prefs(context).getString(KEY_PASSWORD_PREFIX + roomId, null)

    fun setRoomPassword(context: Context, roomId: String, password: String) {
        prefs(context).edit().putString(KEY_PASSWORD_PREFIX + roomId, password).commit()
    }

    /** 从网页回写：网页里改过名或换过密码时同步过来。 */
    fun sync(context: Context, token: String?, name: String?, passwords: Map<String, String>) {
        val current = deviceId(context)
        val edit = prefs(context).edit()
        if (!token.isNullOrBlank() && token != current) edit.putString(KEY_DEVICE_ID, token)
        if (!name.isNullOrBlank()) edit.putString(KEY_NAME, name)
        passwords.forEach { (room, password) -> edit.putString(KEY_PASSWORD_PREFIX + room, password) }
        edit.commit()
    }
}
