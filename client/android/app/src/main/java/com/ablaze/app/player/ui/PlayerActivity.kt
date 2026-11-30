package com.ablaze.app.player.ui

import android.content.pm.ActivityInfo
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.View
import android.view.KeyEvent
import android.view.WindowManager
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import androidx.media3.ui.AspectRatioFrameLayout
import com.ablaze.app.R
import com.ablaze.app.player.controller.PlayerController
import com.ablaze.app.player.core.ExoPlayerManager
import com.ablaze.app.player.data.SourceFetcher
import com.ablaze.app.player.model.Episode
import com.ablaze.app.player.model.PlaybackSpeed
import com.ablaze.app.player.model.Playlist
import com.ablaze.app.player.model.VideoSource
import com.ablaze.app.player.plugin.AblazePlayerPlugin
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

class PlayerActivity : AppCompatActivity() {

    private lateinit var playerView: AblazePlayerView
    private lateinit var controller: PlayerController

    private var serverBase = ""
    private var animeId = ""
    private var playlistId = "1"
    private var episode = 1
    private var sourceId = "acgkkkk"
    private var title = ""
    private var cover = ""
    private var fallbackToWeb = false
    private var errorShown = false
    private var controlsLocked = false
    private var autoNextPending = false

    private val saveHandler = Handler(Looper.getMainLooper())
    private val saveRunnable = object : Runnable {
        override fun run() {
            controller.saveProgress()
            saveHandler.postDelayed(this, 5000)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        if (Build.VERSION.SDK_INT >= 33) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT) {
                exitPlayer(false)
            }
        }

        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE

        window.decorView.systemUiVisibility = (
            View.SYSTEM_UI_FLAG_FULLSCREEN
                or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            )
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        enableEdgeToEdge()

        parseIntent()

        controller = PlayerController(application)
        playerView = AblazePlayerView(this)
        setContentView(playerView)

        playerView.bind(controller)
        playerView.updateTitle(title, episode, "第${episode}集")

        val pm = ExoPlayerManager.getInstance(application)
        playerView.setPlayer(pm.player)
        pm.onMediaEnded = { runOnUiThread { autoNextEpisode() } }
        val prefs = getSharedPreferences("ablaze_player_prefs", 0)
        playerView.setResizeMode(prefs.getInt("resize_mode", AspectRatioFrameLayout.RESIZE_MODE_FIT))

        playerView.onBackPressed = { exitPlayer(false) }
        playerView.onFavoriteRequested = { toggleFavorite() }
        try {
            com.ablaze.app.MainActivity.queryFavorite(animeId) { favorited ->
                runOnUiThread { playerView.setFavorite(favorited) }
            }
        } catch (_: Exception) {}
        playerView.onLockRequested = {
            controlsLocked = !controlsLocked
            playerView.setLocked(controlsLocked)
        }
        playerView.onNextRequested = { changeEpisodeBy(1) }
        playerView.onFullscreenRequested = { exitPlayer(false) }
        playerView.onNoEpisodesRequested = {
            showNoDirect("当前线路没有选集数据")
        }
        playerView.onSpeedSelected = { speed ->
            controller.setSpeed(PlaybackSpeed.fromSpeed(speed))
            playerView.setCurrentSpeed(speed)
        }
        playerView.onScaleSelected = { scaleMode ->
            val mode = when (scaleMode) {
                3 -> AspectRatioFrameLayout.RESIZE_MODE_FILL
                5 -> AspectRatioFrameLayout.RESIZE_MODE_ZOOM
                else -> AspectRatioFrameLayout.RESIZE_MODE_FIT
            }
            prefs.edit().putInt("resize_mode", mode).apply()
            playerView.setResizeMode(mode)
        }
        playerView.onEpisodeSelected = { ep -> loadEpisode(ep) }

        val playlists = parsePlaylists(intent.getStringExtra("detailJson") ?: "")
        val resume = intent.getLongExtra("resumePositionMs", 0L)
        Log.i("Ablaze", "PlayerActivity resumePositionMs=" + resume + " anime=" + animeId + " playlist=" + playlistId + " ep=" + episode)
        val streamUrl = intent.getStringExtra("streamUrl") ?: deepLinkUrl()

