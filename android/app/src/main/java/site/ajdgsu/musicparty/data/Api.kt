package site.ajdgsu.musicparty.data

import android.webkit.CookieManager
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume

/**
 * REST 侧的少量调用（搜索、房间校验、加入房间）。
 *
 * Cookie 与 WebView 共用 CookieManager：网页在 WebView 里登录/过了房间密码后，
 * 这里自动带上，不用另存。
 */
class Api(base: String, private val deviceId: String = "") {

    private val root = base.trimEnd('/')

    private val client = OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .build()

    private val json = Json {
        ignoreUnknownKeys = true
        coerceInputValues = true
    }

    /**
     * Cookie 与网页共用。但 CookieManager 在 WebView 尚未创建时会抛，
     * 房间列表往往比 WebView 先请求，必须兜住，否则列表整个失败。
     */
    private fun cookieHeader(): String? = runCatching {
        CookieManager.getInstance().getCookie(root)?.takeIf { it.isNotBlank() }
    }.getOrNull()

    private fun req(path: String, method: String = "GET", body: String? = null) = Request.Builder()
        .url(root + path)
        .header("Accept", "application/json")
        .header("X-Device-Id", deviceId)
        .header("User-Agent", "MusicPartyAndroid/${site.ajdgsu.musicparty.BuildConfig.VERSION_NAME}")
        .apply {
            cookieHeader()?.let { header("Cookie", it) }
            if (body != null) {
                method(method, body.toRequestBody("application/json".toMediaType()))
            } else {
                method(method, null)
            }
        }
        .build()

    suspend fun search(platform: String, q: String): List<Track> = get {
        json.decodeFromString<List<Track>>(
            body(client.newCall(req("/api/search?platform=$platform&q=${enc(q)}")).execute())
        )
    }

    /** 房间密码校验；401 表示密码错，429 表示被限流。 */
    suspend fun verifyRoom(roomId: String, password: String): VerifyResult {
        val res = client.newCall(
            req("/api/rooms/${enc(roomId)}/verify", "POST", "{\"password\":\"${esc(password)}\"}")
        ).execute()
        return when (res.code) {
            200 -> VerifyResult.Ok
            401 -> VerifyResult.WrongPassword
            429 -> VerifyResult.Throttled(res.header("Retry-After")?.toLongOrNull() ?: 0)
            else -> VerifyResult.Error(res.code)
        }
    }

    sealed interface VerifyResult {
        data object Ok : VerifyResult
        data object WrongPassword : VerifyResult
        data class Throttled(val retryAfter: Long) : VerifyResult
        data class Error(val code: Int) : VerifyResult
    }

    /** 加入房间：拿房间快照（含房间名）。失败返回 null。 */
    suspend fun roomInfo(roomId: String): RoomInfo? = runCatching {
        json.decodeFromString<RoomInfo>(body(client.newCall(req("/api/rooms/${enc(roomId)}")).execute()))
        }.getOrNull()

    /**
     * 房间列表。主房被 /api/rooms 过滤掉了，单独取一次并排在最前。
     * 两个请求都失败才抛；只有一个成功就照常返回。
     */
    suspend fun rooms(): List<RoomInfo> {
        val listed = runCatching {
            json.decodeFromString<List<RoomInfo>>(body(client.newCall(req("/api/rooms")).execute()))
        }
        val main = runCatching { roomInfo(MAIN_ROOM) }
        if (listed.isFailure && main.isFailure) throw listed.exceptionOrNull()!!
        return (listOfNotNull(main.getOrNull()) + listed.getOrDefault(emptyList()))
            .distinctBy { it.id }
    }

    /** 未上锁的房直接进，不先探测。 */
    suspend fun openRoom(room: RoomInfo): RoomInfo? =
        if (!room.hasPassword) room else roomInfo(room.id)

    private suspend fun get(block: () -> Any): List<Track> = suspendCancellableCoroutine { cont ->
        try {
            @Suppress("UNCHECKED_CAST")
            cont.resume(block() as List<Track>)
        } catch (e: Exception) {
            cont.resumeWith(Result.failure(e))
        }
    }

    private fun body(res: Response): String = res.use {
        if (!it.isSuccessful) error("HTTP ${it.code}")
        it.body?.string().orEmpty()
    }

    private suspend fun post(path: String) = with(client.newCall(req(path, "POST")).execute()) {
        use { if (!it.isSuccessful) error("HTTP ${it.code}") }
    }

    companion object {
        private const val MAIN_ROOM = "main"

        private fun enc(s: String) = java.net.URLEncoder.encode(s, "UTF-8")
        private fun esc(s: String) = s.replace("\\", "\\\\").replace("\"", "\\\"")
    }
}

@kotlinx.serialization.Serializable
data class RoomInfo(
    val id: String,
    val name: String,
    /** 私有房不出现在列表里，只能凭链接进入 */
    val listed: Boolean = true,
    val hasPassword: Boolean = false,
    val onlineCount: Int = 0,
    val mainRoom: Boolean = false
)
