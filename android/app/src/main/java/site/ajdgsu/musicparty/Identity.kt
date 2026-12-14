package site.ajdgsu.musicparty

import android.content.Context
import android.content.SharedPreferences

/** Guest nickname and room access preferences used by the native launcher. */
object Identity {

    private const val PREFS = "musicparty_identity"
    private const val KEY_NAME = "user_name"
    private const val KEY_PASSWORD_PREFIX = "pw_"

    private fun prefs(context: Context): SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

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
    fun sync(context: Context, name: String?, passwords: Map<String, String>) {
        val edit = prefs(context).edit()
        if (!name.isNullOrBlank()) edit.putString(KEY_NAME, name)
        passwords.forEach { (room, password) -> edit.putString(KEY_PASSWORD_PREFIX + room, password) }
        edit.commit()
    }
}