        controller.initPlayer(
            source = VideoSource(title = title, cover = cover, playUrl = "", episode = episode, animeId = animeId, sourceId = sourceId),
            playlists = playlists,
            currentPlaylistId = playlistId,
            resumePositionMs = resume
        )
        playerView.updateEpisodes(controller.currentEpisodes(), episode)

        if (playlists.isEmpty() && animeId.isNotBlank()) {
            lifecycleScope.launch(Dispatchers.IO) {
                try {
                    val detail = SourceFetcher.fetchDetail(animeId, sourceId)
                    withContext(Dispatchers.Main) {
                        if (title.isBlank()) title = detail.title
                        if (cover.isBlank()) cover = detail.cover
                        controller.setPlaylists(toModelPlaylists(detail.playlists))
                        playerView.updateTitle(title, episode, "第${episode}集")
                        playerView.updateEpisodes(controller.currentEpisodes(), episode)
                    }
                } catch (_: Exception) {}
            }
        }

        lifecycleScope.launch {
            controller.playerState.collectLatest { s ->
                playerView.updatePlayPause(s.isPlaying)
                playerView.updateTime(s.currentPosition, s.duration, s.bufferedPosition)
                playerView.setCurrentSpeed(s.playbackSpeed)
                playerView.updateLoading(s.isLoading)
                if (s.error != null && !errorShown) {
                    errorShown = true
                    val msg = s.error.message.ifBlank { "播放失败" }
                    val resumePos = s.currentPosition
                    val candidates = otherPlaylists()
                    if (candidates.isNotEmpty()) {
                        playerView.updateLoading(true)
                        tryNextPlaylist(candidates, 0, resumePos, msg)
                    } else {
                        playerView.showRetryDialog("$msg", { retryCurrentEpisode(resumePos) })
                    }
                }
            }
        }

        saveHandler.postDelayed(saveRunnable, 5000)

