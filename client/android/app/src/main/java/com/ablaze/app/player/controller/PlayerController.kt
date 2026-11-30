package com.ablaze.app.player.controller

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.ablaze.app.player.core.ExoPlayerManager
import com.ablaze.app.player.model.Episode
import com.ablaze.app.player.model.PlaybackSpeed
import com.ablaze.app.player.model.PlayerState
import com.ablaze.app.player.model.Playlist
import com.ablaze.app.player.model.VideoSource
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * 播放器控制器（ViewModel 角色）
 * 职责：
 * - 管理播放状态
 * - 桥接 UI 和 ExoPlayerManager
 * - 处理播放位置保存/恢复
 * - 管理播放列表切换
 */
class PlayerController(application: Application) : AndroidViewModel(application) {

    private val playerManager = ExoPlayerManager.getInstance(application)

    // 暴露给 UI 的状态流
    val playerState: StateFlow<PlayerState> = playerManager.state
        .stateIn(viewModelScope, SharingStarted.Eagerly, PlayerState())

    // 当前视频信息
    var videoSource: VideoSource = VideoSource()
        private set

    // 播放列表
    var playlists: List<Playlist> = emptyList()
        private set
    var currentPlaylistId: String = ""
        private set

    // ========== 初始化 ==========

    fun initPlayer(
        source: VideoSource,
        playlists: List<Playlist> = emptyList(),
        currentPlaylistId: String = "",
        resumePositionMs: Long = 0L
    ) {
        this.videoSource = source
        this.playlists = playlists
        this.currentPlaylistId = currentPlaylistId

        rememberSource(source.sourceId)

        if (source.playUrl.isNotEmpty()) {
            playerManager.load(source.playUrl, resumePositionMs)
        }
    }

    // ========== 播放控制 ==========

    fun togglePlay() = playerManager.togglePlay()
    fun play() = playerManager.play()
    fun pause() = playerManager.pause()
    fun seekTo(ms: Long) = playerManager.seekTo(ms)
    fun seekForward() = playerManager.seekForward()
    fun seekBackward() = playerManager.seekBackward()

    fun setSpeed(speed: PlaybackSpeed) = playerManager.setSpeed(speed)
    fun setVolume(vol: Float) = playerManager.setVolume(vol)
    fun clearError() = playerManager.clearError()

    fun switchEpisode(url: String, episode: Int, episodeTitle: String = "", resumePositionMs: Long = 0L) {
        videoSource = videoSource.copy(playUrl = url, episode = episode, episodeTitle = episodeTitle)
        rememberSource(videoSource.sourceId)
        playerManager.load(url, resumePositionMs)
    }

    fun switchPlaylist(playlistId: String, url: String, episode: Int, episodeTitle: String = "", resumePositionMs: Long = 0L) {
        currentPlaylistId = playlistId
        switchEpisode(url, episode, episodeTitle, resumePositionMs)
    }

    fun currentPlaylist(): Playlist? = playlists.find { it.id == currentPlaylistId }

    fun currentEpisodes(): List<Episode> = currentPlaylist()?.episodes ?: emptyList()

    fun setPlaylists(playlists: List<Playlist>) {
        this.playlists = playlists
    }

    private fun rememberSource(sourceId: String) {
        if (sourceId.isBlank()) return
        getApplication<Application>()
            .getSharedPreferences("ablaze_native_progress", 0)
            .edit()
            .putString("last_source", sourceId)
            .apply()
    }

    // ========== 进度保存 ==========

    fun saveProgress() {
        val pos = playerManager.getCurrentPosition()
        val dur = playerManager.getDuration()
        android.util.Log.i("Ablaze", "saveProgress dur=" + dur + " pos=" + pos + " anime=" + videoSource.animeId + " ep=" + videoSource.episode + " playlist=" + currentPlaylistId)
        if (dur <= 0 || pos <= 0) return

        val prefs = getApplication<Application>().getSharedPreferences("ablaze_native_progress", 0)
        val source = videoSource.sourceId.ifBlank { prefs.getString("last_source", "") ?: "" }
        val key = "progress_${videoSource.animeId}_${currentPlaylistId}_${videoSource.episode}"
        val json = JSONObject()
            .put("animeId", videoSource.animeId)
            .put("playlistId", currentPlaylistId)
            .put("episode", videoSource.episode)
            .put("currentTime", pos / 1000.0)
            .put("duration", dur / 1000.0)
            .put("updatedAt", System.currentTimeMillis())
            .put("title", videoSource.title)
            .put("episodeTitle", videoSource.episodeTitle.ifBlank { "第${videoSource.episode}集" })
            .put("cover", videoSource.cover)
            .put("source", source)

        prefs.edit()
            .putString(key, json.toString())
            .putString("last_progress", json.toString())
            .apply()
    }

    fun restoreProgress(animeId: String, playlistId: String, episode: Int): Long {
        val prefs = getApplication<Application>().getSharedPreferences("ablaze_native_progress", 0)
        val json = prefs.getString("progress_${animeId}_${playlistId}_${episode}", null) ?: return 0L
        return try {
            val obj = JSONObject(json)
            Math.round(obj.optDouble("currentTime", 0.0) * 1000)
        } catch (_: Exception) {
            0L
        }
    }

    override fun onCleared() {
        super.onCleared()
        saveProgress()
        // 不释放 player，因为它是单例
    }
}
