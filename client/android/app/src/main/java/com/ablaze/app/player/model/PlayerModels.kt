package com.ablaze.app.player.model

/**
 * 播放器状态数据类
 */
data class PlayerState(
    val isPlaying: Boolean = false,
    val isLoading: Boolean = true,
    val currentPosition: Long = 0L,
    val duration: Long = 0L,
    val bufferedPercentage: Int = 0,
    val bufferedPosition: Long = 0L,
    val playbackSpeed: Float = 1.0f,
    val volume: Float = 1.0f,
    val brightness: Float = -1f, // -1 = system default
    val error: PlayerError? = null
)

data class PlayerError(
    val code: Int,
    val message: String
)

/**
 * 视频源数据
 */
data class VideoSource(
    val title: String = "",
    val cover: String = "",
    val playUrl: String = "",
    val episode: Int = 1,
    val animeId: String = "",
    val sourceId: String = "",
    val episodeTitle: String = ""
)

/**
 * 单集信息
 */
data class Episode(
    val index: Int,
    val title: String
)

/**
 * 播放列表线路（含剧集，供原生播放器选集/切线路）
 */
data class Playlist(
    val id: String,
    val name: String,
    val episodes: List<Episode> = emptyList()
) {
    val episodeCount: Int get() = episodes.size
}

/**
 * 倍速选项
 */
enum class PlaybackSpeed(val speed: Float, val label: String) {
    S0_5(0.5f, "0.5X"),
    S0_75(0.75f, "0.75X"),
    S1_0(1.0f, "1.0X"),
    S1_25(1.25f, "1.25X"),
    S1_5(1.5f, "1.5X"),
    S2_0(2.0f, "2.0X"),
    S2_5(2.5f, "2.5X"),
    S2_75(2.75f, "2.75X"),
    S3_0(3.0f, "3.0X");

    companion object {
        fun fromSpeed(speed: Float): PlaybackSpeed {
            return entries.find { it.speed == speed } ?: S1_0
        }
    }
}