        if (!streamUrl.startsWith("http")) {
            loadEpisode(episode, resume)
        } else {
            controller.initPlayer(
                source = VideoSource(title = title, cover = cover, playUrl = streamUrl, episode = episode, animeId = animeId, sourceId = sourceId),
                playlists = playlists,
                currentPlaylistId = playlistId,
                resumePositionMs = resume
            )
        }
    }

    private fun toggleFavorite() {
        Log.i("Ablaze", "toggleFavorite anime=" + animeId)
        try {
            com.ablaze.app.MainActivity.toggleFavorite(animeId, title, cover, { added ->
                runOnUiThread { playerView.setFavorite(added) }
            })
        } catch (e: Exception) {
            Log.w("Ablaze", "toggleFavorite failed: " + e.message)
        }
    }

    private fun parseIntent() {
        serverBase = intent.getStringExtra("serverBase") ?: ""
        title = intent.getStringExtra("title") ?: ""
        cover = intent.getStringExtra("cover") ?: ""
        animeId = intent.getStringExtra("animeId") ?: ""
        playlistId = intent.getStringExtra("playlistId") ?: "1"
        episode = intent.getIntExtra("episode", 1).coerceAtLeast(1)
        sourceId = intent.getStringExtra("sourceId") ?: "acgkkkk"

        val data = intent.data
        if (data != null) {
            val u = data.getQueryParameter("url")
            if (!u.isNullOrBlank()) {
                intent.putExtra("streamUrl", u)
            }
            if (animeId.isBlank()) animeId = data.getQueryParameter("id") ?: ""
            val qPlaylist = data.getQueryParameter("playlist")
            if (!qPlaylist.isNullOrBlank()) playlistId = qPlaylist
            val qEp = data.getQueryParameter("ep")?.toIntOrNull()
            if (qEp != null && qEp > 0) episode = qEp
            val qTitle = data.getQueryParameter("title")
            if (!qTitle.isNullOrBlank()) title = qTitle
        }
    }

    private fun deepLinkUrl(): String = intent.getStringExtra("streamUrl") ?: ""

    private fun loadEpisode(ep: Int, resumePositionMs: Long = 0L) {
        errorShown = false
        playerView.hideRetry()
        episode = ep
        autoNextPending = false
        val episodeTitle = currentEpisodeTitle(ep)
        playerView.updateTitle(title, ep, episodeTitle)
        playerView.updateEpisodes(controller.currentEpisodes(), ep)
        lifecycleScope.launch(Dispatchers.IO) {
            val url = try {
                SourceFetcher.fetchPlayUrl(animeId, playlistId, ep, sourceId)
            } catch (_: Exception) {
                null
            }
            withContext(Dispatchers.Main) {
                if (url.isNullOrBlank()) {
                    val candidates = otherPlaylists()
                    if (candidates.isNotEmpty()) {
                        playerView.updateLoading(true)
                        tryNextPlaylist(candidates, 0, resumePositionMs, "第${ep}集没有可用的原生直链")
                    } else {
                        showNoDirect("第${ep}集没有可用的原生直链")
                    }
                } else {
                    controller.switchEpisode(url, ep, episodeTitle, resumePositionMs)
                }
            }
        }
    }

    private fun changeEpisodeBy(delta: Int) {
        val episodes = controller.currentEpisodes()
        if (episodes.isEmpty()) {
            loadEpisode((episode + delta).coerceAtLeast(1))
            return
        }
        val idx = episodes.indexOfFirst { it.index == episode }
        val target = if (idx >= 0) episodes.getOrNull(idx + delta) else episodes.getOrNull(0)
        if (target != null) loadEpisode(target.index) else showNoDirect("已经是第一集/最后一集")
    }

    private fun currentEpisodeTitle(ep: Int): String {
        return controller.currentEpisodes().find { it.index == ep }?.title ?: "第${ep}集"
    }

    /** 当前集播放结束后自动切下一集；最后一集不切换。 */
    private fun autoNextEpisode() {
        if (autoNextPending) return
        autoNextPending = true
        val episodes = controller.currentEpisodes()
        if (episodes.isEmpty()) {
            autoNextPending = false
            Log.i("Ablaze", "autoNextEpisode no episode list, skip")
            return
        }
        val idx = episodes.indexOfFirst { it.index == episode }
        val next = if (idx >= 0) episodes.getOrNull(idx + 1) else episodes.getOrNull(0)
        if (next == null || next.index == episode) {
            autoNextPending = false
            Log.i("Ablaze", "autoNextEpisode last episode, skip")
            return
        }
        Log.i("Ablaze", "autoNextEpisode from " + episode + " to " + next.index)
        controller.saveProgress()
        loadEpisode(next.index, 0L)
    }

    private fun switchPlaylist(playlist: Playlist) {
        val targetEp = playlist.episodes.find { it.index == episode }?.index
            ?: playlist.episodes.firstOrNull()?.index
            ?: episode
        playlistId = playlist.id
        errorShown = false
        lifecycleScope.launch(Dispatchers.IO) {
            val url = try {
                SourceFetcher.fetchPlayUrl(animeId, playlist.id, targetEp, sourceId)
            } catch (_: Exception) {
                null
            }
            withContext(Dispatchers.Main) {
                if (url.isNullOrBlank()) {
                    showNoDirect("线路「${playlist.name}」没有可用直链")
                } else {
                    val epTitle = playlist.episodes.find { it.index == targetEp }?.title ?: "第${targetEp}集"
                    controller.switchPlaylist(playlist.id, url, targetEp, epTitle, 0L)
                    episode = targetEp
                    playerView.updateTitle(title, targetEp, epTitle)
                    playerView.updateEpisodes(controller.currentEpisodes(), targetEp)
                }
            }
        }
    }

    private fun showNoDirect(message: String) {
        playerView.showRetryDialog(message) { retryCurrentEpisode(0L) }
    }

    private fun otherPlaylists(): List<Playlist> {
        val all = controller.playlists
        if (all.isEmpty()) return emptyList()
        val currentIdx = all.indexOfFirst { it.id == controller.currentPlaylistId }
        if (currentIdx < 0) return all.drop(1)
        return all.drop(currentIdx + 1) + all.take(currentIdx)
    }

    private fun tryNextPlaylist(candidates: List<Playlist>, idx: Int, resumePosMs: Long, message: String) {
        if (idx >= candidates.size) {
            playerView.updateLoading(false)
            playerView.showRetryDialog("$message\n所有线路都已尝试，请重试", {
                retryCurrentEpisode(resumePosMs)
            })
            return
        }
        val target = candidates[idx]
        val targetEp = target.episodes.find { it.index == episode }?.index
            ?: target.episodes.firstOrNull()?.index
            ?: episode
        lifecycleScope.launch(Dispatchers.IO) {
            val url = try {
                SourceFetcher.fetchPlayUrl(animeId, target.id, targetEp, sourceId)
            } catch (_: Exception) {
                null
            }
            withContext(Dispatchers.Main) {
                if (url.isNullOrBlank()) {
                    tryNextPlaylist(candidates, idx + 1, resumePosMs, message)
                } else {
                    errorShown = false
                    controller.clearError()
                    val epTitle = target.episodes.find { it.index == targetEp }?.title ?: "第${targetEp}集"
                    playlistId = target.id
                    controller.switchPlaylist(target.id, url, targetEp, epTitle, resumePosMs)
                    episode = targetEp
                    playerView.updateTitle(title, targetEp, epTitle)
                    playerView.updateEpisodes(controller.currentEpisodes(), targetEp)
                }
            }
        }
    }

    private fun retryCurrentEpisode(resumePosMs: Long = 0L) {
        playerView.updateLoading(true)
        playerView.hideRetry()
        controller.clearError()
        val direct = controller.videoSource.playUrl
        if (controller.playlists.isEmpty() && direct.isNotBlank()) {
            controller.switchEpisode(direct, episode, currentEpisodeTitle(episode), resumePosMs)
            return
        }
        loadEpisode(episode, resumePosMs)
    }

    private fun parsePlaylists(json: String): List<Playlist> {
        if (json.isBlank()) return emptyList()
        return try {
            val arr = JSONArray(json)
            val out = mutableListOf<Playlist>()
            for (i in 0 until arr.length()) {
                val obj = arr.getJSONObject(i)
                val episodes = mutableListOf<Episode>()
                val rawEps = obj.optJSONArray("episodes")
                if (rawEps != null) {
                    for (j in 0 until rawEps.length()) {
                        val e = rawEps.getJSONObject(j)
                        episodes.add(Episode(e.optInt("index", j + 1), e.optString("title", "第${j + 1}集")))
                    }
                }
                out.add(Playlist(
                    id = obj.optString("id", (i + 1).toString()),
                    name = obj.optString("name", "线路${i + 1}"),
                    episodes = episodes
                ))
            }
            out
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun toModelPlaylists(list: List<SourceFetcher.PlaylistData>): List<Playlist> {
        return list.map { p ->
            Playlist(
                id = p.id,
                name = p.name,
                episodes = p.episodes.map { Episode(it.index, it.title) }
            )
        }
    }

    private fun exitPlayer(webFallback: Boolean) {
        Log.i("Ablaze", "exitPlayer called fallback=$webFallback")
        controller.pause()
        playerView.hideRetry()
        playerView.updateLoading(false)
        saveHandler.removeCallbacks(saveRunnable)
        // 先保存最后播放位置，再停流，否则 stop() 会把位置清零
        controller.saveProgress()
        ExoPlayerManager.getInstance(application).stop()
        fallbackToWeb = webFallback
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        finish()
    }

    override fun onBackPressed() {
        Log.i("Ablaze", "onBackPressed -> exitPlayer")
        exitPlayer(false)
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.keyCode == KeyEvent.KEYCODE_BACK && event.action == KeyEvent.ACTION_DOWN && !event.isCanceled) {
            Log.i("Ablaze", "dispatchKeyEvent BACK -> exitPlayer")
            exitPlayer(false)
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    private var wasPlayingOnPause = false

    override fun onPause() {
        super.onPause()
        wasPlayingOnPause = ExoPlayerManager.getInstance(application).isPlaying()
        Log.i("Ablaze", "onPause wasPlaying=" + wasPlayingOnPause)
        controller.pause()
        controller.saveProgress()
    }

    override fun onResume() {
        super.onResume()
        if (wasPlayingOnPause) {
            Log.i("Ablaze", "onResume restore playback")
            controller.play()
        }
        wasPlayingOnPause = false
    }

    override fun onDestroy() {
        controller.pause()
        ExoPlayerManager.getInstance(application).onMediaEnded = null
        playerView.hideRetry()
        playerView.updateLoading(false)
        saveHandler.removeCallbacks(saveRunnable)
        controller.saveProgress()
        ExoPlayerManager.getInstance(application).stop()
        AblazePlayerPlugin.onPlayerFinished(fallbackToWeb, if (fallbackToWeb) "原生播放失败，已切换网页播放" else null)
        super.onDestroy()
    }
}
