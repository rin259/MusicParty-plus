package site.ajdgsu.musicparty

import android.graphics.Color
import androidx.core.graphics.ColorUtils
import org.json.JSONObject

/**
 * 解析网页或主题上报的系统栏外观状态，并根据颜色亮度决定状态栏/导航栏图标深浅。
 */
object SystemBarAppearance {

    val DEFAULT_DARK_BG: Int = 0xFF0B0F14.toInt()
    private const val LIGHT_LUMINANCE_THRESHOLD = 0.1791

    private val RGB_FUNC_REGEX = Regex(
        """^rgba?\(\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)(?:\s*[,/]\s*([0-9.]+%?))?\s*\)$""",
        RegexOption.IGNORE_CASE
    )
    private val TRIPLET_REGEX = Regex("""^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})$""")

    data class State(
        val lightStatusBars: Boolean,
        val lightNavBars: Boolean,
        val backgroundColor: Int
    )

    fun isLightColor(color: Int): Boolean =
        ColorUtils.calculateLuminance(color) > LIGHT_LUMINANCE_THRESHOLD

    fun parseColorOrNull(raw: String?): Int? {
        val s = raw?.trim().orEmpty()
        if (s.isEmpty() || s.equals("transparent", ignoreCase = true)) return null

        if (s.startsWith("#")) {
            val hex = s.substring(1)
            return when (hex.length) {
                3 -> {
                    val r = hex[0].digitToIntOrNull(16) ?: return null
                    val g = hex[1].digitToIntOrNull(16) ?: return null
                    val b = hex[2].digitToIntOrNull(16) ?: return null
                    Color.rgb(r * 17, g * 17, b * 17)
                }
                6 -> {
                    val value = hex.toIntOrNull(16) ?: return null
                    Color.rgb((value shr 16) and 0xFF, (value shr 8) and 0xFF, value and 0xFF)
                }
                8 -> {
                    // CSS hex8 (#RRGGBBAA)
                    val rgb = hex.substring(0, 6).toIntOrNull(16) ?: return null
                    Color.rgb((rgb shr 16) and 0xFF, (rgb shr 8) and 0xFF, rgb and 0xFF)
                }
                else -> null
            }
        }

        RGB_FUNC_REGEX.matchEntire(s)?.let { m ->
            val r = m.groupValues[1].toFloatOrNull()?.toInt()?.coerceIn(0, 255) ?: return null
            val g = m.groupValues[2].toFloatOrNull()?.toInt()?.coerceIn(0, 255) ?: return null
            val b = m.groupValues[3].toFloatOrNull()?.toInt()?.coerceIn(0, 255) ?: return null
            return Color.rgb(r, g, b)
        }

        TRIPLET_REGEX.matchEntire(s)?.let { m ->
            val r = m.groupValues[1].toIntOrNull()?.coerceIn(0, 255) ?: return null
            val g = m.groupValues[2].toIntOrNull()?.coerceIn(0, 255) ?: return null
            val b = m.groupValues[3].toIntOrNull()?.coerceIn(0, 255) ?: return null
            return Color.rgb(r, g, b)
        }

        return null
    }

    fun parse(json: String, fallbackBackground: Int = DEFAULT_DARK_BG): State? = runCatching {
        val obj = JSONObject(json)
        val bg = parseColorOrNull(obj.optString("bgColor")) ?: fallbackBackground
        val top = parseColorOrNull(obj.optString("topColor")) ?: bg
        val bottom = parseColorOrNull(obj.optString("bottomColor")) ?: bg
        val lightStatus = if (obj.has("lightStatus")) obj.optBoolean("lightStatus") else isLightColor(top)
        val lightNav = if (obj.has("lightNav")) obj.optBoolean("lightNav") else isLightColor(bottom)
        State(
            lightStatusBars = lightStatus,
            lightNavBars = lightNav,
            backgroundColor = bg
        )
    }.getOrNull()
}
