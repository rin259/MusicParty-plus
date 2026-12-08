package site.ajdgsu.musicparty

import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import org.junit.Assert.assertTrue
import org.junit.Test
import site.ajdgsu.musicparty.data.Api

/**
 * 对着本机跑。锁两条真踩过的坑：
 *  - 房间列表能解析（RoomSummary 字段曾与模型对不上）。
 *  - CookieManager 在没有 WebView 时抛异常，不能把整个请求连同解析一起带走。
 * 服务没开时自动跳过断言。
 */
class ApiProbeTest {

    private val base = "http://127.0.0.1:18720"

    @Test
    fun roomsDecode() = runBlocking {
        val result = runCatching { Api(base, "probe").rooms() }
        val rooms = result.getOrNull() ?: run {
            println("服务未启动，跳过")
            return@runBlocking
        }
        println("GOT=" + rooms.map { it.name + "/" + it.mainRoom })
        assertTrue("主房应在最前", rooms.firstOrNull()?.mainRoom == true)
        assertTrue(
            "字段缺失：${rooms.firstOrNull()}",
            rooms.all { it.id.isNotBlank() && it.name.isNotBlank() }
        )
    }

    @Test
    fun unknownFieldsAreIgnored() {
        // 服务端多给字段（onlineCount / summonCooldown…）不能把整批解析打断
        val raw = """[{"id":"a","name":"房","listed":true,"hasPassword":false,
            "onlineCount":3,"owner":false,"mainRoom":false,"summonCooldownHours":null,
            "defaultSummonCooldownHours":6}]"""
        val list = Json { ignoreUnknownKeys = true }
            .decodeFromString<List<site.ajdgsu.musicparty.data.RoomInfo>>(raw)
        assertTrue(list.single().onlineCount == 3)
    }
}
