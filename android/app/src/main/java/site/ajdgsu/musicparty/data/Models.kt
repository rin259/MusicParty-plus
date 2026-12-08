package site.ajdgsu.musicparty.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** 一首可点的歌。字段名对齐后端 Music。 */
@Serializable
data class Track(
    val id: String,
    val platform: String,
    val name: String,
    val artists: List<String> = emptyList(),
    val album: String? = null,
    @SerialName("coverUrl") val cover: String? = null,
    val duration: Long = 0
) {
    val artistLine: String get() = artists.joinToString(" / ")
}

/** 队列一行。status 由后端给（PENDING / READY / FAILED 等）。 */
@Serializable
data class QueueItem(
    val queueId: String,
    val status: String = "PENDING",
    val music: Track,
    val enqueuedByName: String? = null
) {
    val failed: Boolean get() = status == "FAILED"
}

@Serializable
data class NowPlaying(
    val music: Track,
    val enqueuedByName: String? = null
)

/** 播放器状态（/player/state）。只取界面要用的字段，其余忽略。 */
@Serializable
data class PlayerState(
    val nowPlaying: NowPlaying? = null,
    val queue: List<QueueItem> = emptyList(),
    val isPaused: Boolean = false,
    val isLoading: Boolean = false,
    val playMode: String = "SEQUENCE",
    val playHistory: List<Track> = emptyList()
) {
    val upcoming: List<QueueItem>
        get() = queue.filter { it.queueId != nowPlaying?.music?.id }
}
