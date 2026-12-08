package site.ajdgsu.musicparty

/**
 * 地址规整与校验。
 *
 * 规则对齐成熟客户端的体感：允许只输域名（自动补 https），允许内网 http，
 * 去掉粘贴时常见的尾巴斜杠与空白。校验只做「像不像地址」，可达性交给网络请求。
 */
object UrlNormalizer {

    private val HOSTLIKE = Regex("""^[a-z0-9]([a-z0-9\-.]*[a-z0-9])?(:\d{1,5})?(/.+)?$""", RegexOption.IGNORE_CASE)
    private val IP_LIKE = Regex("""^\d{1,3}(\.\d{1,3}){3}(:\d{1,5})?$""")

    /** 已带协议则原样规整，否则按当前前缀补全。返回 null 表示不像地址。 */
    fun normalize(raw: String, scheme: String): String? {
        var s = raw.trim().replace(" ", "")
        if (s.isEmpty()) return null
        s = s.removePrefix("//")
        val hasScheme = s.startsWith("http://") || s.startsWith("https://")
        if (!hasScheme) s = scheme + s
        s = s.trimEnd('/')

        val body = s.removePrefix("https://").removePrefix("http://")
        val hostPort = body.substringBefore('/')
        if (hostPort.isEmpty()) return null
        if (!IP_LIKE.matches(hostPort) && !HOSTLIKE.matches(hostPort)) return null
        // 内网/本机一律走 http，公网走用户选的前缀
        return s
    }

    /** 地址是否指向内网，用于决定前缀。 */
    fun isPrivate(raw: String): Boolean {
        val host = raw.removePrefix("https://").removePrefix("http://")
            .substringBefore('/').substringBefore(':')
        if (host == "localhost" || host == "127.0.0.1") return true
        val parts = host.split('.')
        if (parts.size != 4) return false
        val a = parts[0].toIntOrNull() ?: return false
        val b = parts[1].toIntOrNull() ?: return false
        return a == 10 ||
            (a == 192 && b == 168) ||
            (a == 172 && b in 16..31) ||
            (a == 100 && b in 64..127)
    }

    /** 展示用：去掉协议，只留主机与端口。 */
    fun display(url: String): String =
        url.removePrefix("https://").removePrefix("http://").trimEnd('/')
}
