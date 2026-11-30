package com.ablaze.app.player.core

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackGroup
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import com.ablaze.app.player.model.PlayerState
import com.ablaze.app.player.model.PlaybackSpeed
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.io.File

/**
 * ExoPlayer 核心管理器（单例）
 * 职责：管理 ExoPlayer 实例、缓存、播放控制、清晰度切换
 */
class ExoPlayerManager private constructor(private val context: Context) {

    companion object {
        @Volatile
        private var instance: ExoPlayerManager? = null
        private const val CACHE_SIZE = 200 * 1024 * 1024L // 200MB 缓存

        fun getInstance(context: Context): ExoPlayerManager {
            return instance ?: synchronized(this) {
                instance ?: ExoPlayerManager(context.applicationContext).also { instance = it }
            }
        }
    }

    // ========== 缓存 ==========
    private val cacheDir = File(context.cacheDir, "ablaze_video_cache")
    private val cache: SimpleCache by lazy {
        if (!cacheDir.exists()) cacheDir.mkdirs()
        SimpleCache(cacheDir, LeastRecentlyUsedCacheEvictor(CACHE_SIZE), StandaloneDatabaseProvider(context))
    }

    private val cacheDataSourceFactory: CacheDataSource.Factory by lazy {
        CacheDataSource.Factory()
            .setCache(cache)
            .setUpstreamDataSourceFactory(
                DefaultHttpDataSource.Factory()
                    .setUserAgent("Mozilla/5.0 (Linux; Android 14)")
                    .setAllowCrossProtocolRedirects(true)
            )
            .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)
    }

    // ========== ExoPlayer ==========

    // ExoPlayer 实例（带缓存 MediaSourceFactory）
    val player: ExoPlayer = ExoPlayer.Builder(context)
        .setMediaSourceFactory(
            DefaultMediaSourceFactory(context)
                .setDataSourceFactory(cacheDataSourceFactory)
        )
        .setSeekForwardIncrementMs(10000)
        .setSeekBackIncrementMs(10000)
        .build()

    // 状态流（供 Controller 订阅）
    private val _state = MutableStateFlow(PlayerState())
    val state: StateFlow<PlayerState> = _state.asStateFlow()
    private var pendingResumeMs = 0L
    /** 当前媒体自然播放结束（用于自动下一集），由播放页设置 */
    var onMediaEnded: (() -> Unit)? = null
    // 最后已知播放位置：stop() 清零前保留，供退出时保存进度使用
    @Volatile private var lastKnownPositionMs = 0L
    @Volatile private var lastKnownDurationMs = 0L

    // 播放中每 500ms 刷新一次进度，SeekBar/时间文本才能持续走动
    private val progressHandler = Handler(Looper.getMainLooper())
    private val progressRunnable = object : Runnable {
        override fun run() {
            if (player.isPlaying) {
                updateState()
                progressHandler.postDelayed(this, 500)
            } else {
                updateState()
            }
        }
    }

    private val listener = object : Player.Listener {
        override fun onPlaybackStateChanged(playbackState: Int) {
            updateState()
            when (playbackState) {
                Player.STATE_READY -> {
                    android.util.Log.i("Ablaze", "ExoPlayer STATE_READY playWhenReady=" + player.playWhenReady)
                    _state.value = _state.value.copy(isLoading = false)
                    if (pendingResumeMs > 3000) {
                        android.util.Log.i("Ablaze", "ExoPlayer seek resume to " + pendingResumeMs)
                        player.seekTo(pendingResumeMs)
                        pendingResumeMs = 0L
                    }
                }
                Player.STATE_BUFFERING -> _state.value = _state.value.copy(isLoading = true)
                Player.STATE_ENDED -> {
                    _state.value = _state.value.copy(isPlaying = false)
                    onMediaEnded?.invoke()
                }
                else -> {}
            }
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            android.util.Log.i("Ablaze", "ExoPlayer isPlaying=" + isPlaying)
            _state.value = _state.value.copy(isPlaying = isPlaying)
            if (isPlaying) {
                progressHandler.removeCallbacks(progressRunnable)
                progressHandler.post(progressRunnable)
            }
        }

        override fun onPlayerError(error: PlaybackException) {
            android.util.Log.e("AblazePlayer", "ExoPlayer error: code=" + error.errorCode + " msg=" + error.message + " cause=" + error.cause)
            _state.value = _state.value.copy(
                isLoading = false,
                error = com.ablaze.app.player.model.PlayerError(
                    code = error.errorCode,
                    message = error.message ?: "播放错误"
                )
            )
        }
    }

    init {
        player.addListener(listener)
        player.playWhenReady = true
    }

    // ========== 播放控制 ==========

    /** 加载视频 URL */
    fun load(url: String, startPositionMs: Long = 0L) {
        android.util.Log.i("Ablaze", "load url=" + url + " resumeMs=" + startPositionMs)
        if (url.isEmpty() || !url.startsWith("http")) return
        pendingResumeMs = startPositionMs
        player.playWhenReady = true
        val mediaItem = MediaItem.fromUri(url)
        player.setMediaItem(mediaItem)
        player.prepare()
        _state.value = PlayerState()
    }

    fun clearError() {
        _state.value = _state.value.copy(error = null, isLoading = true)
    }
    /** 获取缓存大小 */
    fun getCacheSize(): Long = cache.cacheSpace

    /** 清除缓存 */
    fun clearCache() {
        try {
            for (key in cache.keys) cache.removeResource(key)
        } catch (_: Exception) {}
    }

    fun play() { player.play() }
    fun pause() { player.pause() }

    /** 停止并清空播放状态：退出播放页后立即停流，避免后台继续缓冲 */
    fun stop() {
        progressHandler.removeCallbacks(progressRunnable)
        player.pause()
        player.stop()
        pendingResumeMs = 0L
        lastKnownPositionMs = player.currentPosition
        lastKnownDurationMs = if (player.duration == C.TIME_UNSET) 0L else player.duration
        _state.value = PlayerState()
    }

    fun togglePlay() { if (player.isPlaying) player.pause() else player.play() }

    fun seekTo(positionMs: Long) {
        player.seekTo(positionMs)
        updateState()
    }

    fun seekForward(ms: Long = 10000) {
        val newPos = minOf(player.currentPosition + ms, player.duration)
        player.seekTo(newPos)
    }

    fun seekBackward(ms: Long = 10000) {
        val newPos = maxOf(0L, player.currentPosition - ms)
        player.seekTo(newPos)
    }

    fun setSpeed(speed: PlaybackSpeed) {
        player.setPlaybackSpeed(speed.speed)
        _state.value = _state.value.copy(playbackSpeed = speed.speed)
    }

    fun setVolume(vol: Float) {
        player.volume = vol
        _state.value = _state.value.copy(volume = vol)
    }

    // ========== 清晰度 ==========

    /** 当前 HLS 可用的清晰度列表（无 HLS 时为空） */
    fun availableQualities(): List<Pair<String, Int>> {
        val out = mutableListOf<Pair<String, Int>>()
        val seen = mutableSetOf<Int>()
        for (group in player.currentTracks.groups) {
            if (group.type != C.TRACK_TYPE_VIDEO) continue
            val trackGroup = group as? TrackGroup ?: continue
            for (i in 0 until trackGroup.length) {
                val fmt = trackGroup.getFormat(i)
                val height = fmt.height
                if (height <= 0 || seen.contains(height)) continue
                seen.add(height)
                val label = when {
                    height >= 2160 -> "4K"
                    height >= 1440 -> "2K"
                    height >= 1080 -> "1080P"
                    height >= 720 -> "720P"
                    height >= 480 -> "480P"
                    else -> "流畅"
                }
                out.add(label to height)
            }
        }
        return out.sortedByDescending { it.second }
    }

    /** 切换清晰度：只保留对应高度的 HLS 视频轨 */
    fun setQuality(height: Int) {
        for (group in player.currentTracks.groups) {
            if (group.type != C.TRACK_TYPE_VIDEO) continue
            val trackGroup = group as? TrackGroup ?: continue
            val supported = mutableListOf<TrackSelectionOverride>()
            for (i in 0 until trackGroup.length) {
                val fmt = trackGroup.getFormat(i)
                if (fmt.height == height) {
                    supported.add(TrackSelectionOverride(trackGroup, i))
                }
            }
            if (supported.isNotEmpty()) {
                player.setTrackSelectionParameters(player.trackSelectionParameters
                    .buildUpon()
                    .clearOverridesOfType(C.TRACK_TYPE_VIDEO)
                    .addOverride(supported.first())
                    .build())
                return
            }
        }
    }

    // ========== 状态查询 ==========

    fun getCurrentPosition(): Long {
        val pos = player.currentPosition
        if (pos > 0) lastKnownPositionMs = pos
        return if (pos > 0) pos else lastKnownPositionMs
    }
    fun getDuration(): Long {
        val dur = if (player.duration == C.TIME_UNSET) 0L else player.duration
        if (dur > 0) lastKnownDurationMs = dur
        return if (dur > 0) dur else lastKnownDurationMs
    }
    fun isPlaying(): Boolean = player.isPlaying

    private fun updateState() {
        val bp = player.bufferedPercentage
        _state.value = _state.value.copy(
            currentPosition = player.currentPosition,
            duration = if (player.duration == C.TIME_UNSET) 0L else player.duration,
            bufferedPercentage = bp,
            bufferedPosition = player.bufferedPosition
        )
    }

    // ========== 生命周期 ==========

    fun release() {
        progressHandler.removeCallbacks(progressRunnable)
        player.removeListener(listener)
        player.release()
        instance = null
    }
}
